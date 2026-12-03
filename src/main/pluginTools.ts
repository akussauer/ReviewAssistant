import { IPC } from '../shared/ipc'
import { pluginToolNote, type PluginToolListing } from '../shared/mcp'
import { createToolHost, type ToolSpec } from './llm/tools'
import { config, liveWindow } from './review'

// The one host for plugins' assistant tools (spec §15): plugins register through
// pluginApi.ts, the assistant (assistant.ts) and Claude Desktop (claudeDesktop.ts) run
// them. The page runs the tool's code.
export const toolHost = createToolHost({
  send: (call) => liveWindow()?.webContents.send(IPC.pluginToolCall, call),
  cancel: (callId) => liveWindow()?.webContents.send(IPC.pluginToolCancel, callId)
})

// ---- Claude Desktop: only the tools of plugins whose switch is on (off by default)

const desktopListeners = new Set<() => void>()

export const offersToDesktop = (pluginId: string): boolean =>
  config.get().pluginDesktopTools.includes(pluginId)

export const desktopTools = (): ToolSpec[] =>
  toolHost.list().filter((t) => offersToDesktop(t.plugin.id))

export const desktopListings = (): PluginToolListing[] =>
  desktopTools().map((t) => ({
    name: t.name,
    title: t.title,
    description: t.description + pluginToolNote(t.plugin.name),
    inputSchema: t.inputSchema
  }))

// Called when the tools Claude Desktop may be offered could have changed: a plugin's tools,
// or a switch. (Listeners compare the lists themselves.)
export function onDesktopToolsChanged(cb: () => void): () => void {
  desktopListeners.add(cb)
  const stop = toolHost.onChanged(cb)
  return () => {
    desktopListeners.delete(cb)
    stop()
  }
}

export function setDesktopTools(pluginId: string, on: boolean): void {
  const others = config.get().pluginDesktopTools.filter((id) => id !== pluginId)
  config.update({ pluginDesktopTools: on ? [...others, pluginId] : others })
  desktopListeners.forEach((cb) => cb())
}

export function forgetDesktopTools(pluginId: string): void {
  if (offersToDesktop(pluginId)) setDesktopTools(pluginId, false)
}
