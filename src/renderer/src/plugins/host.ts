import { createStore, type StoreApi } from 'zustand/vanilla'
import { PLUGIN_API_VERSION, type Api, type RunnablePlugin } from '../../../shared/ipc'
import type { PluginApp } from '../../../shared/pluginApi'
import { Plugin, runCleanups } from './Plugin'

// The page's plugin host (spec §15, plan M12a): runs the plugins main says may run, all
// together in this page (like Obsidian), and loads/unloads them live when that changes.
// A plugin's errors are caught, sent to main (Logs/plugins.log) and shown; the app and the
// other plugins carry on. A plugin that loops forever can't be stopped from here: main's
// Restricted mode handles that.

export type PluginHostState = {
  loaded: string[] // ids running now
  errors: Record<string, string> // id -> the latest error, until it's disabled
}

export type PluginHost = {
  store: StoreApi<PluginHostState>
  // Brings the running plugins in line with main's list. Calls are queued, never overlap.
  sync(): Promise<void>
  // Unloads everything (tests; the page closing doesn't need it).
  unloadAll(): void
  // Catches errors a plugin throws later (timers, event handlers, promises), attributed by
  // the plugin:// address in the stack. Returns a function that stops listening.
  watchRuntimeErrors(target?: Window): () => void
}

// Builds one plugin's `ra` object (plugins/runtime.ts); dispose() removes everything the
// plugin registered through it. `onError` reports errors from the plugin's callbacks.
export type CreateApp = (
  info: RunnablePlugin,
  base: { apiVersion: number; appVersion: string },
  onError: (err: unknown) => void
) => { app: PluginApp; dispose(): void }

type Options = {
  api: Api
  appVersion: () => Promise<string>
  createApp?: CreateApp
  // Imports a plugin's entry; a function so tests can stand in for the real import().
  importEntry?: (url: string) => Promise<{ default?: unknown }>
  onError?: (name: string, message: string) => void // shows it to the user
  onloadTimeout?: number
}

const ID_IN_URL = /plugin:\/\/([a-z0-9][a-z0-9_-]*)\//

// Which plugin an error came from, by the plugin:// address in its stack or file name.
export function pluginIdOf(where: string | undefined): string | null {
  return where ? (ID_IN_URL.exec(where)?.[1] ?? null) : null
}

// The schema's limit for a report (shared/schemas.ts); longer ones are cut, not lost.
const MAX_REPORT = 10_000
const message = (err: unknown): string =>
  (err instanceof Error ? (err.stack ?? err.message) : String(err)).slice(0, MAX_REPORT)
// A plugin throwing on every frame or key must not flood the logs or the status bar.
const RUNTIME_GAP_MS = 1000

export function createPluginHost(opts: Options): PluginHost {
  const importEntry = opts.importEntry ?? ((url) => import(/* @vite-ignore */ url))
  const timeout = opts.onloadTimeout ?? 10_000
  const store = createStore<PluginHostState>()(() => ({ loaded: [], errors: {} }))
  const running = new Map<string, { info: RunnablePlugin; plugin: Plugin; dispose(): void }>()
  // Tests run without the app's runtime: plugins then get only the versions.
  const createApp: CreateApp =
    opts.createApp ?? ((_info, base) => ({ app: base as PluginApp, dispose: () => {} }))
  // id@version that failed to load: not retried until disabled, or a new version arrives.
  const failed = new Set<string>()
  const key = (p: RunnablePlugin): string => `${p.id}@${p.version}`
  const lastRuntime = new Map<string, number>() // id -> when its last runtime error was reported
  let loads = 0
  let queue: Promise<void> = Promise.resolve()
  let base: { apiVersion: number; appVersion: string } | null = null

  const publish = (): void => store.setState({ loaded: [...running.keys()] })

  const report = (info: { id: string; name: string }, phase: Phase, err: unknown): void => {
    const text = message(err)
    console.error(`Plugin ${info.id} (${phase})`, err)
    store.setState((s) => ({ errors: { ...s.errors, [info.id]: text.split('\n')[0] } }))
    opts.onError?.(info.name, text.split('\n')[0])
    opts.api.plugins
      .reportError({ id: info.id, phase, message: text })
      .catch((e) => console.error('Could not log the plugin error', e))
  }

  const unload = (id: string): void => {
    const entry = running.get(id)
    if (!entry) return
    running.delete(id)
    try {
      entry.plugin.onunload()
    } catch (err) {
      report(entry.info, 'onunload', err)
    }
    runCleanups(entry.plugin, (err) => report(entry.info, 'onunload', err))
    try {
      entry.dispose()
    } catch (err) {
      console.error(`Plugin ${id}: removing what it registered failed`, err)
    }
  }

  // An error from a plugin's own code after onload (callbacks, timers, promises); at most
  // one report a second per plugin, so a plugin throwing on every key can't flood.
  const reportRuntime = (info: RunnablePlugin, err: unknown): void => {
    const now = Date.now()
    if (now - (lastRuntime.get(info.id) ?? -Infinity) < RUNTIME_GAP_MS) return
    lastRuntime.set(info.id, now)
    report(info, 'runtime', err)
  }

  const load = async (info: RunnablePlugin): Promise<void> => {
    let mod: { default?: unknown }
    try {
      base ??= Object.freeze({
        apiVersion: PLUGIN_API_VERSION,
        appVersion: await opts.appVersion()
      })
      // A fresh address each time, so re-enabling runs the plugin's current main file.
      // Files it imports by relative path stay cached; plugins are expected to be one
      // bundled file (the template's esbuild build makes one).
      mod = await importEntry(`${info.entry}?load=${++loads}`)
    } catch (err) {
      failed.add(key(info))
      return report(info, 'load', err)
    }
    const Main = mod.default
    if (typeof Main !== 'function' || !(Main.prototype instanceof Plugin)) {
      failed.add(key(info))
      return report(
        info,
        'load',
        new Error('main.js must `export default` a class that extends Plugin')
      )
    }
    let plugin: Plugin
    const { app, dispose } = createApp(info, base, (err) => reportRuntime(info, err))
    try {
      const manifest = Object.freeze({ id: info.id, name: info.name, version: info.version })
      plugin = new (Main as new (a: PluginApp, m: typeof manifest) => Plugin)(app, manifest)
    } catch (err) {
      dispose()
      failed.add(key(info))
      return report(info, 'load', err)
    }
    running.set(info.id, { info, plugin, dispose })
    // onload failing (now, or after the slow notice) undoes whatever it registered.
    const onloadFailed = (err: unknown): void => {
      failed.add(key(info))
      report(info, 'onload', err)
      if (running.get(info.id)?.plugin === plugin) unload(info.id)
      publish()
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const slow = new Promise<'slow'>((resolve) => {
        timer = setTimeout(() => resolve('slow'), timeout)
      })
      const onload = Promise.resolve(plugin.onload(app))
      const result = await Promise.race([onload, slow])
      if (result === 'slow') {
        report(info, 'onload', new Error(`onload didn't finish within ${timeout / 1000} s`))
        onload.catch(onloadFailed) // it may still fail later
        publish()
      }
    } catch (err) {
      onloadFailed(err)
    } finally {
      clearTimeout(timer)
    }
  }

  const doSync = async (): Promise<void> => {
    let want: RunnablePlugin[]
    try {
      want = await opts.api.plugins.runnable()
    } catch (err) {
      console.error('Could not get the plugin list', err)
      return
    }
    const wanted = new Map(want.map((p) => [p.id, p]))
    for (const [id, { info }] of running) {
      const next = wanted.get(id)
      if (!next || next.entry !== info.entry || next.version !== info.version) unload(id)
    }
    // A plugin that's no longer wanted may be tried again next time, and its error goes.
    const wantedKeys = new Set(want.map(key))
    for (const k of [...failed]) if (!wantedKeys.has(k)) failed.delete(k)
    store.setState((s) => ({
      errors: Object.fromEntries(Object.entries(s.errors).filter(([id]) => wanted.has(id)))
    }))
    for (const info of want) {
      if (!running.has(info.id) && !failed.has(key(info))) await load(info)
    }
    publish()
  }

  return {
    store,
    sync() {
      queue = queue.then(doSync, doSync)
      return queue
    },
    unloadAll() {
      for (const id of [...running.keys()]) unload(id)
      publish()
    },
    watchRuntimeErrors(target = window) {
      const runtime = (where: string | undefined, err: unknown): void => {
        const entry = running.get(pluginIdOf(where) ?? '')
        if (entry) reportRuntime(entry.info, err)
      }
      const onError = (e: ErrorEvent): void => {
        const err: unknown = e.error ?? new Error(e.message)
        runtime((err instanceof Error && err.stack) || e.filename, err)
      }
      const onRejection = (e: PromiseRejectionEvent): void => {
        const err: unknown = e.reason
        runtime(err instanceof Error ? err.stack : undefined, err)
      }
      target.addEventListener('error', onError)
      target.addEventListener('unhandledrejection', onRejection)
      return () => {
        target.removeEventListener('error', onError)
        target.removeEventListener('unhandledrejection', onRejection)
      }
    }
  }
}

type Phase = 'load' | 'onload' | 'onunload' | 'runtime'
