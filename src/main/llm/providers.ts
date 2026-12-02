import { randomUUID } from 'crypto'
import { z } from 'zod'
import type { Usage } from '../../shared/assistant'
import type { ModelInfo, Provider } from '../../shared/ipc'
import { checkAnthropic, fetchAnthropicModels, streamAnthropic } from './anthropic'
import { providerSpec, type ProviderSpec } from './registry'
import { t } from '../i18n'

// Talking to the model providers over HTTP (spec §10). No SDK: all but Anthropic (and
// every plugin's provider) speak the OpenAI chat-completions format, so plain fetch()
// plus a small stream reader is enough. Replies from the network are untrusted, so they
// are checked with Zod like IPC input.

export type Connection = { provider: Provider; baseUrl: string; key: string | null }

// The provider's description (registry.ts). A plugin's provider is gone while its plugin
// is off; the setting is kept for when it's back.
export function specOf(provider: Provider): ProviderSpec {
  const spec = providerSpec(provider)
  if (!spec) throw new Error(t('providers.unavailable', { id: provider }))
  return spec
}

export const needsKey = (provider: Provider): boolean => providerSpec(provider)?.needsKey ?? true

// The address the OpenAI-format endpoints live under.
function apiBase(conn: Connection): string {
  const spec = specOf(conn.provider)
  const typed = spec.addressEditable ? conn.baseUrl.trim() : ''
  const root = (typed || spec.defaultBaseUrl).replace(/\/+$/, '')
  // Ollama's own API is at the root; its OpenAI-compatible one under /v1.
  return spec.kind === 'ollama' && !root.endsWith('/v1') ? `${root}/v1` : root
}

function headers(conn: Connection): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' }
  if (conn.key) h.Authorization = `Bearer ${conn.key}`
  // OpenRouter shows these in its dashboard (optional).
  if (specOf(conn.provider).kind === 'openrouter') h['X-Title'] = 'Review Assistant'
  return h
}

export type Fetch = typeof fetch

// The reason a provider gives in an error reply ({"error":{"message":…}}), if any.
const ErrorBody = z.object({
  error: z.union([z.string(), z.object({ message: z.string() }).loose()])
})
async function failure(res: Response): Promise<Error> {
  let detail = ''
  try {
    const parsed = ErrorBody.safeParse(await res.json())
    if (parsed.success) {
      const e = parsed.data.error
      detail = typeof e === 'string' ? e : e.message
    }
  } catch {
    // Not JSON: the status says enough.
  }
  const what =
    res.status === 401 || res.status === 403
      ? t('providers.keyRefused')
      : res.status === 402
        ? t('providers.noCredit')
        : res.status === 429
          ? t('providers.tooMany')
          : t('providers.answered', { status: String(res.status) })
  // `status` lets the chat tell "this provider doesn't take tools" (400/422) from the rest.
  return Object.assign(new Error(detail ? `${what}: ${detail.slice(0, 300)}` : what), {
    status: res.status
  })
}

async function request(
  conn: Connection,
  path: string,
  fetchFn: Fetch,
  init: RequestInit = {}
): Promise<Response> {
  const url = `${apiBase(conn)}${path}`
  let res: Response
  try {
    res = await fetchFn(url, { ...init, headers: headers(conn) })
  } catch (err) {
    if (init.signal?.aborted) throw err
    const cause = err instanceof Error && err.cause instanceof Error ? `: ${err.cause.message}` : ''
    throw new Error(t('providers.unreachable', { host: new URL(url).host }) + cause)
  }
  if (!res.ok) throw await failure(res)
  return res
}

const TIMEOUT_MS = 15_000

// The key check (spec §10): a free call, never a chat request. OpenRouter has a key-info
// endpoint; the others list their models (Ollama: is the server running?).
export async function checkConnection(conn: Connection, fetchFn: Fetch = fetch): Promise<void> {
  const spec = specOf(conn.provider)
  if (spec.needsKey && !conn.key) throw new Error(t('providers.noKey'))
  if (spec.kind === 'anthropic') return checkAnthropic(conn, fetchFn)
  const path = spec.kind === 'openrouter' ? '/key' : '/models'
  await request(conn, path, fetchFn, { signal: AbortSignal.timeout(TIMEOUT_MS) })
}

// OpenRouter: prices are strings in USD per token ("-1" = varies, e.g. openrouter/auto).
const OpenRouterModels = z.object({
  data: z.array(
    z
      .object({
        id: z.string(),
        name: z.string().optional(),
        context_length: z.number().nullish(),
        pricing: z.object({ prompt: z.string(), completion: z.string() }).loose().nullish(),
        // e.g. ["tools", "temperature", …]: a model without "tools" refuses them (404).
        supported_parameters: z.array(z.string()).nullish().catch(null)
      })
      .loose()
  )
})
const OpenAiModels = z.object({ data: z.array(z.object({ id: z.string() }).loose()) })

const price = (s: string | undefined): number | null => {
  const n = Number(s)
  return s !== undefined && s !== '' && Number.isFinite(n) && n >= 0 ? n : null
}

export async function fetchModels(conn: Connection, fetchFn: Fetch = fetch): Promise<ModelInfo[]> {
  const spec = specOf(conn.provider)
  if (spec.kind === 'anthropic')
    return (await fetchAnthropicModels(conn, fetchFn)).sort((a, b) => a.id.localeCompare(b.id))
  const res = await request(conn, '/models', fetchFn, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  const body: unknown = await res.json()
  let models: ModelInfo[]
  if (spec.kind === 'openrouter') {
    models = OpenRouterModels.parse(body).data.map((m) => ({
      id: m.id,
      name: m.name ?? m.id,
      contextLength: m.context_length ?? null,
      priceIn: price(m.pricing?.prompt),
      priceOut: price(m.pricing?.completion),
      ...(m.supported_parameters ? { tools: m.supported_parameters.includes('tools') } : {})
    }))
  } else {
    // An OpenAI-compatible list has ids only. Ollama's models run locally: free.
    const free = spec.kind === 'ollama' ? 0 : null
    models = OpenAiModels.parse(body).data.map((m) => ({
      id: m.id,
      name: m.id,
      contextLength: null,
      priceIn: free,
      priceOut: free
    }))
  }
  // As the provider lists them; a plugin's details are added by the caller (assistant.ts).
  return models.sort((a, b) => a.id.localeCompare(b.id))
}

// A tool the model may call (spec §15), and a call it made.
export type ChatTool = { name: string; description: string; inputSchema: Record<string, unknown> }
// `invalid`: the call can't be run as given (e.g. its arguments weren't JSON, or were cut
// off), and the model is told so instead.
export type ToolCall = { id: string; name: string; input: unknown; invalid?: string }

// The conversation as sent. Besides plain turns: a reply that called tools, and each
// tool's result (only within one answer; saved chats keep the final text).
export type ChatMessageIn =
  | { role: 'system' | 'user' | 'assistant'; content: string }
  | { role: 'assistant'; content: string; toolCalls: ToolCall[] }
  | { role: 'tool'; toolCallId: string; content: string; isError?: boolean }
export type StreamPart = { text: string } | { usage: Usage } | { toolCalls: ToolCall[] }

// The OpenAI format of the conversation.
function openAiMessages(messages: ChatMessageIn[]): unknown[] {
  return messages.map((m) => {
    if (m.role === 'tool') return { role: 'tool', tool_call_id: m.toolCallId, content: m.content }
    if ('toolCalls' in m)
      return {
        role: 'assistant',
        content: m.content || null,
        tool_calls: m.toolCalls.map((c) => ({
          id: c.id,
          type: 'function',
          function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) }
        }))
      }
    return { role: m.role, content: m.content }
  })
}

// A streamed reply (server-sent events): "data: {json}" lines, ending with "data: [DONE]".
// Yields pieces of text as they arrive, then the tools the model asks for (if `tools` were
// offered and it wants any), then the token usage if the provider reports it.
export async function* streamChat(
  conn: Connection,
  model: string,
  messages: ChatMessageIn[],
  signal: AbortSignal,
  fetchFn: Fetch = fetch,
  tools: ChatTool[] = []
): AsyncGenerator<StreamPart> {
  if (specOf(conn.provider).kind === 'anthropic')
    return yield* streamAnthropic(conn, model, messages, signal, fetchFn, tools)
  const body: Record<string, unknown> = {
    model,
    messages: openAiMessages(messages),
    stream: true,
    stream_options: { include_usage: true },
    ...(tools.length
      ? {
          tools: tools.map((x) => ({
            type: 'function',
            function: { name: x.name, description: x.description, parameters: x.inputSchema }
          }))
        }
      : {})
  }
  const res = await request(conn, '/chat/completions', fetchFn, {
    method: 'POST',
    body: JSON.stringify(body),
    signal
  })
  if (!res.body) throw new Error(t('providers.emptyBody'))
  // Tool calls arrive in pieces: the id and name first, the arguments as text. Pieces
  // carry an index; some servers leave it out, and a new id then starts a new call.
  const calls: { id: string; name: string; args: string }[] = []
  const callFor = (piece: { index?: number; id?: string | null }): (typeof calls)[number] => {
    const at =
      piece.index ??
      (piece.id && piece.id !== calls.at(-1)?.id ? calls.length : Math.max(0, calls.length - 1))
    return (calls[at] ??= { id: '', name: '', args: '' })
  }
  let usage: Usage | undefined
  for await (const data of sseData(res.body)) {
    if (data === '[DONE]') break
    let json: unknown
    try {
      json = JSON.parse(data)
    } catch {
      continue // not JSON: skip it rather than fail the whole reply
    }
    const chunk = StreamChunk.safeParse(json)
    if (!chunk.success) continue
    if (chunk.data.error) {
      const e = chunk.data.error
      throw new Error(typeof e === 'string' ? e : (e.message ?? t('providers.reportedError')))
    }
    const delta = chunk.data.choices?.[0]?.delta
    if (delta?.content) yield { text: delta.content }
    for (const piece of delta?.tool_calls ?? []) {
      const call = callFor(piece)
      if (piece.id) call.id = piece.id
      // Set once: some servers repeat the whole name in every piece.
      if (piece.function?.name && !call.name) call.name = piece.function.name
      if (piece.function?.arguments) call.args += piece.function.arguments
    }
    if (chunk.data.usage) usage = chunk.data.usage
  }
  const asked = calls.filter((c) => c?.name)
  if (asked.length)
    yield {
      toolCalls: asked.map((c) => ({
        id: c.id || `call_${randomUUID().slice(0, 8)}`,
        name: c.name,
        ...parseArgs(c.args)
      }))
    }
  if (usage) yield { usage }
}

// A tool call's arguments: JSON text, which a model can get wrong. Not valid JSON: the
// tool isn't run, and the model is told (chat.ts).
function parseArgs(text: string): Pick<ToolCall, 'input' | 'invalid'> {
  if (!text.trim()) return { input: {} }
  try {
    return { input: JSON.parse(text) }
  } catch {
    return { input: null, invalid: 'The arguments were not valid JSON' }
  }
}

const StreamChunk = z
  .object({
    choices: z
      .array(
        z
          .object({
            delta: z
              .object({
                content: z.string().nullish(),
                // A malformed tool piece is dropped, not the chunk's text with it.
                tool_calls: z
                  .array(
                    z
                      .object({
                        index: z.number().int().min(0).max(1000).optional(),
                        id: z.string().nullish(),
                        function: z
                          .object({ name: z.string().nullish(), arguments: z.string().nullish() })
                          .loose()
                          .nullish()
                      })
                      .loose()
                  )
                  .nullish()
                  .catch(undefined)
              })
              .loose()
              .nullish()
          })
          .loose()
      )
      .nullish(),
    usage: z
      .object({
        prompt_tokens: z.number().optional(),
        completion_tokens: z.number().optional(),
        cost: z.number().optional()
      })
      .loose()
      .nullish()
      .transform((u) => u ?? undefined),
    error: z.union([z.string(), z.object({ message: z.string().optional() }).loose()]).optional()
  })
  .loose()

// The `data:` payloads of a server-sent-events stream. Comment lines (": keep-alive",
// which OpenRouter sends while it waits) and other fields are skipped.
export async function* sseData(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder()
  let buffer = ''
  for await (const bytes of stream as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(bytes, { stream: true })
    let nl: number
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl).replace(/\r$/, '')
      buffer = buffer.slice(nl + 1)
      if (line.startsWith('data:')) yield line.slice(5).trimStart()
    }
  }
  const last = (buffer + decoder.decode()).trim()
  if (last.startsWith('data:')) yield last.slice(5).trimStart()
}
