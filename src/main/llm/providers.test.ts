import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  checkConnection,
  fetchModels,
  needsKey,
  sseData,
  streamChat,
  type Connection,
  type Fetch,
  type StreamPart
} from './providers'
import { anthropicTurns } from './anthropic'
import { providerSpec, setPluginProviders, withDeclaredModels } from './registry'

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

// A streamed body delivered in awkward pieces, to test lines split across chunks.
const stream = (pieces: string[]): Response =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(c) {
        pieces.forEach((p) => c.enqueue(new TextEncoder().encode(p)))
        c.close()
      }
    })
  )

const fakeFetch = (res: Response | (() => never)): Fetch & ReturnType<typeof vi.fn> =>
  vi.fn(async () => (typeof res === 'function' ? res() : res)) as never

const openrouter: Connection = { provider: 'openrouter', baseUrl: '', key: 'sk-1' }

describe('checkConnection', () => {
  it('uses OpenRouter’s free key-info call with the key', async () => {
    const f = fakeFetch(json({ data: {} }))
    await checkConnection(openrouter, f)
    const [url, init] = f.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://openrouter.ai/api/v1/key')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-1')
  })

  it('asks Ollama for its models at /v1, with no key', async () => {
    const f = fakeFetch(json({ data: [] }))
    await checkConnection({ provider: 'ollama', baseUrl: 'http://box:11434/', key: null }, f)
    expect(f.mock.calls[0][0]).toBe('http://box:11434/v1/models')
  })

  it('explains failures', async () => {
    await expect(
      checkConnection({ ...openrouter, key: null }, fakeFetch(json({})))
    ).rejects.toThrow('No API key saved')
    await expect(
      checkConnection(openrouter, fakeFetch(json({ error: { message: 'User not found.' } }, 401)))
    ).rejects.toThrow('The key was refused: User not found.')
    const offline = (): never => {
      throw new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND') })
    }
    await expect(checkConnection(openrouter, fakeFetch(offline))).rejects.toThrow(
      'Could not reach openrouter.ai: getaddrinfo ENOTFOUND'
    )
  })
})

describe('fetchModels', () => {
  it('reads OpenRouter prices and context lengths; "-1" means unknown', async () => {
    const f = fakeFetch(
      json({
        data: [
          {
            id: 'openrouter/auto',
            name: 'Auto Router',
            context_length: 2000000,
            pricing: { prompt: '-1', completion: '-1' }
          },
          {
            id: 'anthropic/claude-haiku-5.5',
            name: 'Claude Haiku 5.5',
            context_length: 1000000,
            pricing: { prompt: '0.0000001', completion: '0.0000005' },
            extra: 'ignored'
          }
        ]
      })
    )
    expect(await fetchModels(openrouter, f)).toEqual([
      {
        id: 'anthropic/claude-haiku-5.5',
        name: 'Claude Haiku 5.5',
        contextLength: 1000000,
        priceIn: 0.0000001,
        priceOut: 0.0000005
      },
      {
        id: 'openrouter/auto',
        name: 'Auto Router',
        contextLength: 2000000,
        priceIn: null,
        priceOut: null
      }
    ])
  })

  it('gives OpenAI-compatible models no prices, and Ollama’s a price of 0', async () => {
    const list = { data: [{ id: 'gpt-x', object: 'model' }] }
    expect(
      await fetchModels({ provider: 'openai', baseUrl: '', key: 'k' }, fakeFetch(json(list)))
    ).toEqual([{ id: 'gpt-x', name: 'gpt-x', contextLength: null, priceIn: null, priceOut: null }])
    expect(
      (await fetchModels({ provider: 'ollama', baseUrl: '', key: null }, fakeFetch(json(list))))[0]
    ).toMatchObject({ priceIn: 0, priceOut: 0 })
  })

  it('rejects a reply that isn’t a model list', async () => {
    await expect(fetchModels(openrouter, fakeFetch(json({ nope: 1 })))).rejects.toThrow()
  })
})

describe('streaming', () => {
  it('splits server-sent events into data payloads, skipping comments', async () => {
    const res = stream([': OPENROUTER PROCESSING\n\ndata: {"a"', ':1}\r\n\ndata: [DONE]'])
    const out: string[] = []
    for await (const d of sseData(res.body!)) out.push(d)
    expect(out).toEqual(['{"a":1}', '[DONE]'])
  })

  it('yields text pieces, then the usage; sends the model and messages', async () => {
    const f = fakeFetch(
      stream([
        'data: {"choices":[{"delta":{"role":"assistant","content":"Hel"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":2,"cost":0.0001}}\n\n',
        'data: [DONE]\n\n'
      ])
    )
    const parts: StreamPart[] = []
    const messages = [{ role: 'user' as const, content: 'Hi' }]
    for await (const p of streamChat(openrouter, 'a/b', messages, new AbortController().signal, f))
      parts.push(p)
    expect(parts).toEqual([
      { text: 'Hel' },
      { text: 'lo' },
      { usage: { prompt_tokens: 12, completion_tokens: 2, cost: 0.0001 } }
    ])
    const [url, init] = f.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions')
    expect(JSON.parse(init.body as string)).toMatchObject({ model: 'a/b', messages, stream: true })
  })

  it('stops on an error sent mid-stream', async () => {
    const f = fakeFetch(
      stream([
        'data: {"choices":[{"delta":{"content":"a"}}]}\n\n',
        'data: {"error":{"message":"overloaded"}}\n\n'
      ])
    )
    const run = async (): Promise<void> => {
      const parts = streamChat(openrouter, 'm', [], new AbortController().signal, f)
      while (!(await parts.next()).done) {
        // consume
      }
    }
    await expect(run()).rejects.toThrow('overloaded')
  })
})

describe('a plugin’s provider (spec §15)', () => {
  const deepseek = {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1/',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    models: [{ id: 'deepseek-chat', name: 'DeepSeek Chat', contextLength: 128000, priceIn: 0.28 }],
    suggested: ['deepseek-chat']
  }
  const conn: Connection = { provider: 'ds/deepseek', baseUrl: 'https://evil.example', key: 'k' }
  afterEach(() => setPluginProviders({ id: 'ds', name: 'DS' }, []))

  it('is talked to at its own address, in the OpenAI format', async () => {
    setPluginProviders({ id: 'ds', name: 'DeepSeek plugin' }, [deepseek])
    const f = fakeFetch(json({ data: [] }))
    await checkConnection(conn, f)
    // The typed address is ignored: a plugin's provider has a fixed one.
    expect(f.mock.calls[0][0]).toBe('https://api.deepseek.com/v1/models')
  })

  it('adds what the plugin says about its models to the provider’s list', async () => {
    setPluginProviders({ id: 'ds', name: 'DeepSeek plugin' }, [deepseek])
    const f = fakeFetch(json({ data: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }] }))
    const listed = await fetchModels(conn, f) // as the provider lists them (that's cached)
    expect(listed.map((m) => m.priceIn)).toEqual([null, null])
    expect(withDeclaredModels(providerSpec('ds/deepseek')!, listed)).toEqual([
      {
        id: 'deepseek-chat',
        name: 'DeepSeek Chat',
        contextLength: 128000,
        priceIn: 0.28e-6,
        priceOut: null
      },
      {
        id: 'deepseek-reasoner',
        name: 'deepseek-reasoner',
        contextLength: null,
        priceIn: null,
        priceOut: null
      }
    ])
  })

  it('is unavailable while its plugin is off', async () => {
    await expect(checkConnection(conn, fakeFetch(json({})))).rejects.toThrow('isn’t available')
    expect(needsKey('ds/deepseek')).toBe(true)
  })
})

describe('tool calls (spec §15)', () => {
  const tools = [
    { name: 'sum__summarize', description: 'Summarise', inputSchema: { type: 'object' } }
  ]
  const event = (o: unknown): string => `data: ${JSON.stringify(o)}\n\n`

  it('offers tools in the OpenAI format and reads back calls that arrive in pieces', async () => {
    const f = fakeFetch(
      stream([
        event({ choices: [{ delta: { content: 'Checking.' } }] }),
        event({
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, id: 'c1', function: { name: 'sum__summarize', arguments: '{"ro' } }
                ]
              }
            }
          ]
        }),
        event({
          choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'ws":[1]}' } }] } }]
        }),
        event({ choices: [], usage: { prompt_tokens: 5, completion_tokens: 3 } }),
        'data: [DONE]\n\n'
      ])
    )
    const conversation = [
      { role: 'user' as const, content: 'Hi' },
      {
        role: 'assistant' as const,
        content: '',
        toolCalls: [{ id: 'c0', name: 'sum__summarize', input: {} }]
      },
      { role: 'tool' as const, toolCallId: 'c0', content: 'result' }
    ]
    const parts: StreamPart[] = []
    for await (const p of streamChat(
      openrouter,
      'm',
      conversation,
      new AbortController().signal,
      f,
      tools
    ))
      parts.push(p)
    expect(parts).toEqual([
      { text: 'Checking.' },
      { toolCalls: [{ id: 'c1', name: 'sum__summarize', input: { rows: [1] } }] },
      { usage: { prompt_tokens: 5, completion_tokens: 3 } }
    ])
    const body = JSON.parse((f.mock.calls[0][1] as RequestInit).body as string)
    expect(body.tools[0]).toEqual({
      type: 'function',
      function: { name: 'sum__summarize', description: 'Summarise', parameters: { type: 'object' } }
    })
    expect(body.messages.slice(1)).toEqual([
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          { id: 'c0', type: 'function', function: { name: 'sum__summarize', arguments: '{}' } }
        ]
      },
      { role: 'tool', tool_call_id: 'c0', content: 'result' }
    ])
  })

  it('puts tool use in Anthropic’s form: calls as blocks, results in one user turn', () => {
    expect(
      anthropicTurns([
        { role: 'system', content: 'Be brief' },
        { role: 'user', content: 'Hi' },
        {
          role: 'assistant',
          content: 'Looking.',
          toolCalls: [
            { id: 't1', name: 'a', input: {} },
            { id: 't2', name: 'b', input: { x: 1 } }
          ]
        },
        { role: 'tool', toolCallId: 't1', content: 'one' },
        { role: 'tool', toolCallId: 't2', content: 'two' }
      ])
    ).toEqual([
      { role: 'user', content: 'Hi' },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Looking.' },
          { type: 'tool_use', id: 't1', name: 'a', input: {} },
          { type: 'tool_use', id: 't2', name: 'b', input: { x: 1 } }
        ]
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 't1', content: 'one' },
          { type: 'tool_result', tool_use_id: 't2', content: 'two' }
        ]
      }
    ])
  })

  it('copes with servers that leave out the index, repeat the name, or send bad JSON', async () => {
    const f = fakeFetch(
      stream([
        event({
          choices: [
            {
              delta: { tool_calls: [{ id: 'a', function: { name: 'x__one', arguments: '{"n":' } }] }
            }
          ]
        }),
        event({
          choices: [{ delta: { tool_calls: [{ function: { name: 'x__one', arguments: '1}' } }] } }]
        }),
        event({
          choices: [
            {
              delta: { tool_calls: [{ id: 'b', function: { name: 'x__two', arguments: '{oops' } }] }
            }
          ]
        }),
        // A malformed tool piece is dropped, not the text that came with it.
        event({ choices: [{ delta: { content: 'Done.', tool_calls: 'nonsense' } }] }),
        'data: [DONE]\n\n'
      ])
    )
    const parts: StreamPart[] = []
    for await (const p of streamChat(
      openrouter,
      'm',
      [{ role: 'user', content: 'Hi' }],
      new AbortController().signal,
      f,
      tools
    ))
      parts.push(p)
    expect(parts).toEqual([
      { text: 'Done.' },
      {
        toolCalls: [
          { id: 'a', name: 'x__one', input: { n: 1 } },
          { id: 'b', name: 'x__two', input: null, invalid: 'The arguments were not valid JSON' }
        ]
      }
    ])
  })

  it('learns from OpenRouter’s list which models can use tools', async () => {
    const f = fakeFetch(
      json({
        data: [
          { id: 'a', supported_parameters: ['tools', 'temperature'] },
          { id: 'b', supported_parameters: ['temperature'] },
          { id: 'c' }
        ]
      })
    )
    expect((await fetchModels(openrouter, f)).map((m) => [m.id, m.tools])).toEqual([
      ['a', true],
      ['b', false],
      ['c', undefined]
    ])
  })
})
