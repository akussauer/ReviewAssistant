import { net } from 'electron'
import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeSync
} from 'fs'
import { mkdir, readdir, readFile, stat, writeFile } from 'fs/promises'
import { join, resolve } from 'path'
import type {
  PluginFsEntry,
  PluginOpenDialogInput,
  PluginProviderInput,
  PluginRequestInput,
  PluginToolInput,
  PluginToolOutcome,
  PluginRequestResult,
  PluginSaveDialogInput
} from '../shared/ipc'
import { deletePluginValue, getPluginValue, pluginKeys, setPluginValue } from './db/pluginData'
import { samePath } from './config'
import { dialog } from './dialogs'
import { log } from './log'
import { IPC } from '../shared/ipc'
import { aiTarget } from './assistant'
import { addToUsage, createPluginAi } from './llm/pluginAi'
import { streamChat } from './llm/providers'
import { clearPluginProviders, setPluginProviders } from './llm/registry'
import { toolHost } from './pluginTools'
import { onPluginsStopped, pluginsRoot, runningFolder, runningName } from './pluginHost'
import { config, currentFile, getDb, liveWindow } from './review'

// The plugin API's main-side half (spec §15): what plugins can't do from the page, done
// here for them. Plugins are user-trusted and have full access (that's the agreed model),
// so these are not sandboxed; they are only offered to plugins running now, which also
// keeps them closed to the app's own page code while plugins are off. None of them reads
// or writes rows or columns (CLAUDE.md).

const MAX_DATA_CHARS = 10_000_000 // data.json (characters, as JSON)
const MAX_FILE_BYTES = 200 * 1024 * 1024 // ra.fs reads
const MAX_RESPONSE_BYTES = 50 * 1024 * 1024 // requestUrl
const REQUEST_TIMEOUT_MS = 60_000

// The running plugin's folder; anything else is refused.
function running(id: string): string {
  const folder = runningFolder(id)
  if (!folder) throw new Error(`Plugin "${id}" is not running`)
  return folder
}

// ---- ra.ai.registerProvider: descriptions only; the app does the talking (registry.ts)

// Only while running (not during the unload grace): nothing new is added on the way out.
export function setProviders(id: string, providers: PluginProviderInput[]): void {
  const name = runningName(id)
  if (!name) throw new Error(`Plugin "${id}" is not running`)
  setPluginProviders({ id, name }, providers)
}

// ---- ra.ai.complete/stream: the user's provider, key and models (llm/pluginAi.ts)

const ai = createPluginAi({
  target: aiTarget,
  running: (id) => runningName(id) !== undefined,
  stream: streamChat,
  onChunk: (chunk) => liveWindow()?.webContents.send(IPC.pluginAiChunk, chunk),
  // The reply never depends on the total being saved (e.g. config.json locked for a moment).
  addCost(id, cost) {
    try {
      const all = config.get().pluginAiCosts
      config.update({ pluginAiCosts: { ...all, [id]: addToUsage(all[id], cost) } })
      pluginInfoChanged()
    } catch (err) {
      log.warn(`Plugin ${id}: could not save its AI cost total: ${String(err)}`)
    }
  }
})

// An open Plugins dialog shows the new total, or which plugins offer tools; at most once a
// second.
let usageTimer: ReturnType<typeof setTimeout> | null = null
function pluginInfoChanged(): void {
  usageTimer ??= setTimeout(() => {
    usageTimer = null
    liveWindow()?.webContents.send(IPC.pluginsInfoChanged)
  }, 1000)
}
toolHost.onChanged(pluginInfoChanged)
export const pluginAiComplete = ai.complete
export const pluginAiCancel = ai.cancel

// A plugin that stops takes its providers with it (its keys are kept, like its settings),
// and its AI requests are cancelled.
onPluginsStopped((ids) =>
  ids.forEach((id) => {
    setPluginProviders({ id, name: id }, [])
    ai.stopPlugin(id)
    toolHost.dropPlugin(id)
  })
)

// The page (re)loads: its plugins start afresh, so what they added in main goes.
export function pluginsPageLoading(): void {
  clearPluginProviders()
  ai.stopAll()
  toolHost.clear()
}

// ---- ra.ai.registerTool: the assistant runs them (pluginTools.ts, llm/tools.ts)

export function setTools(id: string, tools: PluginToolInput[]): void {
  const name = runningName(id)
  if (!name) throw new Error(`Plugin "${id}" is not running`)
  toolHost.setPluginTools({ id, name }, tools)
}

export const toolResult = (outcome: PluginToolOutcome): void => toolHost.result(outcome)

// ---- ra.storage: <userData>/Plugins/<folder>/data.json

export function loadPluginData(id: string): unknown {
  const file = join(pluginsRoot(), running(id), 'data.json')
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (err) {
    // Kept aside rather than overwritten by the plugin's next save.
    log.warn(`Plugin ${id}: data.json is unreadable (${String(err)}); kept as data.json.bad`)
    try {
      renameSync(file, `${file}.bad`)
    } catch {
      // left where it is; the next save replaces it
    }
    return null
  }
}

export function savePluginData(id: string, data: unknown): void {
  const file = join(pluginsRoot(), running(id), 'data.json')
  const text = JSON.stringify(data, null, 2)
  if (text.length > MAX_DATA_CHARS)
    throw new Error('The data is too large to save (over 10 million characters)')
  // Written in full next to it first, then swapped in, so a crash or power cut mid-write
  // never leaves half a file.
  const tmp = `${file}.tmp`
  try {
    const fd = openSync(tmp, 'w')
    try {
      writeSync(fd, text, null, 'utf8')
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(tmp, file)
  } catch (err) {
    rmSync(tmp, { force: true })
    throw err
  }
}

// ---- ra.fileStorage: the open .review file's plugin_data table

function openFile(id: string, generation: number): ReturnType<typeof getDb> {
  running(id)
  if (currentFile()?.generation !== generation)
    throw new Error('That review file is no longer open')
  return getDb()
}

export const fileGet = (id: string, key: string, generation: number): unknown =>
  getPluginValue(openFile(id, generation), id, key)

export function fileSet(id: string, key: string, value: unknown, generation: number): void {
  setPluginValue(openFile(id, generation), id, key, value)
}

export function fileDelete(id: string, key: string, generation: number): void {
  deletePluginValue(openFile(id, generation), id, key)
}

export const fileKeys = (id: string, generation: number): string[] =>
  pluginKeys(openFile(id, generation), id)

// ---- requestUrl: the network without the page's CORS and CSP limits

export async function pluginRequest(
  id: string,
  input: PluginRequestInput
): Promise<PluginRequestResult> {
  running(id)
  const res = await net.fetch(input.url, {
    method: input.method?.toUpperCase() ?? 'GET',
    headers: input.headers,
    body: input.body as BodyInit | undefined, // text or bytes, both valid bodies
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    redirect: 'follow'
  })
  return {
    status: res.status,
    headers: Object.fromEntries(res.headers.entries()),
    bytes: await readLimited(res, MAX_RESPONSE_BYTES)
  }
}

// The body, read piece by piece and given up once past `limit`: a declared size can be
// missing (chunked) or the packed size (compressed), so it isn't trusted.
export async function readLimited(res: Response, limit: number): Promise<Uint8Array> {
  const tooLarge = (): Error =>
    new Error(`The response is too large (over ${limit / 1024 / 1024} MB)`)
  if (Number(res.headers.get('content-length') ?? 0) > limit) {
    await res.body?.cancel()
    throw tooLarge()
  }
  if (!res.body) return new Uint8Array()
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > limit) {
      await reader.cancel()
      throw tooLarge()
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let at = 0
  for (const c of chunks) {
    bytes.set(c, at)
    at += c.byteLength
  }
  return bytes
}

// ---- ra.fs: files anywhere the user can reach (absolute paths, checked by the schema)

export async function fsRead(id: string, path: string): Promise<Uint8Array> {
  running(id)
  const info = await stat(path)
  if (!info.isFile()) throw new Error(`Not a file: ${path}`)
  if (info.size > MAX_FILE_BYTES) throw new Error(`The file is too large (over 200 MB): ${path}`)
  return new Uint8Array(await readFile(path))
}

// The open review and its SQLite journal: writing over them under the live connection
// would damage the file (and write rows behind the app's back).
function isOpenReview(path: string): boolean {
  const open = currentFile()?.path
  if (!open) return false
  const target = resolve(path)
  return samePath(target, resolve(open)) || samePath(target, `${resolve(open)}-journal`)
}

export async function fsWrite(id: string, path: string, data: Uint8Array): Promise<void> {
  running(id)
  if (isOpenReview(path)) throw new Error('The open review file can’t be written by a plugin')
  await writeFile(path, data)
}

export async function fsList(id: string, path: string): Promise<PluginFsEntry[]> {
  running(id)
  const entries = await readdir(path, { withFileTypes: true })
  return entries.map((e) => ({
    name: e.name,
    kind: e.isFile() ? 'file' : e.isDirectory() ? 'folder' : 'other'
  }))
}

export function fsExists(id: string, path: string): boolean {
  running(id)
  return existsSync(path)
}

export async function fsMkdir(id: string, path: string): Promise<void> {
  running(id)
  await mkdir(path, { recursive: true })
}

// ---- The app's own file dialogs

export async function pluginOpenDialog(
  id: string,
  input: PluginOpenDialogInput
): Promise<string[] | null> {
  running(id)
  const win = liveWindow()
  const options: Electron.OpenDialogOptions = {
    title: input.title,
    filters: input.filters,
    properties: [
      input.folders ? 'openDirectory' : 'openFile',
      ...(input.multiple ? (['multiSelections'] as const) : [])
    ]
  }
  const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  return r.canceled || r.filePaths.length === 0 ? null : r.filePaths
}

export async function pluginSaveDialog(
  id: string,
  input: PluginSaveDialogInput
): Promise<string | null> {
  running(id)
  const win = liveWindow()
  const options: Electron.SaveDialogOptions = {
    title: input.title,
    defaultPath: input.defaultPath,
    filters: input.filters
  }
  const r = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
  return r.canceled || !r.filePath ? null : r.filePath
}
