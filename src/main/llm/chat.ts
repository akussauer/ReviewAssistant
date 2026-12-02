import {
  buildUserContent,
  contextLimit,
  estimateTokens,
  formatRows,
  mergeTurns,
  planRequest,
  replyCost,
  rowsChipLabel,
  skillTokens,
  systemPrompt,
  type RowsContext,
  type Usage
} from '../../shared/assistant'
import {
  SKILL_CONTEXT_PREFIX,
  TOOL_CONTEXT_PREFIX,
  type AssistantChunk,
  type AssistantSettings,
  type ModelInfo,
  type Provider,
  type SendInput,
  type SendResult
} from '../../shared/ipc'
import { listColumns } from '../db/columns'
import { addMessage, listMessages } from '../db/messages'
import { listRows } from '../db/rows'
import { getTab } from '../db/tabs'
import type { DB } from '../db/types'
import type { AttachmentStore } from './attachments'
import type { ChatMessageIn, ChatTool, streamChat, ToolCall } from './providers'
import { t } from '../i18n'

// Sending a chat message (spec §10): builds the prompt from the tab's rows, the attached
// files and the conversation so far, streams the reply, and saves both messages.
// Read-only by design: the model's text is only ever saved as a message (CLAUDE.md).

export type ChatDeps = {
  db(): DB
  generation(): number | undefined // of the open file
  settings(): AssistantSettings
  key(provider: Provider): string | null
  models(): ModelInfo[]
  attachments: AttachmentStore
  stream: typeof streamChat
  onChunk(chunk: AssistantChunk): void
  // Plugins' tools offered to the model with this provider ([] = none), and running one.
  // Tools are read-only (spec §15): their results only go to the model.
  tools(provider: Provider): (ChatTool & { title: string })[]
  runTool(name: string, input: unknown, signal: AbortSignal): Promise<string>
}

const reasonOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

// One answer may take several requests when the model uses tools, each with several
// calls; past these limits the extra calls are answered with an error, not run (a model
// steered by a document's text can't run up costs through tools).
export const MAX_TOOL_ROUNDS = 8
export const MAX_CALLS_PER_ROUND = 10
export const MAX_CALLS_PER_ANSWER = 20

// A provider that can't take tools refuses a request that has them: 400 or 422, or
// OpenRouter's 404 "No endpoints found that support tool use".
const refusesTools = (err: unknown): boolean => {
  const status = (err as { status?: unknown })?.status
  return status === 400 || status === 422 || (status === 404 && /tool/i.test(reasonOf(err)))
}

// What a message costs in tokens, roughly, tool calls included.
const messageTokens = (m: ChatMessageIn): number =>
  estimateTokens(m.content) + ('toolCalls' in m ? estimateTokens(JSON.stringify(m.toolCalls)) : 0)

// The cost of an answer over all its requests. A request without reported usage (stopped,
// or the provider doesn't say) is estimated from sizes, as before tools existed.
class CostTotal {
  private cost = 0
  private known = true
  private estimated = false
  private tokensIn = 0
  private tokensOut = 0
  private reported = true
  private requests = 0
  constructor(private readonly model: ModelInfo | undefined) {}

  // `extra`: tokens sent besides the messages (the tools' descriptions); `calls`: the tool
  // calls the reply made, which are output too.
  add(
    usage: Usage | null,
    sent: ChatMessageIn[],
    replyText: string,
    extra = 0,
    calls: ToolCall[] = []
  ): void {
    if (!usage && !replyText && !calls.length) return // failed before anything came back
    this.requests++
    const u = usage ?? {
      prompt_tokens: sent.reduce((n, m) => n + messageTokens(m), extra),
      completion_tokens:
        estimateTokens(replyText) + (calls.length ? estimateTokens(JSON.stringify(calls)) : 0)
    }
    const c = replyCost(u, this.model)
    if (c.cost === null) this.known = false
    else this.cost += c.cost
    this.estimated ||= c.estimated
    this.tokensIn += u.prompt_tokens ?? 0
    this.tokensOut += u.completion_tokens ?? 0
    this.reported &&= usage?.prompt_tokens !== undefined
  }

  result(): {
    cost: number | null
    estimated: boolean
    tokensIn: number | null
    tokensOut: number | null
  } {
    const reported = this.reported && this.requests > 0
    return {
      cost: this.requests && this.known ? this.cost : null,
      estimated: this.estimated,
      tokensIn: reported ? this.tokensIn : null,
      tokensOut: reported ? this.tokensOut : null
    }
  }
}

export function createChat(deps: ChatDeps): {
  send(input: SendInput): Promise<SendResult>
  stop(tabId: number): void
  stopAll(): void
  // New chat: stops a reply in progress, which then isn't saved (call before deleting).
  cleared(tabId: number): void
} {
  const running = new Map<number, AbortController>()
  // Goes up when a tab's chat is cleared, so a reply still finishing isn't saved into it.
  const clears = new Map<number, number>()

  async function send(input: SendInput): Promise<SendResult> {
    if (input.generation !== deps.generation()) throw new Error(t('assistantMain.otherFile'))
    if (running.has(input.tabId)) throw new Error(t('assistantMain.stillReplying'))
    const db = deps.db()
    const tab = getTab(db, input.tabId)
    const files = input.fileIds.map((id) => {
      const file = deps.attachments.get(id)
      if (!file) throw new Error(t('assistantMain.fileGone'))
      return file
    })

    // The rows shown in the tab, in the order shown.
    let rows: RowsContext | null = null
    if (input.rowIds) {
      const byId = new Map(listRows(db).map((r) => [r.id, r]))
      const shown = input.rowIds.flatMap((id) => byId.get(id) ?? [])
      rows = { tab: tab.label, count: shown.length, text: formatRows(listColumns(db), shown) }
    }
    const content = buildUserContent(input.text, rows, files)
    const settings = deps.settings()
    const model = deps.models().find((m) => m.id === input.model)
    const history = mergeTurns(listMessages(db, tab.id))
    const limit = contextLimit(model, settings.fallbackContext)
    // Plugins' tools (spec §15): offered where the provider and model can take them; their
    // descriptions take room in the request too.
    let tools = model?.tools === false ? [] : deps.tools(settings.provider)
    const toolTokens = (): number =>
      tools.length
        ? estimateTokens(JSON.stringify(tools.map(({ title, ...x }) => (void title, x))))
        : 0
    const plan = planRequest(
      history,
      estimateTokens(content) + toolTokens() + skillTokens(input.skill),
      limit
    )
    if (!plan.fits) {
      throw new Error(t('assistantMain.tooLarge'))
    }

    // Saved in English whatever the UI language: it's part of the file (the page knows it
    // as the chip by this wording, and shows the chip itself translated).
    const context = [
      ...(rows ? [rowsChipLabel(rows.count)] : []),
      ...files.map((f) => f.name),
      // The plugin skill it was sent with (spec §15), so the chat shows it.
      ...(input.skill ? [SKILL_CONTEXT_PREFIX + input.skill.name] : [])
    ]
    const user = addMessage(db, tab.id, { role: 'user', content: input.text, context })
    input.fileIds.forEach((id) => deps.attachments.remove(id)) // one-shot (spec §10)

    const conn = {
      provider: settings.provider,
      baseUrl: settings.baseUrl,
      key: deps.key(settings.provider)
    }
    let convo: ChatMessageIn[] = [
      { role: 'system' as const, content: systemPrompt(input.skill) },
      ...plan.kept,
      { role: 'user' as const, content }
    ]
    const controller = new AbortController()
    running.set(tab.id, controller)
    const clearsAtStart = clears.get(tab.id) ?? 0
    const chunk = (text: string, tool?: string): void =>
      deps.onChunk({ tabId: tab.id, generation: input.generation, text, ...(tool ? { tool } : {}) })
    // The model may ask for tools; they run, their results go back, and it answers again.
    const byName = new Map(tools.map((x) => [x.name, x]))
    let callsLeft = MAX_CALLS_PER_ANSWER
    const used = new Set<string>() // titles, saved with the reply
    let text = ''
    const costs = new CostTotal(model)
    let error: string | undefined
    try {
      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        let roundText = ''
        let usage: Usage | null = null
        let calls: ToolCall[] = []
        try {
          for await (const part of deps.stream(
            conn,
            input.model,
            convo,
            controller.signal,
            undefined,
            tools
          )) {
            if ('text' in part) {
              roundText += part.text
              chunk(part.text)
            } else if ('usage' in part) usage = part.usage
            else calls = part.toolCalls
          }
        } catch (err) {
          // A provider that doesn't take tools refuses the request: ask again without them.
          if (round === 0 && tools.length && !roundText && refusesTools(err)) {
            tools = []
            round--
            continue
          }
          throw err
        } finally {
          text += roundText
          costs.add(usage, convo, roundText, toolTokens(), calls)
        }
        if (!calls.length || controller.signal.aborted) break
        if (round === MAX_TOOL_ROUNDS - 1) {
          error = t('assistantMain.tooManyTools', { count: MAX_TOOL_ROUNDS })
          break
        }
        convo = [...convo, { role: 'assistant', content: roundText, toolCalls: calls }]
        for (const [i, call] of calls.entries()) {
          // Every call gets an answer (providers require one), but not every call runs.
          let result: string
          let isError = true
          if (controller.signal.aborted) result = 'Error: Stopped by the user'
          else if (i >= MAX_CALLS_PER_ROUND || callsLeft <= 0)
            result = 'Error: Too many tool calls; answer with what you have'
          else if (call.invalid) result = `Error: ${call.invalid}`
          else {
            callsLeft--
            const title = byName.get(call.name)?.title ?? call.name
            used.add(title)
            chunk('', title)
            try {
              result = await deps.runTool(call.name, call.input, controller.signal)
              isError = false
            } catch (err) {
              result = `Error: ${reasonOf(err)}` // the model is told, and can carry on
            }
          }
          // A result too large for what's left of the model's context is cut to fit.
          const room = limit - convo.reduce((n, m) => n + messageTokens(m), toolTokens()) - 200
          if (estimateTokens(result) > room)
            result = `${result.slice(0, Math.max(0, room) * 4)}\n[…cut short to fit the model’s context]`
          convo.push({ role: 'tool', toolCallId: call.id, content: result, isError })
        }
        if (controller.signal.aborted) break
        if (roundText) {
          text += '\n\n'
          chunk('\n\n')
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) error = reasonOf(err)
    } finally {
      running.delete(tab.id)
    }
    text = text.trimEnd()

    const base = { user, droppedMessages: plan.dropped }
    // The file was closed or switched while replying: don't write into another file.
    if (deps.generation() !== input.generation)
      return { ...base, reply: null, error: t('assistantMain.stopped') }
    // New chat was started meanwhile: this conversation is gone.
    if ((clears.get(tab.id) ?? 0) !== clearsAtStart) return { ...base, reply: null }
    if (!text)
      return {
        ...base,
        reply: null,
        error: error ?? (controller.signal.aborted ? undefined : t('assistantMain.emptyReply'))
      }

    const total = costs.result()
    const reply = addMessage(db, tab.id, {
      role: 'assistant',
      content: controller.signal.aborted ? `${text}\n\n*(stopped)*` : text,
      context: [...used].map((title) => TOOL_CONTEXT_PREFIX + title),
      model: input.model,
      tokensIn: total.tokensIn,
      tokensOut: total.tokensOut,
      cost: total.cost,
      costEstimated: total.estimated
    })
    return { ...base, reply, error }
  }

  return {
    send,
    stop: (tabId) => running.get(tabId)?.abort(),
    stopAll: () => running.forEach((c) => c.abort()),
    cleared(tabId) {
      clears.set(tabId, (clears.get(tabId) ?? 0) + 1)
      running.get(tabId)?.abort()
    }
  }
}
