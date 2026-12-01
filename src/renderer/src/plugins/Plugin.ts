import { PLUGIN_API_VERSION } from '../../../shared/ipc'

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

// The `ra` object (the app as plugins see it). M12a step 2 adds the read API, commands,
// panels, storage and the rest; within one apiVersion things are only added.
export type PluginApp = {
  readonly apiVersion: number
  readonly appVersion: string
}

export type PluginManifest = {
  readonly id: string
  readonly name: string
  readonly version: string
}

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
