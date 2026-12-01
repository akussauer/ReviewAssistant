import { useStore } from 'zustand'
import { PLUGIN_API_VERSION } from '../../../shared/ipc'
import { localeStore, tNow } from '../lib/i18n'
import { reviewStore } from '../store'
import { createPluginHost, type PluginHostState } from './host'
import { Plugin } from './Plugin'
import { createPluginRuntime, type RuntimeState } from './runtime'

// The page's one plugin host (spec §15). App starts it once; Settings > Plugins calls
// syncPlugins() after every change, so plugins load and unload without a restart.

const dialogOpen = (): boolean =>
  document.querySelector('[role=dialog], [role=alertdialog]') !== null

// What plugins add (commands, panels, …) and their `ra` objects.
export const pluginRuntime = createPluginRuntime({
  review: reviewStore,
  api: window.api,
  locale: () => localeStore.getState().locale,
  onLocaleChange: (cb) =>
    localeStore.subscribe((s, prev) => {
      if (s.locale !== prev.locale) cb(s.locale)
    }),
  notice: (text) => reviewStore.getState().showInfo(text),
  dialogOpen,
  isMac: navigator.platform.startsWith('Mac')
})

export const pluginHost = createPluginHost({
  api: window.api,
  appVersion: () => window.api.ui.appInfo().then((info) => info.version),
  createApp: pluginRuntime.createApp,
  onError: (name, reason) =>
    reviewStore.getState().showError(tNow()('pluginHost.failed', { name, reason }))
})

// What plugin code imports. The starter template turns `import { Plugin } from
// 'review-assistant'` into a read of this global (plain JavaScript plugins use it directly),
// because the page can't resolve a bare module name for a plugin.
const ReviewAssistant = Object.freeze({ Plugin, apiVersion: PLUGIN_API_VERSION })
declare global {
  interface Window {
    ReviewAssistant: typeof ReviewAssistant
  }
}
// configurable: hot reload under `npm run dev` runs this module again.
Object.defineProperty(window, 'ReviewAssistant', { value: ReviewAssistant, configurable: true })

let started = false

// Once, after the page is up.
export function startPlugins(): void {
  if (started) return
  started = true
  pluginRuntime.start()
  pluginHost.watchRuntimeErrors()
  void pluginHost.sync()
}

export const syncPlugins = (): Promise<void> => pluginHost.sync()

export const usePluginHost = <T>(select: (s: PluginHostState) => T): T =>
  useStore(pluginHost.store, select)

export const usePluginRuntime = <T>(select: (s: RuntimeState) => T): T =>
  useStore(pluginRuntime.store, select)
