import { app, safeStorage } from 'electron'
import { dialog } from './dialogs'
import {
  IPC,
  isBuiltinProvider,
  type AssistantStatus,
  type AttachedFile,
  type ConnectionInput,
  type ModelInfo,
  type Provider,
  type SendInput,
  type SendResult,
  type TestResult
} from '../shared/ipc'
import { effectiveModels } from '../shared/assistant'
import { aiError } from './llm/pluginAi'
import { toolHost } from './pluginTools'
import { clearMessages } from './db/messages'
import { getTab } from './db/tabs'
import { log } from './log'
import { createAttachmentStore, readAttachment, ATTACHABLE } from './llm/attachments'
import { createChat } from './llm/chat'
import { createKeyStore } from './llm/keys'
import { checkConnection, fetchModels, needsKey, specOf, streamChat } from './llm/providers'
import { listProviders, onProvidersChanged, providerSpec, withDeclaredModels } from './llm/registry'
import { config, currentFile, getDb, liveWindow, onReviewClose } from './review'
import { t } from './i18n'

// The assistant's main-process side (spec §10): the key check, keys, model lists, attached
// files and chat. The key stays here; the page gets the status and the replies.

const keys = createKeyStore(app.getPath('userData'), safeStorage)
const attachments = createAttachmentStore()
const reasonOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

// ---- Status: enabled only while the last check passed (plan M7) ----

let status: AssistantStatus = { state: 'checking', provider: config.get().assistant.provider }
let checkRun = 0
let lastSpec = '' // the saved provider's description at the last check, as JSON
// Writes the status's reason in the UI language of the moment (see relabelAssistant).
let reasonText: (() => string) | null = null

function setStatus(next: AssistantStatus, reason: (() => string) | null = null): void {
  reasonText = reason
  status = reason ? { ...next, reason: reason() } : next
  liveWindow()?.webContents.send(IPC.assistantStatusChanged, status)
}

// The UI language changed: say the same thing in the new one.
export function relabelAssistant(): void {
  if (reasonText) setStatus(status, reasonText)
}

export const assistantStatus = (): AssistantStatus => status

export const providers = listProviders

// The address a provider is talked to at: the typed one only where it can be changed.
const usedBaseUrl = (provider: Provider, baseUrl: string): string =>
  providerSpec(provider)?.addressEditable ? baseUrl : ''

// A plugin's provider declares its address, and its key is saved for that address's
// origin (keys.ts): if the plugin later points it elsewhere, the key isn't sent there.
function keyOrigin(provider: Provider): string | undefined {
  const spec = providerSpec(provider)
  if (!spec?.plugin) return undefined
  try {
    return new URL(spec.defaultBaseUrl).origin
  } catch {
    return 'invalid:' // matches no saved key
  }
}
const savedKey = (provider: Provider): string | null => keys.get(provider, keyOrigin(provider))

// A plugin added, changed or removed providers: Preferences and the chat panel update, and
// the saved provider is checked again if it's one of them (e.g. its plugin just loaded).
onProvidersChanged(() => {
  liveWindow()?.webContents.send(IPC.assistantProvidersChanged, listProviders())
  const spec = JSON.stringify(providerSpec(config.get().assistant.provider) ?? null)
  if (spec !== lastSpec) void recheck()
})

// At startup, after saving a key, and when the provider changes. With no key nothing is
// sent anywhere: the status just says so.
export async function recheck(): Promise<AssistantStatus> {
  const run = ++checkRun
  const { provider, baseUrl } = config.get().assistant
  lastSpec = JSON.stringify(providerSpec(provider) ?? null)
  if (!providerSpec(provider)) {
    // A plugin's provider while its plugin is off: checked again when it's back.
    setStatus({ state: 'none', provider }, () => t('providers.unavailable', { id: provider }))
    return status
  }
  const key = savedKey(provider)
  if (needsKey(provider) && !key) {
    // Saved, but for the address the provider had then.
    const moved = keys.has(provider)
    setStatus({ state: 'none', provider }, () =>
      t(moved ? 'assistantMain.addressChanged' : 'assistantMain.noKey')
    )
    return status
  }
  setStatus({ state: 'checking', provider })
  try {
    await checkConnection({ provider, baseUrl: usedBaseUrl(provider, baseUrl), key })
    if (run !== checkRun) return status // a newer check started meanwhile
    log.info(`Assistant: ${provider} check passed`)
    setStatus({ state: 'ok', provider })
    // First time with this provider: fetch its models for the panel's picker.
    if (cachedModels().length === 0) {
      await refreshModels({ provider, baseUrl }).catch((err) =>
        log.warn(`Assistant: could not fetch models: ${reasonOf(err)}`)
      )
    }
  } catch (err) {
    if (run !== checkRun) return status
    log.warn(`Assistant: ${provider} check failed: ${reasonOf(err)}`)
    const reason = reasonOf(err)
    setStatus({ state: 'failed', provider }, () => t('assistantMain.checkFailed', { reason }))
  }
  return status
}

// ---- Preferences ----

// The saved key is only sent to the saved provider at the saved address: trying another
// address needs the key typed again, so the page can't send the saved key elsewhere.
function connection(input: ConnectionInput): Parameters<typeof checkConnection>[0] {
  // OpenRouter, Anthropic and plugins' providers always use their own address.
  const baseUrl = specOf(input.provider).addressEditable ? input.baseUrl : ''
  const saved = config.get().assistant
  const savedKeyOk =
    input.provider === saved.provider && baseUrl === usedBaseUrl(saved.provider, saved.baseUrl)
  return {
    provider: input.provider,
    baseUrl,
    key: input.key ?? (savedKeyOk ? savedKey(input.provider) : null)
  }
}

export async function testConnection(input: ConnectionInput): Promise<TestResult> {
  try {
    await checkConnection(connection(input))
    return { ok: true, message: t('assistantMain.connected') }
  } catch (err) {
    return { ok: false, message: reasonOf(err) }
  }
}

export const hasKey = (provider: Provider): boolean => keys.has(provider)

export function setKey(provider: Provider, key: string | null): void {
  // A plugin's provider can only get a key while its plugin says where it lives.
  if (key !== null && !isBuiltinProvider(provider)) specOf(provider)
  keys.set(provider, key, keyOrigin(provider))
  log.info(`Assistant: ${key ? 'saved' : 'removed'} the ${provider} key`)
  if (provider === config.get().assistant.provider) void recheck()
}

export async function refreshModels(input: ConnectionInput): Promise<ModelInfo[]> {
  const conn = connection(input)
  // Cached as the provider listed them; a plugin's details are added when read, so an
  // updated plugin's prices apply without fetching again.
  const models = await fetchModels(conn)
  config.update({
    modelCache: {
      provider: conn.provider,
      baseUrl: conn.baseUrl,
      fetchedAt: new Date().toISOString(),
      models
    }
  })
  return withPluginDetails(conn.provider, models)
}

// The cached list, if it belongs to the saved provider and address.
export function cachedModels(): ModelInfo[] {
  const { modelCache, assistant } = config.get()
  return modelCache?.provider === assistant.provider &&
    modelCache.baseUrl === usedBaseUrl(assistant.provider, assistant.baseUrl)
    ? withPluginDetails(assistant.provider, modelCache.models)
    : []
}

function withPluginDetails(provider: Provider, models: ModelInfo[]): ModelInfo[] {
  const spec = providerSpec(provider)
  return spec ? withDeclaredModels(spec, models).sort((a, b) => a.id.localeCompare(b.id)) : models
}

// ---- For plugins (ra.ai.complete/stream, spec §15) ----

// The saved provider as the chat panel uses it: only while its check has passed. The key
// stays in main; pluginAi.ts sends the request.
export function aiTarget(): {
  conn: Parameters<typeof streamChat>[0]
  models: ModelInfo[]
  enabled: string[]
  defaultModel: string | null
  fallbackContext: number
} {
  if (status.state !== 'ok')
    throw aiError(
      'no-provider',
      t('pluginAi.noProvider', { reason: status.reason ?? t('assistantMain.unavailable') })
    )
  const settings = config.get().assistant
  const models = cachedModels()
  const offered = effectiveModels(settings, models, providerSpec(settings.provider)?.suggested)
  return {
    conn: {
      provider: settings.provider,
      baseUrl: usedBaseUrl(settings.provider, settings.baseUrl),
      key: savedKey(settings.provider)
    },
    models,
    enabled: offered.enabled,
    defaultModel: offered.defaultModel,
    fallbackContext: settings.fallbackContext
  }
}

// ---- Chat ----

const chat = createChat({
  db: getDb,
  generation: () => currentFile()?.generation,
  settings: () => config.get().assistant,
  key: savedKey,
  models: cachedModels,
  attachments,
  stream: streamChat,
  onChunk: (chunk) => liveWindow()?.webContents.send(IPC.assistantChunk, chunk),
  // Ollama serves many models that can't use tools, so none are offered there.
  tools: (provider) => (providerSpec(provider)?.kind === 'ollama' ? [] : toolHost.list()),
  runTool: (name, input, signal) => toolHost.run(name, input, signal)
})

onReviewClose(() => {
  chat.stopAll()
  attachments.clear()
})

export function send(input: SendInput): Promise<SendResult> {
  if (status.state !== 'ok') throw new Error(status.reason ?? t('assistantMain.unavailable'))
  return chat.send(input)
}

export const stop = (tabId: number): void => chat.stop(tabId)

export function clear(tabId: number): void {
  chat.cleared(tabId)
  getTab(getDb(), tabId)
  clearMessages(getDb(), tabId)
}

// "+" in the chat panel: main's own open dialog, so the page never handles paths.
export async function attachDialog(): Promise<AttachedFile[]> {
  const win = liveWindow()
  if (!win) return []
  const pick = await dialog.showOpenDialog(win, {
    title: t('assistantMain.attachTitle'),
    defaultPath: app.getPath('documents'),
    filters: [{ name: t('assistantMain.attachFilter'), extensions: ATTACHABLE }],
    properties: ['openFile', 'multiSelections']
  })
  if (pick.canceled) return []
  const added: AttachedFile[] = []
  const failed: string[] = []
  for (const path of pick.filePaths) {
    if (attachments.has(path)) continue // already attached, as in the reference app
    try {
      added.push(attachments.add({ ...(await readAttachment(path)), path }))
    } catch (err) {
      failed.push(reasonOf(err))
    }
  }
  if (failed.length) {
    await dialog.showMessageBox(win, {
      type: 'warning',
      title: t('assistantMain.attachTitle'),
      message: t('assistantMain.attachFailed', { count: failed.length }),
      detail: failed.join('\n')
    })
  }
  return added
}

export const detach = (id: string): void => attachments.remove(id)
