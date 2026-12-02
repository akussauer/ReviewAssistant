import { describe, expect, it, vi } from 'vitest'
import {
  parseAiError,
  type ModelInfo,
  type PluginAiChunk,
  type PluginAiRequest
} from '../../shared/ipc'
import { addToUsage, createPluginAi, MAX_RUNNING_PER_PLUGIN, type PluginAiDeps } from './pluginAi'
import type { StreamPart } from './providers'

// ra.ai.complete/stream in main (spec §15): which model, what it costs, and cancelling.

const model = (id: string, priceIn: number | null = 1e-6): ModelInfo => ({
  id,
  name: id,
  contextLength: 1_000_000,
  priceIn,
  priceOut: priceIn
})

// What the saved provider offers: two models, 'a' the default.
const base = (): ReturnType<PluginAiDeps['target']> => ({
  conn: { provider: 'openrouter', baseUrl: '', key: 'k' },
  models: [model('a'), model('b', null)],
  enabled: ['a', 'b'],
  defaultModel: 'a',
  fallbackContext: 32_000
})

// A provider replying in two pieces, then reporting usage; `gate` holds the reply back.
type Cost = { id: string; cost: number | null; estimated: boolean }
function setup(
  over: Partial<PluginAiDeps> = {},
  gate?: Promise<void>
): {
  ai: ReturnType<typeof createPluginAi>
  chunks: PluginAiChunk[]
  costs: Cost[]
  stream: ReturnType<typeof vi.fn>
} {
  const chunks: PluginAiChunk[] = []
  const costs: Cost[] = []
  const stream = vi.fn(async function* (
    _conn: unknown,
    _model: string,
    _messages: unknown,
    signal: AbortSignal
  ): AsyncGenerator<StreamPart> {
    yield { text: 'Hel' }
    await gate
    if (signal.aborted) throw new Error('aborted')
    yield { text: 'lo' }
    yield { usage: { prompt_tokens: 10, completion_tokens: 2 } }
  })
  const deps: PluginAiDeps = {
    target: base,
    running: (id) => id === 'wc',
    stream: stream as never,
    onChunk: (c) => chunks.push(c),
    addCost: (id, cost) => costs.push({ id, ...cost }),
    ...over
  }
  return { ai: createPluginAi(deps), chunks, costs, stream }
}

const ask: PluginAiRequest = { messages: [{ role: 'user', content: 'Hi' }] }

describe('ra.ai in main', () => {
  it('answers with the default model, and counts the cost for the plugin', async () => {
    const { ai, chunks, costs } = setup()
    const res = await ai.complete('wc', 'r1', ask, false)
    expect(res).toEqual({
      text: 'Hello',
      model: 'a',
      tokensIn: 10,
      tokensOut: 2,
      cost: expect.closeTo(12e-6, 12),
      costEstimated: true
    })
    expect(chunks).toEqual([]) // not streamed
    expect(costs).toEqual([{ id: 'wc', cost: expect.closeTo(12e-6, 12), estimated: true }])
  })

  it('streams the pieces to the page', async () => {
    const { ai, chunks } = setup()
    await ai.complete('wc', 'r1', ask, true)
    expect(chunks).toEqual([
      { requestId: 'r1', text: 'Hel' },
      { requestId: 'r1', text: 'lo' }
    ])
  })

  it('uses only models the user ticked, and plugins that run', async () => {
    const { ai, stream } = setup()
    await expect(ai.complete('wc', 'r1', { ...ask, model: 'z' }, false)).rejects.toThrow('“z”')
    await expect(ai.complete('other', 'r2', ask, false)).rejects.toThrow('not running')
    expect(stream).not.toHaveBeenCalled()
  })

  it('says why when no provider is ready, and refuses what doesn’t fit', async () => {
    const none = setup({
      target: () => {
        throw new Error('No AI provider is ready: no key')
      }
    })
    await expect(none.ai.complete('wc', 'r1', ask, false)).rejects.toThrow('no key')
    const { ai } = setup()
    const huge = { messages: [{ role: 'user' as const, content: 'x'.repeat(5_000_000) }] }
    await expect(ai.complete('wc', 'r1', huge, false)).rejects.toThrow('too large')
  })

  it('cancels: rejects with an AbortError, and still counts what was sent', async () => {
    let release = (): void => {}
    const { ai, costs } = setup({}, new Promise<void>((r) => (release = r)))
    const pending = ai.complete('wc', 'r1', ask, true)
    await vi.waitFor(() => expect(costs).toEqual([])) // started
    ai.cancel('other', 'r1') // not its request: ignored
    ai.cancel('wc', 'r1')
    release()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(costs).toHaveLength(1) // "Hel" was paid for
  })

  it('limits how many requests a plugin runs at once', async () => {
    let release = (): void => {}
    const { ai } = setup({}, new Promise<void>((r) => (release = r)))
    const running = Array.from({ length: MAX_RUNNING_PER_PLUGIN }, (_, i) =>
      ai.complete('wc', `r${i}`, ask, false)
    )
    await expect(ai.complete('wc', 'extra', ask, false)).rejects.toThrow('already has')
    ai.stopPlugin('wc')
    release()
    for (const r of running) await expect(r).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('ra.ai refusals and failures', () => {
  it('refuse with a code plugins can act on', async () => {
    const { ai } = setup({ target: () => ({ ...base(), defaultModel: null }) })
    const err = await ai.complete('wc', 'r1', ask, false).catch((e: Error) => e)
    expect(parseAiError((err as Error).message).code).toBe('no-model')
    expect((err as { expected?: boolean }).expected).toBe(true) // not logged as an error
    const other = await setup()
      .ai.complete('wc', 'r1', { ...ask, model: 'z' }, false)
      .catch((e: Error) => e)
    expect(parseAiError((other as Error).message)).toMatchObject({ code: 'model-not-allowed' })
  })

  it('counts a reply that failed partway, and passes the provider’s error on', async () => {
    const costs: unknown[] = []
    const { ai } = setup({
      addCost: (_id, c) => costs.push(c),
      stream: async function* () {
        yield { text: 'Half an ans' }
        throw new Error('The provider is overloaded')
      } as never
    })
    await expect(ai.complete('wc', 'r1', ask, false)).rejects.toThrow('overloaded')
    expect(costs).toHaveLength(1)
  })

  it('stops every request when the page reloads', async () => {
    let release = (): void => {}
    const { ai } = setup({}, new Promise<void>((r) => (release = r)))
    const a = ai.complete('wc', 'r1', ask, false)
    ai.stopAll()
    release()
    await expect(a).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('a plugin’s cost total', () => {
  it('adds up, remembering estimates and unknown prices', () => {
    let total = addToUsage(undefined, { cost: 0.01, estimated: false })
    total = addToUsage(total, { cost: 0.02, estimated: true })
    total = addToUsage(total, { cost: null, estimated: false })
    expect(total).toEqual({ cost: 0.03, estimated: true, missing: true, requests: 3 })
  })
})
