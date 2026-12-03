import { describe, expect, it, vi } from 'vitest'
import { createStore } from 'zustand/vanilla'
import {
  DEFAULT_SETTINGS,
  type FileInfo,
  type Row,
  type RunnablePlugin,
  type Tab
} from '../../../shared/ipc'
import type { ReviewState, ReviewStore } from '../store/review'
import { commandHotkeys, createPluginRuntime } from './runtime'

// The plugin runtime with a stand-in review store and api (spec §15): what plugins add is
// removed when they unload, their errors never reach the app, and events follow the file.

const FILE: FileInfo = { path: 'C:/a.review', name: 'a.review', generation: 1 }
const tab = (id: number, view: Tab['view'] = {}): Tab => ({
  id,
  label: id === 1 ? 'Main' : `T${id}`,
  type: id === 1 ? 'main' : 'review',
  position: id,
  assistantEnabled: false,
  assistantWidth: null,
  assistantModel: null,
  view,
  rowIds: []
})
const row = (id: number, title: string): Row => ({
  id,
  data: { '1': title },
  position: id,
  height: 80,
  checked: false
})

function reviewStub(): ReviewStore {
  return createStore<Partial<ReviewState>>()((set, get) => ({
    status: 'ready',
    file: FILE,
    columns: [{ id: 1, label: 'Title', type: 'text', options: {}, width: 150, position: 0 }],
    rowsById: { 1: row(1, 'A'), 2: row(2, 'B') },
    rowOrder: [1, 2],
    tabs: [tab(1), tab(2)],
    activeTabId: 1,
    keptRowIds: [],
    settings: DEFAULT_SETTINGS,
    setView: (tabId: number, patch: Partial<Tab['view']>) =>
      set({
        tabs: get().tabs!.map((t) => (t.id === tabId ? { ...t, view: { ...t.view, ...patch } } : t))
      })
  })) as unknown as ReviewStore
}

const info = (id: string): RunnablePlugin => ({
  id,
  folder: id,
  name: `Plugin ${id}`,
  version: '1.0.0',
  entry: `plugin://${id}/main.js`
})
const BASE = { apiVersion: 1, appVersion: '2.2.0' }

type Setup = {
  review: ReviewStore
  runtime: ReturnType<typeof createPluginRuntime>
  notices: string[]
  stop: () => void
  press(init: Partial<KeyboardEvent>): KeyboardEvent
  fileChanged(f: FileInfo | null): void
  themeChanged(dark: boolean): void
  main: Record<string, ReturnType<typeof vi.fn>>
}

function setup(open: FileInfo | null = FILE): Setup {
  const review = reviewStub()
  let onFile: (f: FileInfo | null) => void = () => {}
  let onTheme: (dark: boolean) => void = () => {}
  const keyListeners: ((e: KeyboardEvent) => void)[] = []
  const notices: string[] = []
  let aiChunk = (c: { requestId: string; text: string }): void => void c
  // The main-side plugin API: answers as main would for a running plugin.
  const main = {
    loadData: vi.fn(async () => ({ saved: true })),
    saveData: vi.fn(async () => {}),
    fileGet: vi.fn(async () => 'value'),
    fileSet: vi.fn(async () => {}),
    fileDelete: vi.fn(async () => {}),
    fileKeys: vi.fn(async () => ['a']),
    request: vi.fn(async () => ({
      status: 200,
      headers: { 'content-type': 'application/json' },
      bytes: new TextEncoder().encode('{"ok":true}')
    })),
    fsRead: vi.fn(async () => new TextEncoder().encode('héllo')),
    fsWrite: vi.fn(async () => {}),
    fsList: vi.fn(async () => []),
    fsExists: vi.fn(async () => true),
    fsMkdir: vi.fn(async () => {}),
    openDialog: vi.fn(async () => null),
    saveDialog: vi.fn(async () => 'C:/out.bib'),
    setProviders: vi.fn(async () => {}),
    // Replies "ok", streaming it first through the chunk listener when asked to.
    aiComplete: vi.fn(async (_id: string, requestId: string, _req: unknown, stream: boolean) => {
      if (stream) aiChunk({ requestId, text: 'o' })
      if (stream) aiChunk({ requestId, text: 'k' })
      return { text: 'ok', model: 'a', tokensIn: 1, tokensOut: 1, cost: null, costEstimated: false }
    }),
    aiCancel: vi.fn(async () => {}),
    setTools: vi.fn(async () => {}),
    toolResult: vi.fn(async () => {}),
    onToolCall: vi.fn(() => () => {}),
    onToolCancel: vi.fn(() => () => {}),
    onAiChunk: vi.fn((cb: (c: { requestId: string; text: string }) => void) => {
      aiChunk = cb
      return () => {}
    })
  }
  const runtime = createPluginRuntime({
    review,
    api: {
      file: {
        current: async () => open,
        onChanged: (cb: (f: FileInfo | null) => void) => {
          onFile = cb
          return () => {}
        }
      },
      theme: {
        isDark: async () => false,
        onChange: (cb: (dark: boolean) => void) => {
          onTheme = cb
          return () => {}
        }
      },
      pluginApi: main
    } as never,
    locale: () => 'de',
    onLocaleChange: () => () => {},
    notice: (text) => notices.push(text),
    doc: {
      createElement: () => ({ className: '', dataset: {} }) as unknown as HTMLElement
    } as never,
    keys: {
      addEventListener: (_: string, l: EventListener) => keyListeners.push(l as never),
      removeEventListener: () => {}
    } as never
  })
  const stop = runtime.start()
  const press = (init: Partial<KeyboardEvent>): KeyboardEvent => {
    const e = {
      key: '',
      code: '',
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      repeat: false,
      defaultPrevented: false,
      preventDefault: vi.fn(),
      ...init
    } as unknown as KeyboardEvent
    keyListeners.forEach((l) => l(e))
    return e
  }
  return {
    review,
    runtime,
    notices,
    stop,
    press,
    fileChanged: (f: FileInfo | null) => onFile(f),
    themeChanged: (d: boolean) => onTheme(d),
    main
  }
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

describe('commandHotkeys', () => {
  const settings = { hotkeys: DEFAULT_SETTINGS.hotkeys, pluginHotkeys: {} }
  it('uses a suggestion only while it’s free', () => {
    const keys = commandHotkeys(
      [
        { key: 'a:one', hotkey: 'CmdOrCtrl+Alt+W' },
        { key: 'b:two', hotkey: 'CmdOrCtrl+Alt+W' }, // taken by a:one
        { key: 'b:three', hotkey: 'CmdOrCtrl+N' }, // New row
        { key: 'b:four', hotkey: 'CmdOrCtrl+C' }, // Copy
        { key: 'b:five', hotkey: 'nonsense' }
      ],
      settings
    )
    expect([...keys]).toEqual([['a:one', 'CmdOrCtrl+Alt+W']])
  })

  it('prefers what was set in Preferences, where "" means none', () => {
    const keys = commandHotkeys(
      [
        { key: 'a:one', hotkey: 'CmdOrCtrl+Alt+W' },
        { key: 'b:two', hotkey: 'CmdOrCtrl+Alt+Q' }
      ],
      { ...settings, pluginHotkeys: { 'a:one': '', 'c:x': 'CmdOrCtrl+Alt+Q' } }
    )
    expect([...keys]).toEqual([])
  })
})

describe('the plugin runtime', () => {
  it('reads the open review through frozen copies', async () => {
    const { runtime } = setup()
    await tick()
    const { app } = runtime.createApp(info('wc'), BASE, () => {})
    expect(app.review.isOpen()).toBe(true)
    expect(app.review.fileName()).toBe('a.review')
    expect(app.review.getRows().map((r) => r.text.Title)).toEqual(['A', 'B'])
    expect(app.review.getRowIds()).toEqual(app.review.getRows().map((r) => r.id))
    expect(app.review.getActiveTab()).toEqual({ id: 1, label: 'Main', type: 'main', rowCount: 2 })
    expect(app.app.language()).toBe('de')
    expect(() => {
      ;(app.review as { getRows: unknown }).getRows = null
    }).toThrow()
  })

  it('reads nothing while no file is open', async () => {
    const { runtime } = setup(null)
    await tick()
    const { app } = runtime.createApp(info('wc'), BASE, () => {})
    expect(app.review.isOpen()).toBe(false)
    expect(app.review.getRows()).toEqual([])
    expect(app.review.getRowIds()).toEqual([])
    expect(app.review.getRow(1)).toBeNull()
  })

  it('removes everything a plugin added when it unloads', async () => {
    const { runtime } = setup()
    const { app, dispose } = runtime.createApp(info('wc'), BASE, () => {})
    app.commands.register({ id: 'count', name: 'Count', run: () => {} })
    app.ui.addRowMenuItem({ id: 'copy', title: 'Copy', run: () => {} })
    app.ui.addStatusBarItem()
    app.ui.addPanel({ id: 'panel', title: 'Words', onOpen: () => {} })
    app.settings.addSection({ render: () => {} })
    const other = runtime.createApp(info('other'), BASE, () => {})
    other.app.commands.register({ id: 'count', name: 'Count', run: () => {} })
    const s = runtime.store.getState()
    expect(
      [s.commands, s.rowItems, s.statusItems, s.panels, s.sections].map((l) => l.length)
    ).toEqual([2, 1, 1, 1, 1])
    dispose()
    const after = runtime.store.getState()
    expect(after.commands.map((c) => c.key)).toEqual(['other:count'])
    expect([after.rowItems, after.statusItems, after.panels, after.sections].flat()).toEqual([])
  })

  it('refuses bad or repeated ids', () => {
    const { runtime } = setup()
    const { app } = runtime.createApp(info('wc'), BASE, () => {})
    app.commands.register({ id: 'go', name: 'Go', run: () => {} })
    expect(() => app.commands.register({ id: 'go', name: 'Again', run: () => {} })).toThrow(
      'already registered'
    )
    expect(() => app.commands.register({ id: 'has space', name: 'X', run: () => {} })).toThrow()
    expect(() => app.commands.register({ id: 'x', name: '', run: () => {} })).toThrow()
  })

  it('renames commands and panels in place, so they keep their order and callbacks', () => {
    const { runtime } = setup()
    const { app, dispose } = runtime.createApp(info('wc'), BASE, () => {})
    const run = (): void => {}
    const off = app.commands.register({ id: 'a', name: 'A', hotkey: 'CmdOrCtrl+Alt+W', run })
    app.commands.register({ id: 'b', name: 'B', run })
    const panel = app.ui.addPanel({ id: 'p', title: 'Words', onOpen: run })
    const before = runtime.store.getState().panels[0]
    app.commands.setName('a', 'Ä')
    panel.setTitle('Wörter')
    const s = runtime.store.getState()
    expect(s.commands.map((c) => [c.name, c.hotkey])).toEqual([
      ['Ä', 'CmdOrCtrl+Alt+W'],
      ['B', undefined]
    ])
    expect(s.panels[0].title).toBe('Wörter')
    expect(s.panels[0].onOpen).toBe(before.onOpen)
    expect(() => app.commands.setName('missing', 'X')).toThrow('isn’t registered')
    off() // the renamed command is still the one removed
    expect(runtime.store.getState().commands.map((c) => c.name)).toEqual(['B'])
    expect(() => app.commands.setName('a', 'X')).toThrow()
    dispose()
    expect(runtime.store.getState().panels).toEqual([])
  })

  it('passes errors from plugin callbacks to onError, never to the app', async () => {
    const { runtime, press } = setup()
    const errors: unknown[] = []
    const { app } = runtime.createApp(info('wc'), BASE, (err) => errors.push(err))
    app.commands.register({
      id: 'boom',
      name: 'Boom',
      hotkey: 'CmdOrCtrl+Alt+B',
      run: () => {
        throw new Error('sync')
      }
    })
    app.commands.register({
      id: 'later',
      name: 'Later',
      run: async () => Promise.reject(new Error('async'))
    })
    const e = press({ key: 'b', code: 'KeyB', ctrlKey: true, altKey: true })
    expect(e.preventDefault).toHaveBeenCalled()
    runtime.store.getState().commands[1].run()
    await tick()
    expect(errors.map((err) => (err as Error).message)).toEqual(['sync', 'async'])
  })

  it('sends store changes as events, and stops once the plugin unloads', async () => {
    const { runtime, review, fileChanged, themeChanged } = setup()
    await tick()
    const seen: string[] = []
    const { app, dispose } = runtime.createApp(info('wc'), BASE, () => {})
    app.events.on('rowsChanged', (p) => seen.push(`rows ${p.rowIds}`))
    app.events.on('tabChanged', (p) => seen.push(`tab ${p.tabId}`))
    app.events.on('fileClosed', () => seen.push('closed'))
    app.events.on('fileOpened', (p) => seen.push(`opened ${p.name}`))
    app.events.on('themeChanged', (p) => seen.push(`dark ${p.dark}`))
    review.setState({ rowsById: { ...review.getState().rowsById, 2: row(2, 'B2') } })
    review.setState({ activeTabId: 2 })
    themeChanged(true)
    fileChanged(null)
    const next = { ...FILE, generation: 2, name: 'b.review' }
    fileChanged(next)
    review.setState({ file: next })
    expect(seen).toEqual(['rows 2', 'tab 2', 'dark true', 'closed', 'opened b.review'])
    expect(app.app.isDark()).toBe(true)
    dispose()
    review.setState({ activeTabId: 1 })
    expect(seen).toHaveLength(5)
  })

  it('opens a panel in the active tab only, remembered per tab', async () => {
    const { runtime, review } = setup()
    await tick()
    const opened: number[] = []
    const { app, dispose } = runtime.createApp(info('wc'), BASE, () => {})
    const panel = app.ui.addPanel({
      id: 'words',
      title: 'Words',
      onOpen: (_el, tabId) => opened.push(tabId)
    })
    panel.open()
    expect(review.getState().tabs[0].view.pluginPanel).toBe('wc/words')
    expect(panel.isOpen()).toBe(true)
    review.setState({ activeTabId: 2 })
    expect(panel.isOpen()).toBe(false)
    panel.toggle()
    expect(review.getState().tabs[1].view.pluginPanel).toBe('wc/words')
    panel.close()
    expect(review.getState().tabs[1].view.pluginPanel).toBeNull()
    // The app calls onOpen when it shows the panel; nothing runs once unloaded.
    runtime.store.getState().panels[0].onOpen(2)
    dispose()
    runtime.store.getState().panels[0]?.onOpen(2)
    expect(opened).toEqual([2])
  })

  it('answers a pending confirm with false when the plugin unloads', async () => {
    const { runtime } = setup()
    const { app, dispose } = runtime.createApp(info('wc'), BASE, () => {})
    const first = app.ui.confirm({ title: 'Sure?' })
    const second = app.ui.confirm({ title: 'Really?' })
    runtime.store.getState().confirms[0].resolve(true)
    expect(await first).toBe(true)
    dispose()
    expect(await second).toBe(false)
    expect(runtime.store.getState().confirms).toEqual([])
  })

  it('names the plugin in its notices', () => {
    const { runtime, notices } = setup()
    const { app } = runtime.createApp(info('wc'), BASE, () => {})
    app.ui.notice('Done')
    expect(notices).toEqual(['Plugin wc: Done'])
  })

  it('ignores registering after unload, so re-enabling works', () => {
    const { runtime } = setup()
    const first = runtime.createApp(info('wc'), BASE, () => {})
    first.dispose()
    // e.g. an async onload that was still running when the plugin was disabled
    first.app.commands.register({ id: 'go', name: 'Go', run: () => {} })
    first.app.ui.addPanel({ id: 'p', title: 'P', onOpen: () => {} })
    first.app.ui.addStatusBarItem()
    first.app.settings.addSection({ render: () => {} })
    const s = runtime.store.getState()
    expect([s.commands, s.panels, s.statusItems, s.sections].flat()).toEqual([])
    const again = runtime.createApp(info('wc'), BASE, () => {})
    expect(() => again.app.commands.register({ id: 'go', name: 'Go', run: () => {} })).not.toThrow()
  })

  it('still runs a section’s clean-up and a panel’s onClose while unloading', () => {
    const { runtime } = setup()
    const ran: string[] = []
    const { app, dispose } = runtime.createApp(info('wc'), BASE, () => {})
    app.settings.addSection({ render: () => () => ran.push('section') })
    app.ui.addPanel({ id: 'p', title: 'P', onOpen: () => {}, onClose: () => ran.push('panel') })
    const { sections, panels } = runtime.store.getState()
    const el = {} as HTMLElement
    sections[0].render(el)
    dispose()
    // React removes the section and panel after the plugin is gone.
    sections[0].close(el)
    panels[0].onClose()
    expect(ran).toEqual(['section', 'panel'])
  })

  it('refuses unknown events and malformed hotkey suggestions', () => {
    const { runtime } = setup()
    const { app } = runtime.createApp(info('wc'), BASE, () => {})
    expect(() => app.events.on('rowChanged' as never, () => {})).toThrow('Unknown event')
    expect(() =>
      app.commands.register({ id: 'x', name: 'X', hotkey: 'Ctrl+W', run: () => {} })
    ).toThrow('hotkey')
  })

  it('gives every listener the same frozen payload', async () => {
    const { runtime, review } = setup()
    await tick()
    const a = runtime.createApp(info('a'), BASE, () => {})
    const b = runtime.createApp(info('b'), BASE, () => {})
    const seen: number[][] = []
    a.app.events.on('rowsChanged', (p) => {
      expect(() => p.rowIds.push(99)).toThrow()
    })
    b.app.events.on('rowsChanged', (p) => seen.push([...p.rowIds]))
    review.setState({ rowsById: { ...review.getState().rowsById, 1: row(1, 'A2') } })
    expect(seen).toEqual([[1]])
  })

  it('leaves plugin hotkeys alone for a held or already-handled key', () => {
    const ran: string[] = []
    const { runtime, press } = setup()
    const { app } = runtime.createApp(info('wc'), BASE, () => {})
    app.commands.register({
      id: 'h',
      name: 'H',
      hotkey: 'CmdOrCtrl+Alt+H',
      run: () => void ran.push('h')
    })
    const key = { key: 'h', code: 'KeyH', ctrlKey: true, altKey: true }
    press({ ...key, defaultPrevented: true })
    press({ ...key, repeat: true })
    press(key)
    expect(ran).toEqual(['h'])
  })

  it('passes storage, network and file calls to main, naming the plugin', async () => {
    const { runtime, main } = setup()
    await tick()
    const { app } = runtime.createApp(info('wc'), BASE, () => {})
    expect(await app.storage.load()).toEqual({ saved: true })
    await app.storage.save({ n: 1 })
    expect(main.saveData).toHaveBeenCalledWith('wc', { n: 1 })
    await app.fileStorage.set('k', [1, 2])
    expect(main.fileSet).toHaveBeenCalledWith('wc', 'k', [1, 2], 1) // file generation 1
    expect(await app.fs.readText('C:/a.txt')).toBe('héllo')
    await app.fs.writeText('C:/b.txt', 'ü')
    expect(main.fsWrite).toHaveBeenCalledWith('wc', 'C:/b.txt', new TextEncoder().encode('ü'))
    expect(await app.ui.saveDialog({ title: 'Export' })).toBe('C:/out.bib')
  })

  it('answers requestUrl with bytes, text and JSON, rejecting failed statuses', async () => {
    const { runtime, main } = setup()
    const { app } = runtime.createApp(info('wc'), BASE, () => {})
    const res = await app.requestUrl('https://example.org/api')
    expect(main.request).toHaveBeenCalledWith('wc', { url: 'https://example.org/api' })
    expect([res.status, res.text, res.json]).toEqual([200, '{"ok":true}', { ok: true }])
    main.request.mockResolvedValueOnce({ status: 404, headers: {}, bytes: new Uint8Array() })
    await expect(app.requestUrl('https://example.org/x')).rejects.toThrow('status 404')
    main.request.mockResolvedValueOnce({ status: 404, headers: {}, bytes: new Uint8Array() })
    expect((await app.requestUrl({ url: 'https://example.org/x', throw: false })).status).toBe(404)
  })

  it('refuses file storage while no file is open', async () => {
    const { runtime, main } = setup(null)
    await tick()
    const { app } = runtime.createApp(info('wc'), BASE, () => {})
    await expect(app.fileStorage.get('k')).rejects.toThrow('No review file is open')
    expect(main.fileGet).not.toHaveBeenCalled()
  })

  it('registers AI providers with main, checked first, and removes them again', () => {
    const { runtime, main } = setup()
    const { app, dispose } = runtime.createApp(info('ds'), BASE, () => {})
    const provider = { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1' }
    const off = app.ai.registerProvider(provider)
    expect(main.setProviders).toHaveBeenLastCalledWith('ds', [provider])
    expect(() => app.ai.registerProvider(provider)).toThrow('already registered')
    expect(() =>
      app.ai.registerProvider({ id: 'x', name: 'X', baseUrl: 'file:///C:/secret' })
    ).toThrow('not valid')
    off()
    expect(main.setProviders).toHaveBeenLastCalledWith('ds', [])
    app.ai.registerProvider(provider)
    main.setProviders.mockClear()
    dispose() // unloading: main is told too, in case the plugin is still served
    expect(main.setProviders).toHaveBeenCalledWith('ds', [])
  })

  it('asks the model through main: complete, stream and cancel', async () => {
    const { runtime, main } = setup()
    const { app, dispose } = runtime.createApp(info('wc'), BASE, () => {})
    const res = await app.ai.complete({ system: 'Be brief', prompt: 'Hi', model: 'a' })
    expect(res.text).toBe('ok')
    expect(main.aiComplete).toHaveBeenLastCalledWith(
      'wc',
      expect.any(String),
      {
        messages: [
          { role: 'system', content: 'Be brief' },
          { role: 'user', content: 'Hi' }
        ],
        model: 'a'
      },
      false
    )
    const pieces: string[] = []
    await app.ai.stream({ prompt: 'Hi' }, (t) => pieces.push(t))
    expect(pieces).toEqual(['o', 'k'])
    await expect(app.ai.complete({ system: 'only instructions' })).rejects.toThrow(
      'needs a user message'
    )
    await expect(app.ai.stream({ prompt: 'Hi' }, null as never)).rejects.toThrow('onText')

    // Cancelling: main is told, and the call rejects with an AbortError.
    const controller = new AbortController()
    main.aiComplete.mockImplementationOnce(
      () =>
        new Promise((_res, reject) => {
          controller.signal.addEventListener('abort', () => reject(new Error('cancelled')))
        }) as never
    )
    const pending = app.ai.complete({ prompt: 'Hi', signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(main.aiCancel).toHaveBeenCalledWith('wc', expect.any(String))
    dispose()
    await expect(app.ai.complete({ prompt: 'Hi' })).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('gives the app’s refusals a code, and checks requests before sending them', async () => {
    const { runtime, main } = setup()
    const { app, dispose } = runtime.createApp(info('wc'), BASE, () => {})
    main.aiComplete.mockRejectedValueOnce(
      new Error(
        "Error invoking remote method 'plugin-api:ai-complete': Error: [ai:no-provider] No AI provider is ready"
      )
    )
    await expect(app.ai.complete({ prompt: 'Hi' })).rejects.toMatchObject({
      code: 'no-provider',
      message: 'No AI provider is ready'
    })
    main.aiComplete.mockClear()
    await expect(
      app.ai.complete({ messages: [{ role: 'robot', content: 'x' }] as never })
    ).rejects.toThrow('role must be system, user or assistant')
    await expect(app.ai.complete({ prompt: { not: 'text' } as never })).rejects.toThrow(
      'content must be text'
    )
    const done = new AbortController()
    done.abort()
    await expect(app.ai.complete({ prompt: 'Hi', signal: done.signal })).rejects.toMatchObject({
      name: 'AbortError'
    })
    expect(main.aiComplete).not.toHaveBeenCalled()

    // A streamed piece arriving after the plugin was turned off is dropped.
    const pieces: string[] = []
    let late = (): void => {}
    main.aiComplete.mockImplementationOnce(
      (...args: unknown[]) =>
        new Promise(() => {
          const chunk = main.onAiChunk.mock.calls[0][0] as (c: object) => void
          late = () => chunk({ requestId: args[1], text: 'late' })
        }) as never
    )
    void app.ai.stream({ prompt: 'Hi' }, (t) => pieces.push(t)).catch(() => {})
    await tick()
    dispose()
    late()
    expect(pieces).toEqual([])
  })

  it('offers tools to main, runs them when asked, and answers', async () => {
    const { runtime, main } = setup()
    await tick()
    const { app, dispose } = runtime.createApp(info('sum'), BASE, () => {})
    const seen: unknown[] = []
    app.ai.registerTool({
      name: 'summarize',
      title: 'Abstract summary',
      description: 'Summarises abstracts',
      inputSchema: { type: 'object' },
      run: (input, ctx) => {
        seen.push(input, ctx.review.getRows().length, typeof (ctx.review as never)['setCell'])
        return { rows: 2 }
      }
    })
    expect(main.setTools).toHaveBeenLastCalledWith('sum', [
      {
        name: 'summarize',
        title: 'Abstract summary',
        description: 'Summarises abstracts',
        inputSchema: { type: 'object' }
      }
    ])
    const call = main.onToolCall.mock.calls[0][0] as (c: object) => void
    call({ callId: 'k1', pluginId: 'sum', name: 'summarize', input: { ids: [1] } })
    await vi.waitFor(() =>
      expect(main.toolResult).toHaveBeenCalledWith({ callId: 'k1', ok: true, result: '{"rows":2}' })
    )
    expect(seen).toEqual([{ ids: [1] }, 2, 'undefined']) // the review's reads only
    call({ callId: 'k2', pluginId: 'sum', name: 'other', input: {} })
    await vi.waitFor(() =>
      expect(main.toolResult).toHaveBeenLastCalledWith({
        callId: 'k2',
        ok: false,
        error: 'The tool "other" isn’t available'
      })
    )
    expect(() =>
      app.ai.registerTool({
        name: 'bad name',
        description: 'x',
        inputSchema: { type: 'object' },
        run: () => 'ok'
      })
    ).toThrow('letters, digits')
    expect(() =>
      app.ai.registerTool({
        name: 'y',
        description: 'x',
        inputSchema: { type: 'string' },
        run: () => 'ok'
      })
    ).toThrow('type: "object"')
    dispose()
    expect(main.setTools).toHaveBeenLastCalledWith('sum', [])
  })

  it('stops a running tool on cancel or when the plugin is turned off, and cuts big answers', async () => {
    const { runtime, main } = setup()
    const { app, dispose } = runtime.createApp(info('sum'), BASE, () => {})
    const signals: AbortSignal[] = []
    app.ai.registerTool({
      name: 'slow',
      description: 'Waits',
      inputSchema: { type: 'object' },
      run: (_input, { signal }) => {
        signals.push(signal)
        return new Promise(() => {})
      }
    })
    app.ai.registerTool({
      name: 'big',
      description: 'Talks a lot',
      inputSchema: { type: 'object' },
      run: () => 'x'.repeat(300_000)
    })
    const call = main.onToolCall.mock.calls[0][0] as (c: object) => void
    const cancel = main.onToolCancel.mock.calls[0][0] as (id: string) => void
    call({ callId: 'k1', pluginId: 'sum', name: 'slow', input: {} })
    call({ callId: 'k2', pluginId: 'sum', name: 'slow', input: {} })
    call({ callId: 'k3', pluginId: 'sum', name: 'big', input: {} })
    await vi.waitFor(() => expect(signals).toHaveLength(2))
    cancel('k1')
    expect(signals.map((s) => s.aborted)).toEqual([true, false])
    dispose()
    expect(signals[1].aborted).toBe(true)
    await vi.waitFor(() =>
      expect(main.toolResult).toHaveBeenCalledWith({
        callId: 'k3',
        ok: true,
        result: expect.stringMatching(/^x{100001}$/)
      })
    )
  })

  it('lists skills for the assistant panel until the plugin unloads', () => {
    const { runtime } = setup()
    const { app, dispose } = runtime.createApp(info('sum'), BASE, () => {})
    const skill = { id: 'critic', name: 'Methods critic', prompt: 'Critique the methods.' }
    app.ai.registerSkill(skill)
    expect(runtime.store.getState().skills).toEqual([
      {
        pluginId: 'sum',
        pluginName: 'Plugin sum',
        key: 'sum/critic',
        name: 'Methods critic',
        prompt: 'Critique the methods.'
      }
    ])
    expect(() => app.ai.registerSkill(skill)).toThrow('already registered')
    expect(() => app.ai.registerSkill({ ...skill, id: 'x', prompt: ' ' })).toThrow('needs a prompt')
    dispose()
    expect(runtime.store.getState().skills).toEqual([])
  })
})
