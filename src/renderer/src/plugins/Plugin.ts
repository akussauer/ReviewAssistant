import { PLUGIN_API_VERSION } from '../../../shared/ipc'
import type { Dispose, PluginApp, PluginCommand, PluginManifest } from '../../../shared/pluginApi'

// The base class every community plugin extends (spec §15, plan M12a). Modelled on
// Obsidian's, so its plugin authors feel at home:
//
//   export default class WordCount extends Plugin {
//     onload() { this.registerDomEvent(document, 'keyup', () => …) }
//     onunload() { … }
//   }
//
// Everything a plugin registers through `register…` is undone when it's disabled, so most
// plugins need no onunload at all. Plugin code is user-trusted (it runs in the page with
// full access); this class is about tidy loading and unloading, not security.

// `this.app` is the `ra` object (shared/pluginApi.ts): the app as plugins see it. Each
// plugin gets its own, and everything registered through it is removed on unload too.
export type { PluginApp, PluginManifest }

// Clean-ups per plugin, kept outside the instance so a plugin can't lose or replace them.
const cleanups = new WeakMap<Plugin, Array<() => void>>()

export class Plugin {
  readonly app: PluginApp
  readonly manifest: PluginManifest

  constructor(app: PluginApp, manifest: PluginManifest) {
    this.app = app
    this.manifest = manifest
    cleanups.set(this, [])
  }

  // Called with `ra` (the same as this.app) when the plugin is enabled, or the app starts
  // with it enabled. May be async. Plugins override it; the base does nothing.
  onload(ra: PluginApp): void | Promise<void> {
    void ra
  }

  // Called when it's disabled, before the registered clean-ups run.
  onunload(): void {
    return undefined
  }

  // Runs `cleanup` when the plugin is unloaded.
  register(cleanup: () => void): void {
    cleanups.get(this)?.push(cleanup)
  }

  // addEventListener that is removed again on unload.
  registerDomEvent(
    target: Window | Document | HTMLElement,
    type: string,
    listener: (event: Event) => void,
    options?: boolean | AddEventListenerOptions
  ): void {
    target.addEventListener(type, listener, options)
    this.register(() => target.removeEventListener(type, listener, options))
  }

  // setInterval id that is cleared on unload; returns the id.
  registerInterval(id: number): number {
    this.register(() => window.clearInterval(id))
    return id
  }

  // Obsidian's names for two common calls: a Plugins-menu command, and a dispose function
  // (e.g. from app.events.on) to run on unload.
  addCommand(command: PluginCommand): Dispose {
    return this.app.commands.register(command)
  }

  registerEvent(dispose: Dispose): void {
    this.register(dispose)
  }

  // Obsidian's names for this plugin's saved settings (app.storage: data.json).
  loadData(): Promise<unknown> {
    return this.app.storage.load()
  }

  saveData(data: unknown): Promise<void> {
    return this.app.storage.save(data)
  }
}

// For the host: runs a plugin's clean-ups, newest first; each one's error is passed on
// without stopping the rest.
export function runCleanups(plugin: Plugin, onError: (err: unknown) => void): void {
  const list = cleanups.get(plugin) ?? []
  cleanups.set(plugin, [])
  for (const cleanup of list.reverse()) {
    try {
      cleanup()
    } catch (err) {
      onError(err)
    }
  }
}

export const API_VERSION = PLUGIN_API_VERSION
