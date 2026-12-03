import { describe, expect, it, vi } from 'vitest'
import { SYSTEM_PROMPT, systemPrompt } from '../../shared/assistant'
import { DEFAULT_SETTINGS, MAIN_TAB_ID, type ModelInfo } from '../../shared/ipc'
import { clearMessages, listMessages } from '../db/messages'
import { listRows, updateCell } from '../db/rows'
import { createTab } from '../db/tabs'
import { columnId, freshReview } from '../db/test-utils'
import { createAttachmentStore } from './attachments'
import { createChat, MAX_CALLS_PER_ROUND, type ChatDeps } from './chat'
import type { ChatMessageIn, StreamPart } from './providers'

const MODEL: ModelInfo = {
  id: 'm',
  name: 'M',
  contextLength: 100_000,
  priceIn: 0.000001,
  priceOut: 0.000002
}

type Setup = {
  db: ReturnType<typeof freshReview>
  sent: ChatMessageIn[][]
  chunks: string[]
  attachments: ReturnType<typeof createAttachmentStore>
  chat: ReturnType<typeof createChat>
  switchFile(): void
}

// A chat with a fake provider that replies with `parts` and records what it was sent.
function setup(
  parts: StreamPart[] | ((signal: AbortSignal) => AsyncGenerator<StreamPart>),
  extra: Partial<ChatDeps> = {}
): Setup {
  const db = freshReview()
  const sent: ChatMessageIn[][] = []
  const chunks: string[] = []
  const attachments = createAttachmentStore()
  let generation = 1
  const deps: ChatDeps = {
    db: () => db,
    generation: () => generation,
    settings: () => DEFAULT_SETTINGS.assistant,
    key: () => 'sk',
    models: () => [MODEL],
    attachments,
    stream: (_conn, _model, messages, signal) => {
      sent.push(messages)
      return typeof parts === 'function'
        ? parts(signal)
        : (async function* () {
            yield* parts
          })()
    },
    onChunk: (c) => chunks.push(c.tool ? `[${c.tool}]` : c.text),
    tools: () => [],
    runTool: async () => '',
    ...extra
  }
  return {
    db,
    sent,
    chunks,
    attachments,
    chat: createChat(deps),
    switchFile: () => void generation++
  }
}

describe('chat', () => {
  it('sends the shown rows and files, saves both messages, and the reported cost', async () => {
    const { db, sent, chunks, attachments, chat } = setup([
      { text: 'Two ' },
      { text: 'studies.' },
      { usage: { prompt_tokens: 500, completion_tokens: 20, cost: 0.001 } }
    ])
    const [row] = listRows(db)
    updateCell(db, row.id, columnId(db, 'Title'), 'Pacing trial')
    const file = attachments.add({ name: 'notes.md', text: 'Some notes' })

    const result = await chat.send({
      tabId: MAIN_TAB_ID,
      text: 'Summarise',
      rowIds: [row.id],
      fileIds: [file.id],
      model: 'm',
      generation: 1
    })

    expect(chunks.join('')).toBe('Two studies.')
    const [system, user] = sent[0]
    expect(system).toEqual({ role: 'system', content: SYSTEM_PROMPT })
    expect(user.content).toContain('Title: Pacing trial')
    expect(user.content).toContain('<file name="notes.md">\nSome notes\n</file>')
    expect(result.user).toMatchObject({
      role: 'user',
      content: 'Summarise', // saved without the attached text
      context: ['This tab (1 row)', 'notes.md']
    })
    expect(result.reply).toMatchObject({
      role: 'assistant',
      content: 'Two studies.',
      model: 'm',
      tokensIn: 500,
      tokensOut: 20,
      cost: 0.001,
      costEstimated: false
    })
    expect(listMessages(db, MAIN_TAB_ID)).toHaveLength(2)
    expect(attachments.get(file.id)).toBeUndefined() // files are one-shot
  })

  it('sends earlier messages as plain text, and estimates the cost when none is reported', async () => {
    const { db, sent, chat } = setup([{ text: 'Sure.' }])
    const tab = createTab(db, { label: 'Pacing', type: 'review' })
    const base = { tabId: tab.id, rowIds: null, fileIds: [], model: 'm', generation: 1 }
    await chat.send({ ...base, text: 'First' })
    const second = await chat.send({ ...base, text: 'Second' })
    expect(sent[1].map((m) => [m.role, m.content])).toEqual([
      ['system', SYSTEM_PROMPT],
      ['user', 'First'],
      ['assistant', 'Sure.'],
      ['user', 'Second'] // no tab chip: just the question
    ])
    expect(second.reply).toMatchObject({ tokensIn: null, costEstimated: true })
    expect(second.reply!.cost).toBeGreaterThan(0)
  })

  it('refuses a message too large for the model, saving nothing', async () => {
    const { db, attachments, chat } = setup([{ text: 'x' }])
    const big = attachments.add({ name: 'big.txt', text: 'x'.repeat(400_000) })
    await expect(
      chat.send({
        tabId: MAIN_TAB_ID,
        text: 'Hi',
        rowIds: null,
        fileIds: [big.id],
        model: 'm',
        generation: 1
      })
    ).rejects.toThrow(/too large/)
    expect(listMessages(db, MAIN_TAB_ID)).toEqual([])
    expect(attachments.get(big.id)).toBeDefined() // still attached, to remove
  })

  it('keeps a stopped reply, marked as stopped', async () => {
    const { db, chat } = setup(async function* (signal) {
      yield { text: 'Partial' }
      if (!signal.aborted) await new Promise((resolve) => signal.addEventListener('abort', resolve))
      throw new Error('aborted')
    })
    const sending = chat.send({
      tabId: MAIN_TAB_ID,
      text: 'Go',
      rowIds: null,
      fileIds: [],
      model: 'm',
      generation: 1
    })
    await vi.waitFor(() => expect(listMessages(db, MAIN_TAB_ID)).toHaveLength(1))
    chat.stop(MAIN_TAB_ID)
    const result = await sending
    expect(result.error).toBeUndefined()
    expect(result.reply?.content).toBe('Partial\n\n*(stopped)*')
  })

  it('reports a provider error; the question stays saved', async () => {
    const { db, chat } = setup(async function* () {
      yield* [] // fails before any text arrives
      throw new Error('The key was refused')
    })
    const result = await chat.send({
      tabId: MAIN_TAB_ID,
      text: 'Go',
      rowIds: null,
      fileIds: [],
      model: 'm',
      generation: 1
    })
    expect(result).toMatchObject({ reply: null, error: 'The key was refused' })
    expect(listMessages(db, MAIN_TAB_ID).map((m) => m.role)).toEqual(['user'])
  })

  it('refuses a second message while replying, and saves nothing after New chat', async () => {
    const { db, chat } = setup(async function* (signal) {
      yield { text: 'Partial' }
      if (!signal.aborted) await new Promise((resolve) => signal.addEventListener('abort', resolve))
    })
    const input = { tabId: MAIN_TAB_ID, rowIds: null, fileIds: [], model: 'm', generation: 1 }
    const sending = chat.send({ ...input, text: 'First' })
    await expect(chat.send({ ...input, text: 'Second' })).rejects.toThrow(/still replying/)
    // New chat: main marks the tab cleared, then deletes its messages.
    chat.cleared(MAIN_TAB_ID)
    clearMessages(db, MAIN_TAB_ID)
    expect((await sending).reply).toBeNull()
    expect(listMessages(db, MAIN_TAB_ID)).toEqual([])
  })

  it('joins a question whose reply failed with the next one', async () => {
    let fail = true
    const { db, sent, chat } = setup(async function* () {
      if (fail) {
        fail = false
        throw new Error('offline')
      }
      yield { text: 'ok' }
    })
    const input = { tabId: MAIN_TAB_ID, rowIds: null, fileIds: [], model: 'm', generation: 1 }
    await chat.send({ ...input, text: 'One' })
    await chat.send({ ...input, text: 'Two' })
    await chat.send({ ...input, text: 'Three' })
    expect(listMessages(db, MAIN_TAB_ID).map((m) => m.role)).toEqual([
      'user',
      'user',
      'assistant',
      'user',
      'assistant'
    ])
    expect(sent[2].slice(1).map((m) => [m.role, m.content])).toEqual([
      ['user', 'One\n\nTwo'],
      ['assistant', 'ok'],
      ['user', 'Three']
    ])
  })

  it('writes nothing more once another file is opened mid-reply', async () => {
    let switchFile = (): void => {}
    const s = setup(async function* () {
      yield { text: 'a' }
      switchFile()
      yield { text: 'b' }
    })
    switchFile = s.switchFile
    const result = await s.chat.send({
      tabId: MAIN_TAB_ID,
      text: 'Go',
      rowIds: null,
      fileIds: [],
      model: 'm',
      generation: 1
    })
    expect(result.reply).toBeNull()
    expect(listMessages(s.db, MAIN_TAB_ID)).toHaveLength(1)
    await expect(
      s.chat.send({
        tabId: MAIN_TAB_ID,
        text: 'x',
        rowIds: null,
        fileIds: [],
        model: 'm',
        generation: 1
      })
    ).rejects.toThrow(/different file/)
  })
})

describe('chat with plugin tools (spec §15)', () => {
  const tool = {
    name: 'sum__summarize',
    title: 'Abstract summary',
    description: 'Summarises abstracts',
    inputSchema: { type: 'object' }
  }
  const send = (chat: ReturnType<typeof createChat>): ReturnType<typeof chat.send> =>
    chat.send({
      tabId: MAIN_TAB_ID,
      text: 'Sum up',
      rowIds: null,
      fileIds: [],
      model: 'm',
      generation: 1
    })

  it('runs the tools the model asks for, then saves its answer with them noted', async () => {
    let round = 0
    const offered: unknown[] = []
    const runTool = vi.fn(async () => 'Row 1: a trial of pacing.')
    const s = setup([], {
      tools: () => [tool],
      runTool,
      stream: (_c, _m, messages, _signal, _f, tools) => {
        s.sent.push([...messages])
        offered.push(tools)
        return reply()
      }
    })
    // First a call for the tool, then the answer.
    const reply = (): AsyncGenerator<StreamPart> =>
      (async function* () {
        round++
        if (round === 1) {
          yield { text: 'Let me look.' }
          yield { toolCalls: [{ id: 'c1', name: 'sum__summarize', input: { rows: [1] } }] }
          yield { usage: { prompt_tokens: 100, completion_tokens: 10, cost: 0.001 } }
        } else {
          yield { text: 'It is a pacing trial.' }
          yield { usage: { prompt_tokens: 200, completion_tokens: 20, cost: 0.002 } }
        }
      })()
    const result = await send(s.chat)
    expect(runTool).toHaveBeenCalledWith('sum__summarize', { rows: [1] }, expect.any(AbortSignal))
    // The second request carries the model's call and the tool's result.
    expect(s.sent[1].slice(-2)).toEqual([
      {
        role: 'assistant',
        content: 'Let me look.',
        toolCalls: [{ id: 'c1', name: 'sum__summarize', input: { rows: [1] } }]
      },
      { role: 'tool', toolCallId: 'c1', content: 'Row 1: a trial of pacing.', isError: false }
    ])
    expect(offered).toEqual([[tool], [tool]])
    expect(s.chunks).toContain('[Abstract summary]')
    expect(result.reply).toMatchObject({
      content: 'Let me look.\n\nIt is a pacing trial.',
      context: ['/tool:Abstract summary'],
      tokensIn: 300,
      tokensOut: 30,
      cost: expect.closeTo(0.003, 9)
    })
  })

  it('tells the model when a tool fails, and asks again without tools if refused', async () => {
    let round = 0
    const offered: unknown[] = []
    const s = setup([], {
      tools: () => [tool],
      runTool: async () => {
        throw new Error('No abstract column')
      },
      stream: (_c, _m, messages, _signal, _f, tools) => {
        offered.push(tools)
        s.sent.push([...messages])
        round++
        return (async function* () {
          if (round === 1)
            throw Object.assign(new Error('400: tools not supported'), { status: 400 })
          yield { text: 'Plain answer.' }
        })()
      }
    })
    const result = await send(s.chat)
    expect(offered).toEqual([[tool], []])
    expect(result.reply?.content).toBe('Plain answer.')
    expect(result.reply?.context).toEqual([])
  })

  it('answers calls past the limits, or with bad input, without running them', async () => {
    let round = 0
    const runTool = vi.fn(async () => 'ok')
    const calls = Array.from({ length: 12 }, (_, i) => ({
      id: `c${i}`,
      name: 'sum__summarize',
      input: {},
      ...(i === 0 ? { invalid: 'The arguments were not valid JSON' } : {})
    }))
    const s = setup([], {
      tools: () => [tool],
      runTool,
      stream: (_c, _m, messages) => {
        s.sent.push([...messages])
        round++
        return (async function* () {
          if (round === 1) yield { toolCalls: calls }
          else yield { text: 'Done.' }
        })()
      }
    })
    await send(s.chat)
    const results = s.sent[1].filter((m) => m.role === 'tool')
    expect(results).toHaveLength(12) // every call answered
    expect(runTool).toHaveBeenCalledTimes(MAX_CALLS_PER_ROUND - 1) // not the bad one, nor past 10
    expect(results[0]).toMatchObject({
      content: 'Error: The arguments were not valid JSON',
      isError: true
    })
    expect(results[11]).toMatchObject({ content: expect.stringContaining('Too many tool calls') })
  })

  it('offers no tools to a model that can’t use them, and takes OpenRouter’s 404 as a refusal', async () => {
    const offered: unknown[] = []
    const noTools = setup([{ text: 'Hi.' }], {
      tools: () => [tool],
      models: () => [{ ...MODEL, tools: false }],
      stream: (_c, _m, _msgs, _s, _f, tools) => {
        offered.push(tools)
        return (async function* () {
          yield { text: 'Hi.' }
        })()
      }
    })
    await send(noTools.chat)
    expect(offered).toEqual([[]])

    let round = 0
    const retried = setup([], {
      tools: () => [tool],
      stream: (_c, _m, _msgs, _s, _f, tools) => {
        offered.push(tools)
        round++
        return (async function* () {
          if (round === 1)
            throw Object.assign(new Error('No endpoints found that support tool use'), {
              status: 404
            })
          yield { text: 'Plain.' }
        })()
      }
    })
    expect((await send(retried.chat)).reply?.content).toBe('Plain.')
    expect(offered.slice(1)).toEqual([[tool], []])
  })

  it('stops while a tool runs: the tool is told, and the reply is saved as stopped', async () => {
    let stopped = (): void => {}
    const s = setup([], {
      tools: () => [tool],
      runTool: (_name, _input, signal) =>
        new Promise((_res, reject) => {
          signal.addEventListener('abort', () => reject(new Error('Stopped')))
          stopped()
        }),
      stream: () =>
        (async function* () {
          yield { text: 'Looking.' }
          yield { toolCalls: [{ id: 'c1', name: 'sum__summarize', input: {} }] }
        })()
    })
    stopped = () => s.chat.stop(MAIN_TAB_ID)
    const result = await send(s.chat)
    expect(result.reply?.content).toBe('Looking.\n\n*(stopped)*')
  })
})

describe('chat with a plugin skill (spec §15)', () => {
  it('sends the skill as standing instructions, and notes it on the message', async () => {
    const s = setup([{ text: 'Weak randomisation.' }])
    const skill = {
      name: 'Methods critic',
      plugin: 'Abstract summary',
      prompt: 'Critique the methods.'
    }
    const result = await s.chat.send({
      tabId: MAIN_TAB_ID,
      text: 'What about study 1?',
      rowIds: null,
      fileIds: [],
      model: 'm',
      generation: 1,
      skill
    })
    expect(s.sent[0][0]).toEqual({ role: 'system', content: systemPrompt(skill) })
    expect(systemPrompt(skill)).toContain('<skill>\nCritique the methods.\n</skill>')
    expect(result.user.context).toEqual(['/skill:Methods critic'])
    // The next message without it: the plain system prompt again.
    await s.chat.send({
      tabId: MAIN_TAB_ID,
      text: 'And 2?',
      rowIds: null,
      fileIds: [],
      model: 'm',
      generation: 1
    })
    expect(s.sent[1][0]).toEqual({ role: 'system', content: SYSTEM_PROMPT })
  })

  it('counts the skill toward the request’s size', async () => {
    const s = setup([{ text: 'x' }], { models: () => [{ ...MODEL, contextLength: 5_000 }] })
    const big = { name: 'Huge', plugin: 'P', prompt: 'x'.repeat(19_000) } // ~4,750 tokens
    await expect(
      s.chat.send({
        tabId: MAIN_TAB_ID,
        text: 'Hi',
        rowIds: null,
        fileIds: [],
        model: 'm',
        generation: 1,
        skill: big
      })
    ).rejects.toThrow(/too large/i)
  })
})
