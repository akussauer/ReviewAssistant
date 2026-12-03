import { randomUUID } from 'crypto'
import {
  TOOL_RESULT_CHARS,
  type PluginToolCall,
  type PluginToolInput,
  type PluginToolOutcome
} from '../../shared/ipc'

// The tools plugins offer the assistant (ra.ai.registerTool, spec §15). A tool's code runs
// in the page with its plugin, so main asks the page to run it and waits for the answer,
// with a time limit. Tools are read-only by contract: their result only goes to the model.

export type ToolSpec = {
  name: string // as the model sees it: "<plugin id>__<tool name>"
  title: string // as the user sees it
  description: string
  inputSchema: Record<string, unknown>
  plugin: { id: string; name: string }
}

export const TOOL_TIMEOUT_MS = 120_000 // a tool may itself ask the AI (ra.ai.complete)
export const MAX_RESULT_CHARS = TOOL_RESULT_CHARS // what the model gets of a tool's result

export type ToolHostDeps = {
  send(call: PluginToolCall): void // to the page, which runs the tool
  cancel(callId: string): void // the page's tool is told to stop (its signal aborts)
  timeoutMs?: number
}

export type ToolHost = {
  setPluginTools(plugin: { id: string; name: string }, tools: PluginToolInput[]): void
  dropPlugin(id: string): void // it stopped: its tools go, its running calls fail
  clear(): void // the page reloads
  list(): ToolSpec[]
  // Runs a tool for the assistant; rejects with a reason the model can read.
  run(name: string, input: unknown, signal: AbortSignal): Promise<string>
  result(outcome: PluginToolOutcome): void // the page's answer
  onChanged(cb: () => void): () => void
}

type Pending = {
  pluginId: string
  resolve(result: string): void
  reject(err: Error): void
}

export function createToolHost(deps: ToolHostDeps): ToolHost {
  const byPlugin = new Map<string, ToolSpec[]>()
  const pending = new Map<string, Pending>()
  const listeners = new Set<() => void>()
  const changed = (): void => listeners.forEach((cb) => cb())

  const failPending = (pluginId: string | null, reason: string): void => {
    for (const [callId, p] of pending)
      if (pluginId === null || p.pluginId === pluginId) {
        pending.delete(callId)
        p.reject(new Error(reason))
      }
  }

  return {
    setPluginTools(plugin, tools) {
      const before = JSON.stringify(byPlugin.get(plugin.id) ?? [])
      const specs = tools.map((t): ToolSpec => ({
        name: `${plugin.id}__${t.name}`,
        title: t.title ?? t.name,
        description: t.description,
        inputSchema: t.inputSchema,
        plugin: { ...plugin }
      }))
      // "a__b" + "c" and "a" + "b__c" give the same name; providers refuse two alike.
      for (const [other, list] of byPlugin)
        for (const t of list)
          if (other !== plugin.id && specs.some((s) => s.name === t.name))
            throw new Error(`A tool called "${t.name}" is already offered by ${t.plugin.name}`)
      if (specs.length) byPlugin.set(plugin.id, specs)
      else byPlugin.delete(plugin.id)
      if (JSON.stringify(specs) !== before) changed()
    },
    dropPlugin(id) {
      failPending(id, 'The plugin that offers this tool was turned off')
      if (byPlugin.delete(id)) changed()
    },
    clear() {
      failPending(null, 'The app reloaded its plugins')
      if (byPlugin.size) {
        byPlugin.clear()
        changed()
      }
    },
    list: () => [...byPlugin.values()].flat(),
    run(name, input, signal) {
      const tool = [...byPlugin.values()].flat().find((t) => t.name === name)
      if (!tool) return Promise.reject(new Error(`There is no tool called "${name}"`))
      if (signal.aborted) return Promise.reject(new Error('Stopped'))
      const callId = randomUUID()
      return new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => {
          if (!pending.delete(callId)) return
          deps.cancel(callId)
          reject(
            new Error(`The tool took longer than ${(deps.timeoutMs ?? TOOL_TIMEOUT_MS) / 1000} s`)
          )
        }, deps.timeoutMs ?? TOOL_TIMEOUT_MS)
        const onAbort = (): void => {
          if (!pending.delete(callId)) return
          deps.cancel(callId)
          reject(new Error('Stopped'))
        }
        const done = (): void => {
          clearTimeout(timer)
          signal.removeEventListener('abort', onAbort)
        }
        pending.set(callId, {
          pluginId: tool.plugin.id,
          resolve: (r) => {
            done()
            resolve(
              r.length > MAX_RESULT_CHARS ? `${r.slice(0, MAX_RESULT_CHARS)}\n[…cut short]` : r
            )
          },
          reject: (e) => {
            done()
            reject(e)
          }
        })
        signal.addEventListener('abort', onAbort)
        deps.send({
          callId,
          pluginId: tool.plugin.id,
          name: name.slice(tool.plugin.id.length + 2),
          input
        })
      })
    },
    result(outcome) {
      const p = pending.get(outcome.callId)
      if (!p) return // timed out, stopped, or never asked
      pending.delete(outcome.callId)
      if (outcome.ok) p.resolve(outcome.result)
      else p.reject(new Error(outcome.error))
    },
    onChanged(cb) {
      listeners.add(cb)
      return () => listeners.delete(cb)
    }
  }
}
