import { IPC } from '../shared/ipc'
import { createToolHost } from './llm/tools'
import { liveWindow } from './review'

// The one host for plugins' assistant tools (spec §15): plugins register through
// pluginApi.ts, the assistant (assistant.ts) runs them. The page runs the tool's code.
export const toolHost = createToolHost({
  send: (call) => liveWindow()?.webContents.send(IPC.pluginToolCall, call),
  cancel: (callId) => liveWindow()?.webContents.send(IPC.pluginToolCancel, callId)
})
