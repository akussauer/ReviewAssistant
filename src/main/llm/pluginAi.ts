import { contextLimit, estimateTokens, replyCost, type Usage } from '../../shared/assistant'
import {
  aiErrorText,
  type AiErrorCode,
  type ModelInfo,
  type PluginAiChunk,
  type PluginAiRequest,
  type PluginAiResult,
  type PluginAiUsage
} from '../../shared/ipc'
import { t } from '../i18n'
import type { Connection, streamChat } from './providers'

// ra.ai.complete/stream (spec §15, plan M12c): a plugin asks the model, using the provider,
// key and models the user chose in Preferences. The key never leaves main. What each
// plugin's calls cost is added to its running total. Read-only like the assistant: the
// reply only goes back to the plugin; nothing here writes rows or columns.

// At most this many requests per plugin at once, so a looping plugin can't run up costs
// in parallel.
export const MAX_RUNNING_PER_PLUGIN = 4

export type PluginAiDeps = {
  // The saved provider while its check has passed; throws a readable reason otherwise.
  target(): {
    conn: Connection
    models: ModelInfo[]
    enabled: string[] // models ticked in Preferences (or the suggested ones)
    defaultModel: string | null
    fallbackContext: number
  }
  running(id: string): boolean // the plugin runs now (not merely in its unload grace)
  stream: typeof streamChat
  onChunk(chunk: PluginAiChunk): void
  addCost(id: string, cost: { cost: number | null; estimated: boolean }): void
}

export type PluginAi = {
  complete(
    id: string,
    requestId: string,
    request: PluginAiRequest,
    stream: boolean
  ): Promise<PluginAiResult>
  cancel(id: string, requestId: string): void
  stopPlugin(id: string): void // it stopped: its requests are cancelled
  stopAll(): void // the page reloaded
}

export function createPluginAi(deps: PluginAiDeps): PluginAi {
  // By "<plugin id>:<request id>": request ids are made by the page, per plugin.
  const requests = new Map<string, { id: string; controller: AbortController }>()
  const countFor = (id: string): number => [...requests.values()].filter((r) => r.id === id).length
  const keyOf = (id: string, requestId: string): string => `${id}:${requestId}`

  async function complete(
    id: string,
    requestId: string,
    request: PluginAiRequest,
    stream: boolean
  ): Promise<PluginAiResult> {
    if (!deps.running(id)) throw aiError('not-running', `Plugin "${id}" is not running`)
    const key = keyOf(id, requestId)
    if (requests.has(key)) throw new Error('This request is already running')
    if (countFor(id) >= MAX_RUNNING_PER_PLUGIN)
      throw aiError('busy', t('pluginAi.tooMany', { count: MAX_RUNNING_PER_PLUGIN }))
    const target = deps.target()
    const model = request.model ?? target.defaultModel
    if (!model) throw aiError('no-model', t('pluginAi.noModel'))
    // Only models the user offered: they chose what may be spent.
    if (!target.enabled.includes(model))
      throw aiError('model-not-allowed', t('pluginAi.modelNotEnabled', { model }))
    const info = target.models.find((m) => m.id === model)
    const tokens = request.messages.reduce((n, m) => n + estimateTokens(m.content), 0)
    if (tokens > contextLimit(info, target.fallbackContext))
      throw aiError('too-large', t('pluginAi.tooLarge'))

    const controller = new AbortController()
    requests.set(key, { id, controller })
    let text = ''
    let usage: Usage | null = null
    try {
      for await (const part of deps.stream(
        target.conn,
        model,
        request.messages,
        controller.signal
      )) {
        if ('text' in part) {
          text += part.text
          if (stream && !controller.signal.aborted) deps.onChunk({ requestId, text: part.text })
        } else if ('usage' in part) usage = part.usage
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        record(id, text, usage, tokens, info)
        throw err
      }
    } finally {
      requests.delete(key)
    }
    const cost = record(id, text, usage, tokens, info)
    if (controller.signal.aborted) throw abortError()
    return {
      text,
      model,
      tokensIn: usage?.prompt_tokens ?? null,
      tokensOut: usage?.completion_tokens ?? null,
      cost: cost.cost,
      costEstimated: cost.estimated
    }
  }

  // A reply that started costs money even if it was stopped or failed: counted like the
  // chat panel does (the provider's figure, else estimated from sizes). One stopped or
  // failed before its first word isn't counted, as in the chat panel.
  function record(
    id: string,
    text: string,
    usage: Usage | null,
    tokens: number,
    info: ModelInfo | undefined
  ): { cost: number | null; estimated: boolean } {
    if (!text && !usage) return { cost: null, estimated: false }
    const cost = replyCost(
      usage ?? { prompt_tokens: tokens, completion_tokens: estimateTokens(text) },
      info
    )
    deps.addCost(id, cost)
    return cost
  }

  return {
    complete,
    cancel(id, requestId) {
      requests.get(keyOf(id, requestId))?.controller.abort()
    },
    stopPlugin(id) {
      for (const r of requests.values()) if (r.id === id) r.controller.abort()
    },
    stopAll() {
      for (const r of requests.values()) r.controller.abort()
    }
  }
}

// A refusal plugins can act on (err.code in the page); expected keeps it out of the error
// log (ipc/handle.ts).
export function aiError(code: AiErrorCode, message: string): Error {
  return Object.assign(new Error(aiErrorText(code, message)), { expected: true })
}

function abortError(): Error {
  const err = new Error('The request was cancelled')
  err.name = 'AbortError'
  return err
}

// A plugin's total after one more call.
export function addToUsage(
  total: PluginAiUsage | undefined,
  cost: { cost: number | null; estimated: boolean }
): PluginAiUsage {
  const base = total ?? { cost: 0, estimated: false, missing: false, requests: 0 }
  return {
    cost: base.cost + (cost.cost ?? 0),
    estimated: base.estimated || (cost.cost !== null && cost.estimated),
    missing: base.missing || cost.cost === null,
    requests: base.requests + 1
  }
}
