import { createStore, type StoreApi } from 'zustand/vanilla'
import {
  fixedShortcut,
  type Api,
  type FileInfo,
  parseAiError,
  TOOL_RESULT_CHARS,
  type PluginAiRequest,
  type PluginProviderInput,
  type PluginToolInput,
  type PluginToolOutcome,
  type PluginRequestResult,
  type RunnablePlugin,
  type Settings,
  type Unsubscribe
} from '../../../shared/ipc'
import {
  commandKey,
  CONTRIBUTION_ID,
  type AiRequest,
  type AiResult,
  type ConfirmOptions,
  type Dispose,
  type PanelHandle,
  type PluginApp,
  type PluginEventName,
  type PluginEvents,
  type PluginTool,
  type RequestUrlParam,
  type RequestUrlResponse,
  type RowMenuContext,
  PLUGIN_EVENTS
} from '../../../shared/pluginApi'
import {
  AcceleratorSchema,
  PluginAiRequestSchema,
  PluginProviderSchema,
  PluginSkillSchema,
  PluginToolSchema
} from '../../../shared/schemas'
import { matchesHotkey } from '../lib/hotkeys'
import type { ReviewStore } from '../store/review'
import {
  reviewEvents,
  scopedRowIds,
  toPluginColumn,
  toPluginRow,
  toPluginTab,
  type ReviewEvent
} from './reviewData'

// What plugins add to the app (spec §15): commands, row-menu items, status-bar items,
// panels and settings sections, kept here per plugin so disabling one removes them all at
// once. Builds each plugin's `ra` object (shared/pluginApi.ts) and passes the app's events
// on. Read-only by design: nothing here writes rows or columns (CLAUDE.md).

type From = { pluginId: string; pluginName: string }

export type RegisteredCommand = From & {
  key: string // "<plugin id>:<command id>", as in Settings.pluginHotkeys
  name: string
  hotkey?: string // the plugin's suggestion
  run(): void
}
export type RegisteredRowItem = From & {
  key: string
  title: string
  run(context: RowMenuContext): void
}
export type RegisteredStatusItem = From & { key: string; el: HTMLElement }
// A skill for the assistant panel (ra.ai.registerSkill).
export type RegisteredSkill = From & {
  key: string // "<plugin id>/<skill id>", as in TabView.skill
  name: string
  description?: string
  prompt: string
}
export type RegisteredPanel = From & {
  key: string // "<plugin id>/<panel id>", as in TabView.pluginPanel
  title: string
  el: HTMLElement
  onOpen(tabId: number): void
  onClose(): void
}
export type RegisteredSection = From & {
  key: string
  render(el: HTMLElement): void // its clean-up is run by close(el)
  close(el: HTMLElement): void
}
export type ConfirmRequest = ConfirmOptions & { pluginName: string; resolve(ok: boolean): void }

export type RuntimeState = {
  commands: RegisteredCommand[]
  rowItems: RegisteredRowItem[]
  statusItems: RegisteredStatusItem[]
  panels: RegisteredPanel[]
  sections: RegisteredSection[]
  skills: RegisteredSkill[]
  confirms: ConfirmRequest[] // the first is shown
}

type Deps = {
  review: ReviewStore
  api: Pick<Api, 'file' | 'theme' | 'pluginApi'>
  locale(): string
  onLocaleChange(cb: (locale: string) => void): Unsubscribe
  notice(text: string): void
  dialogOpen?(): boolean
  isMac?: boolean
  // The page's document and window; tests (which run without a page) pass stand-ins.
  doc?: Pick<Document, 'createElement'>
  keys?: Pick<Window, 'addEventListener' | 'removeEventListener'>
}

export type PluginRuntime = {
  store: StoreApi<RuntimeState>
  // The `ra` object for one plugin, and what undoes everything it registered.
  createApp(
    info: RunnablePlugin,
    base: { apiVersion: number; appVersion: string },
    onError: (err: unknown) => void
  ): { app: PluginApp; dispose(): void }
  // Starts following the open file, theme and language, and plugin hotkeys.
  start(): Unsubscribe
  openPanel(key: string): void // in the active tab
  closePanel(tabId: number): void
}

// The hotkey each command has now (spec §15): the one set in Preferences ('' = none), else
// the plugin's suggestion while no built-in hotkey, fixed shortcut or earlier command has it.
export function commandHotkeys(
  commands: Pick<RegisteredCommand, 'key' | 'hotkey'>[],
  settings: Pick<Settings, 'hotkeys' | 'pluginHotkeys'> | null
): Map<string, string> {
  const saved = settings?.pluginHotkeys ?? {}
  const used = new Set<string>([
    ...Object.values(settings?.hotkeys ?? {}),
    ...Object.values(saved).filter(Boolean)
  ])
  const result = new Map<string, string>()
  for (const c of commands) {
    if (c.key in saved) {
      if (saved[c.key]) result.set(c.key, saved[c.key])
      continue
    }
    const want = c.hotkey
    if (!want || !AcceleratorSchema.safeParse(want).success) continue
    if (used.has(want) || fixedShortcut(want)) continue
    used.add(want)
    result.set(c.key, want)
  }
  return result
}

const EMPTY: RuntimeState = {
  commands: [],
  rowItems: [],
  statusItems: [],
  panels: [],
  sections: [],
  skills: [],
  confirms: []
}

function checkId(what: string, id: unknown): string {
  if (typeof id !== 'string' || !CONTRIBUTION_ID.test(id))
    throw new TypeError(`${what} id must be 1–64 letters, digits, _ . or -; got ${String(id)}`)
  return id
}
function checkText(what: string, text: unknown): string {
  if (typeof text !== 'string' || !text.trim()) throw new TypeError(`${what} must be text`)
  return text.slice(0, 200)
}
function checkFn(what: string, fn: unknown): void {
  if (typeof fn !== 'function') throw new TypeError(`${what} must be a function`)
}

// What requestUrl resolves to: the body as bytes, and as text and JSON when first read.
function toResponse(res: PluginRequestResult): RequestUrlResponse {
  let text: string | undefined
  return Object.freeze({
    status: res.status,
    headers: Object.freeze({ ...res.headers }),
    bytes: res.bytes,
    get text(): string {
      return (text ??= new TextDecoder().decode(res.bytes))
    },
    get json(): unknown {
      return JSON.parse(this.text)
    }
  })
}

// A request as main takes it: the conversation, with `system` first and `prompt` last,
// checked here so a mistake gets a short message rather than main's validation output.
function aiRequest(request: AiRequest): PluginAiRequest {
  if (!request || typeof request !== 'object') throw new TypeError('A request must be an object')
  const { messages = [], prompt, system, model } = request
  if (!Array.isArray(messages)) throw new TypeError('A request’s messages must be a list')
  const all: unknown[] = [
    ...(system !== undefined ? [{ role: 'system', content: system }] : []),
    ...messages,
    ...(prompt !== undefined ? [{ role: 'user', content: prompt }] : [])
  ]
  const parsed = PluginAiRequestSchema.safeParse({
    messages: all,
    ...(model !== undefined ? { model } : {})
  })
  if (!parsed.success)
    throw new TypeError(`A request is not valid: ${parsed.error.issues[0].message}`)
  return parsed.data
}

// A refusal from main as the plugin sees it: the message, and `code` to act on.
function aiFailure(err: unknown): Error {
  const { code, message } = parseAiError(err instanceof Error ? err.message : String(err))
  return code ? Object.assign(new Error(message), { code }) : (err as Error)
}

function abortError(): Error {
  const err = new Error('The request was cancelled')
  err.name = 'AbortError'
  return err
}

// Main's calls, failing with just the reason: Electron wraps errors from main as
// "Error invoking remote method 'plugin-api:…': Error: <reason>".
function plainErrors<T extends Record<string, (...args: never[]) => Promise<unknown>>>(api: T): T {
  const wrapped = {} as Record<string, unknown>
  for (const [name, fn] of Object.entries(api))
    wrapped[name] = async (...args: never[]) => {
      try {
        return await fn(...args)
      } catch (err) {
        const text = err instanceof Error ? err.message : String(err)
        throw new Error(text.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, ''))
      }
    }
  return wrapped as T
}

export function createPluginRuntime(deps: Deps): PluginRuntime {
  const store = createStore<RuntimeState>()(() => EMPTY)
  const review = deps.review
  // pluginId -> its event listeners
  const listeners = new Map<string, Set<{ name: PluginEventName; run(payload: unknown): void }>>()
  let file: FileInfo | null = null // what main says is open
  let announced: number | null = null // the generation fileOpened was sent for
  let dark = false

  const isOpen = (): boolean => {
    const s = review.getState()
    return file !== null && s.status === 'ready' && s.file?.generation === file.generation
  }

  // Every listener gets the same frozen payload, so no plugin can change what the next sees.
  const emit = (event: ReviewEvent): void => {
    const payload = Object.freeze({ ...event.payload })
    if ('rowIds' in payload) Object.freeze(payload.rowIds)
    for (const set of listeners.values())
      for (const l of [...set]) if (l.name === event.name) l.run(payload)
  }

  // Adds `item` to one of the lists; returns what removes it again, with `update` to
  // change it in place (keeping its position, e.g. for a hotkey suggestion's priority).
  const add = <K extends Exclude<keyof RuntimeState, 'confirms'>>(
    list: K,
    item: RuntimeState[K][number]
  ): Dispose & { update(change: Partial<RuntimeState[K][number]>): void } => {
    let current = item
    const set = (f: (items: unknown[]) => unknown[]): void =>
      store.setState((s) => ({ [list]: f(s[list] as unknown[]) }) as Partial<RuntimeState>)
    set((items) => [...items, item])
    const dispose = (): void => set((items) => items.filter((x) => x !== current))
    return Object.assign(dispose, {
      update(change: Partial<RuntimeState[K][number]>) {
        const next = { ...current, ...change }
        set((items) => items.map((x) => (x === current ? next : x)))
        current = next
      }
    })
  }

  const activeTab = (): ReturnType<ReviewStore['getState']>['tabs'][number] | undefined => {
    const s = review.getState()
    return s.tabs.find((t) => t.id === s.activeTabId)
  }

  // Streamed AI replies, by request id (ra.ai.stream). One listener for all plugins, added
  // on the first stream.
  const chunkHandlers = new Map<string, (text: string) => void>()
  let chunksHeard = false
  const listenForChunks = (): void => {
    if (chunksHeard) return
    chunksHeard = true
    deps.api.pluginApi.onAiChunk(({ requestId, text }) => chunkHandlers.get(requestId)?.(text))
  }

  // Plugins' assistant tools (ra.ai.registerTool): main asks for one to run, by plugin and
  // name; the answer goes back through toolResult. One listener for all plugins.
  type ToolRunner = (input: unknown, signal: AbortSignal) => Promise<string>
  const toolRunners = new Map<string, Map<string, ToolRunner>>() // plugin id -> name -> run
  const toolCalls = new Map<string, { pluginId: string; controller: AbortController }>()
  let toolsHeard = false
  const listenForTools = (): void => {
    if (toolsHeard) return
    toolsHeard = true
    // Main only takes so much (it gives the model 100,000 characters): cut before sending,
    // and if the answer still can't be sent, say so rather than leave main waiting.
    const answer = (outcome: PluginToolOutcome): void => {
      const sized: PluginToolOutcome = outcome.ok
        ? { ...outcome, result: outcome.result.slice(0, TOOL_RESULT_CHARS + 1) }
        : { ...outcome, error: outcome.error.slice(0, 2000) }
      deps.api.pluginApi.toolResult(sized).catch(() => {
        void deps.api.pluginApi
          .toolResult({
            callId: outcome.callId,
            ok: false,
            error: 'The tool’s answer could not be sent'
          })
          .catch(() => {})
      })
    }
    deps.api.pluginApi.onToolCall(({ callId, pluginId, name, input }) => {
      const run = toolRunners.get(pluginId)?.get(name)
      if (!run) return answer({ callId, ok: false, error: `The tool "${name}" isn’t available` })
      const controller = new AbortController()
      toolCalls.set(callId, { pluginId, controller })
      run(input, controller.signal)
        .then((result) => answer({ callId, ok: true, result }))
        .catch((err: unknown) =>
          answer({ callId, ok: false, error: err instanceof Error ? err.message : String(err) })
        )
        .finally(() => toolCalls.delete(callId))
    })
    deps.api.pluginApi.onToolCancel((callId) => toolCalls.get(callId)?.controller.abort())
  }

  const openPanel = (key: string): void => {
    const tab = activeTab()
    if (isOpen() && tab) review.getState().setView(tab.id, { pluginPanel: key })
  }
  const closePanel = (tabId: number): void => {
    review.getState().setView(tabId, { pluginPanel: null })
  }

  function createApp(
    info: RunnablePlugin,
    base: { apiVersion: number; appVersion: string },
    onError: (err: unknown) => void
  ): { app: PluginApp; dispose(): void } {
    const from: From = { pluginId: info.id, pluginName: info.name }
    let live = true
    const disposers = new Set<Dispose>()
    // Runs plugin code from the app: its errors (thrown or rejected) are reported, never
    // passed on, and nothing runs once the plugin is unloaded, except clean-ups (`always`),
    // which the app may call while removing what the plugin added.
    const guard =
      <A extends unknown[]>(fn: (...args: A) => unknown, always = false) =>
      (...args: A): void => {
        if (!live && !always) return
        try {
          const result = fn(...args)
          if (result instanceof Promise) result.catch(onError)
        } catch (err) {
          onError(err)
        }
      }
    const track = (undo: Dispose): Dispose => {
      let done = false
      const dispose = (): void => {
        if (done) return
        done = true
        disposers.delete(dispose)
        undo()
      }
      disposers.add(dispose)
      return dispose
    }
    const taken = (list: { key: string }[], key: string, what: string): void => {
      if (list.some((x) => x.key === key))
        throw new Error(`${what} "${key.slice(info.id.length + 1)}" is already registered`)
    }
    const mine = new Set<{ name: PluginEventName; run(payload: unknown): void }>()
    listeners.set(info.id, mine)
    // After unloading (e.g. an async onload still running when the plugin was disabled),
    // registering does nothing: it would otherwise stay for good and block re-enabling.
    const noop: Dispose = () => {}
    const renames = new Map<string, (name: string) => void>() // command key -> rename it

    const review_: PluginApp['review'] = {
      isOpen,
      fileName: () => (isOpen() ? (file?.name ?? null) : null),
      getColumns: () => (isOpen() ? review.getState().columns.map(toPluginColumn) : []),
      getTabs: () => {
        if (!isOpen()) return []
        const s = review.getState()
        return s.tabs.map((t) => toPluginTab(t, s))
      },
      getActiveTab: () => {
        const tab = activeTab()
        return isOpen() && tab ? toPluginTab(tab, review.getState()) : null
      },
      getRows: (options = {}) => {
        if (!isOpen()) return []
        const s = review.getState()
        const ids = scopedRowIds(s, options.tab ?? s.activeTabId, options.scope ?? 'all')
        return ids.flatMap((id) => (s.rowsById[id] ? [toPluginRow(s.rowsById[id], s.columns)] : []))
      },
      getRowIds: (options = {}) => {
        if (!isOpen()) return []
        const s = review.getState()
        const ids = scopedRowIds(s, options.tab ?? s.activeTabId, options.scope ?? 'all')
        return ids.filter((id) => s.rowsById[id] !== undefined)
      },
      getRow: (id) => {
        const s = review.getState()
        const row = isOpen() ? s.rowsById[id] : undefined
        return row ? toPluginRow(row, s.columns) : null
      }
    }

    // Listeners aren't calls (listenForChunks, listenForTools).
    const { onAiChunk, onToolCall, onToolCancel, ...calls } = deps.api.pluginApi
    void [onAiChunk, onToolCall, onToolCancel]
    const main = plainErrors(calls)
    // The open file's generation, so main refuses a call meant for a file closed since.
    const openGeneration = (): number => {
      if (!isOpen() || !file) throw new Error('No review file is open')
      return file.generation
    }
    const utf8 = new TextEncoder()

    // ra.ai.complete/stream: main sends the request with the user's provider and key; a
    // streamed reply's pieces come back through onAiChunk, by request id.
    const asking = new Set<string>() // this plugin's requests still running
    const ask = async (request: AiRequest, onText?: (text: string) => void): Promise<AiResult> => {
      const input = aiRequest(request)
      const signal = request.signal
      if (!live || signal?.aborted) throw abortError()
      const requestId = crypto.randomUUID()
      const cancel = (): void => void main.aiCancel(info.id, requestId).catch(() => {})
      if (onText) {
        listenForChunks()
        chunkHandlers.set(requestId, guard(onText))
      }
      signal?.addEventListener('abort', cancel)
      asking.add(requestId)
      try {
        return await main.aiComplete(info.id, requestId, input, !!onText)
      } catch (err) {
        throw signal?.aborted || !live ? abortError() : aiFailure(err)
      } finally {
        asking.delete(requestId)
        chunkHandlers.delete(requestId)
        signal?.removeEventListener('abort', cancel)
      }
    }
    disposers.add(() => asking.forEach((id) => void main.aiCancel(info.id, id).catch(() => {})))
    // Its tools still running are told to stop (their signal aborts).
    disposers.add(() => {
      for (const call of toolCalls.values()) if (call.pluginId === info.id) call.controller.abort()
    })

    // The plugin's assistant tools; main gets the whole list (without code) after each change.
    const tools: (PluginToolInput & { key: string })[] = []
    const sendTools = (): void => {
      main
        .setTools(
          info.id,
          tools.map(({ key, ...t }) => (void key, t))
        )
        .catch(onError)
    }

    // The plugin's AI providers; main gets the whole list after each change.
    const providers: PluginProviderInput[] = []
    const sendProviders = (): void => {
      main.setProviders(info.id, [...providers]).catch(onError)
    }

    const app: PluginApp = Object.freeze({
      apiVersion: base.apiVersion,
      appVersion: base.appVersion,
      app: Object.freeze({ language: deps.locale, isDark: () => dark }),
      review: Object.freeze(review_),
      events: Object.freeze({
        on<K extends PluginEventName>(name: K, listener: (payload: PluginEvents[K]) => void) {
          if (!PLUGIN_EVENTS.includes(name))
            throw new TypeError(`Unknown event "${String(name)}"; see PluginEvents`)
          checkFn('The listener', listener)
          if (!live) return noop
          const entry = { name, run: guard(listener as (payload: unknown) => void) }
          mine.add(entry)
          return track(() => mine.delete(entry))
        }
      }),
      commands: Object.freeze({
        register(command) {
          const key = commandKey(info.id, checkId('A command', command?.id))
          checkFn('A command’s run', command.run)
          const name = checkText('A command’s name', command.name)
          const hotkey = command.hotkey ?? undefined
          if (hotkey !== undefined && !AcceleratorSchema.safeParse(hotkey).success)
            throw new TypeError(
              `A command’s hotkey must look like "CmdOrCtrl+Alt+W" (Ctrl or Alt, then a letter, digit or F-key); got ${String(hotkey)}`
            )
          if (!live) return noop
          taken(store.getState().commands, key, 'Command')
          const added = add('commands', { ...from, key, name, hotkey, run: guard(command.run) })
          renames.set(key, (next) => added.update({ name: next }))
          return track(() => {
            renames.delete(key)
            added()
          })
        },
        setName(id, name) {
          const key = commandKey(info.id, checkId('A command', id))
          const next = checkText('A command’s name', name)
          const rename = renames.get(key)
          if (!live) return
          if (!rename) throw new Error(`Command "${id}" isn’t registered`)
          rename(next)
        }
      }),
      ui: Object.freeze({
        notice(text) {
          if (live) deps.notice(`${info.name}: ${String(text).slice(0, 500)}`)
        },
        confirm(options) {
          const title = checkText('A confirm’s title', options?.title)
          return new Promise<boolean>((resolve) => {
            if (!live) return resolve(false)
            const request: ConfirmRequest = {
              title,
              message: options.message === undefined ? undefined : String(options.message),
              confirmText:
                options.confirmText === undefined ? undefined : String(options.confirmText),
              cancelText: options.cancelText === undefined ? undefined : String(options.cancelText),
              pluginName: info.name,
              resolve: (ok) => {
                finish(ok)
                undo()
              }
            }
            // The first answer counts: the user's, or false if the plugin unloads first.
            const finish = (ok: boolean): void => {
              if (!store.getState().confirms.includes(request)) return
              store.setState((s) => ({ confirms: s.confirms.filter((c) => c !== request) }))
              resolve(ok)
            }
            const undo = track(() => finish(false))
            store.setState((s) => ({ confirms: [...s.confirms, request] }))
          })
        },
        addRowMenuItem(item) {
          const key = commandKey(info.id, checkId('A row menu item', item?.id))
          checkFn('A row menu item’s run', item.run)
          const title = checkText('A row menu item’s title', item.title)
          if (!live) return noop
          taken(store.getState().rowItems, key, 'Row menu item')
          return track(add('rowItems', { ...from, key, title, run: guard(item.run) }))
        },
        addStatusBarItem() {
          const el = (deps.doc ?? document).createElement('span')
          el.className = 'plugin-status-item'
          el.dataset.plugin = info.id
          const key = `${info.id}/${Math.random().toString(36).slice(2)}`
          if (!live) return { el, dispose: noop }
          return { el, dispose: track(add('statusItems', { ...from, key, el })) }
        },
        addPanel(spec) {
          const key = `${info.id}/${checkId('A panel', spec?.id)}`
          checkFn('A panel’s onOpen', spec.onOpen)
          const title = checkText('A panel’s title', spec.title)
          if (live) taken(store.getState().panels, key, 'Panel')
          const el = (deps.doc ?? document).createElement('div')
          el.className = 'plugin-panel'
          el.dataset.plugin = info.id
          const onOpen = guard((tabId: number) => spec.onOpen(el, tabId))
          const onClose = guard(() => spec.onClose?.(el), true)
          const added = live ? add('panels', { ...from, key, title, el, onOpen, onClose }) : null
          const dispose = added ? track(added) : noop
          const isShown = (): boolean => isOpen() && activeTab()?.view.pluginPanel === key
          const handle: PanelHandle = {
            el,
            open: () => live && openPanel(key),
            close: () => {
              const tab = activeTab()
              if (live && tab && isShown()) closePanel(tab.id)
            },
            toggle: () => (isShown() ? handle.close() : handle.open()),
            isOpen: isShown,
            setTitle: (next) => {
              const text = checkText('A panel’s title', next)
              if (live) added?.update({ title: text })
            },
            dispose
          }
          return Object.freeze(handle)
        },
        openDialog: async (options = {}) => main.openDialog(info.id, options),
        saveDialog: async (options = {}) => main.saveDialog(info.id, options)
      }),
      storage: Object.freeze({
        load: async () => main.loadData(info.id),
        save: async (data: unknown) => main.saveData(info.id, data)
      }),
      fileStorage: Object.freeze({
        get: async (key: string) => main.fileGet(info.id, key, openGeneration()),
        set: async (key: string, value: unknown) =>
          main.fileSet(info.id, key, value, openGeneration()),
        delete: async (key: string) => main.fileDelete(info.id, key, openGeneration()),
        keys: async () => main.fileKeys(info.id, openGeneration())
      }),
      async requestUrl(request) {
        const {
          throw: throws = true,
          contentType,
          ...input
        } = typeof request === 'string' ? ({ url: request } as RequestUrlParam) : request
        if (contentType) input.headers = { 'content-type': contentType, ...input.headers }
        const res = await main.request(info.id, input)
        if (throws && res.status >= 400)
          throw new Error(`Request failed, status ${res.status}: ${input.url}`)
        return toResponse(res)
      },
      fs: Object.freeze({
        readText: async (path: string) =>
          new TextDecoder().decode(await main.fsRead(info.id, path)),
        readBytes: async (path: string) => main.fsRead(info.id, path),
        writeText: async (path: string, text: string) =>
          main.fsWrite(info.id, path, utf8.encode(String(text))),
        writeBytes: async (path: string, bytes: Uint8Array) => main.fsWrite(info.id, path, bytes),
        list: async (path: string) => main.fsList(info.id, path),
        exists: async (path: string) => main.fsExists(info.id, path),
        mkdir: async (path: string) => main.fsMkdir(info.id, path)
      }),
      ai: Object.freeze({
        complete: (request: AiRequest) => ask(request),
        stream: async (request: AiRequest, onText: (text: string) => void) => {
          checkFn('onText', onText)
          return ask(request, onText)
        },
        registerTool(tool) {
          const { run, ...described } = tool ?? ({} as PluginTool)
          checkFn('A tool’s run', run)
          const parsed = PluginToolSchema.safeParse(described)
          if (!parsed.success)
            throw new TypeError(`A tool is not valid: ${parsed.error.issues[0].message}`)
          const entry = parsed.data
          const key = `${info.id}__${entry.name}`
          if (key.length > 64)
            throw new TypeError(
              `A tool’s name is too long together with the plugin’s id ("${key}": 64 characters at most)`
            )
          if (!live) return noop
          if (tools.some((t) => t.name === entry.name))
            throw new Error(`Tool "${entry.name}" is already registered`)
          listenForTools()
          // Read only by contract: the tool gets the review's reads and a stop signal.
          const context = Object.freeze({ review: app.review })
          const runner: ToolRunner = async (input, signal) => {
            if (!live) throw new Error('The plugin was turned off')
            const result: unknown = await run(input, { ...context, signal })
            if (typeof result === 'string') return result
            if (result === undefined) return ''
            return JSON.stringify(result) ?? ''
          }
          const mine = toolRunners.get(info.id) ?? new Map<string, ToolRunner>()
          toolRunners.set(info.id, mine.set(entry.name, runner))
          tools.push({ ...entry, key })
          sendTools()
          return track(() => {
            // Only its own: a newer copy of the plugin may have registered the same name.
            if (mine.get(entry.name) === runner) mine.delete(entry.name)
            tools.splice(
              tools.findIndex((t) => t.key === key),
              1
            )
            if (live) sendTools()
            // As for providers: a plugin unloaded while still served must say so itself.
            else if (!tools.length) main.setTools(info.id, []).catch(() => {})
          })
        },
        registerSkill(skill) {
          const parsed = PluginSkillSchema.safeParse(skill)
          if (!parsed.success)
            throw new TypeError(`A skill is not valid: ${parsed.error.issues[0].message}`)
          const { id, ...rest } = parsed.data
          const key = `${info.id}/${id}`
          if (!live) return noop
          taken(store.getState().skills, key, 'Skill')
          return track(add('skills', { ...from, key, ...rest }))
        },
        registerProvider(provider) {
          const parsed = PluginProviderSchema.safeParse(provider)
          if (!parsed.success)
            throw new TypeError(`A provider is not valid: ${parsed.error.issues[0].message}`)
          const entry = parsed.data
          if (!live) return noop
          if (providers.some((p) => p.id === entry.id))
            throw new Error(`Provider "${entry.id}" is already registered`)
          providers.push(entry)
          sendProviders()
          return track(() => {
            providers.splice(providers.indexOf(entry), 1)
            if (live) sendProviders()
            // Unloading: main drops them itself when it stops serving the plugin, but a
            // plugin unloaded while still enabled (e.g. its onload failed) is still served.
            else if (!providers.length) main.setProviders(info.id, []).catch(() => {})
          })
        }
      }),
      settings: Object.freeze({
        addSection(section) {
          checkFn('A settings section’s render', section?.render)
          const cleanups = new WeakMap<HTMLElement, () => void>()
          const key = `${info.id}/${Math.random().toString(36).slice(2)}`
          const render = guard((el: HTMLElement) => {
            const cleanup = section.render(el)
            if (typeof cleanup === 'function') cleanups.set(el, guard(cleanup, true))
          })
          const close = (el: HTMLElement): void => {
            cleanups.get(el)?.()
            cleanups.delete(el)
          }
          if (!live) return noop
          return track(add('sections', { ...from, key, render, close }))
        }
      })
    })

    return {
      app,
      dispose() {
        live = false
        for (const d of [...disposers]) d()
        if (listeners.get(info.id) === mine) listeners.delete(info.id)
      }
    }
  }

  function start(): Unsubscribe {
    // Opening and closing files: fileOpened once the store has loaded the file main
    // opened, fileClosed when main says none is open; in between, the store's changes.
    const check = (): void => {
      if (isOpen() && announced !== file!.generation) {
        announced = file!.generation
        emit({ name: 'fileOpened', payload: { name: file!.name } })
      } else if (!file && announced !== null) {
        announced = null
        emit({ name: 'fileClosed', payload: {} })
      }
    }
    const offFile = deps.api.file.onChanged((f) => {
      file = f
      check()
    })
    deps.api.file
      .current()
      .then((f) => {
        file ??= f
        check()
      })
      .catch((err) => console.error('Plugins: could not ask which file is open', err))
    const offReview = review.subscribe((next, prev) => {
      const wasAnnounced = announced
      check()
      if (wasAnnounced === null || announced !== wasAnnounced) return // just opened
      if (prev.file?.generation !== next.file?.generation || next.status !== 'ready') return
      for (const event of reviewEvents(prev, next)) emit(event)
    })
    const offTheme = deps.api.theme.onChange((d) => {
      dark = d
      emit({ name: 'themeChanged', payload: { dark: d } })
    })
    deps.api.theme
      .isDark()
      .then((d) => (dark = d))
      .catch(() => {})
    const offLocale = deps.onLocaleChange((language) =>
      emit({ name: 'languageChanged', payload: { language } })
    )
    // Plugin command hotkeys: like the app's own, ignored while a dialog is open.
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.repeat || deps.dialogOpen?.()) return
      const { commands } = store.getState()
      if (!commands.length) return
      const keys = commandHotkeys(commands, review.getState().settings)
      const hit = commands.find((c) => {
        const k = keys.get(c.key)
        return k !== undefined && matchesHotkey(e, k, deps.isMac)
      })
      if (!hit) return
      e.preventDefault()
      hit.run()
    }
    const keys = deps.keys ?? window
    keys.addEventListener('keydown', onKey as EventListener)
    return () => {
      offFile()
      offReview()
      offTheme()
      offLocale()
      keys.removeEventListener('keydown', onKey as EventListener)
    }
  }

  return { store, createApp, start, openPanel, closePanel }
}
