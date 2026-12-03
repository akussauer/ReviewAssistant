import { randomBytes } from 'crypto'
import { connect, type Socket } from 'net'
import { afterEach, describe, expect, it } from 'vitest'
import type { PipeEvent, ToolResponse } from '../../shared/mcp'
import { pipePath, startPipeServer, type PipeHandler, type PipeServer } from './pipe'

type Line = ToolResponse | PipeEvent

// A client like the MCP script: sends lines, collects the replies.
function client(path: string): Promise<{
  socket: Socket
  send(line: string): void
  next(): Promise<Line>
  closed: Promise<void>
}> {
  return new Promise((resolve, reject) => {
    const socket = connect(path)
    socket.setEncoding('utf8')
    let buffer = ''
    const waiting: ((r: Line) => void)[] = []
    const ready: Line[] = []
    socket.on('data', (chunk: string) => {
      buffer += chunk
      let nl: number
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const res = JSON.parse(buffer.slice(0, nl)) as Line
        buffer = buffer.slice(nl + 1)
        const w = waiting.shift()
        if (w) w(res)
        else ready.push(res)
      }
    })
    const closed = new Promise<void>((done) => socket.on('close', () => done()))
    socket.on('error', reject)
    socket.on('connect', () =>
      resolve({
        socket,
        closed,
        send: (line) => socket.write(`${line}\n`),
        next: () =>
          ready.length ? Promise.resolve(ready.shift()!) : new Promise((r) => waiting.push(r))
      })
    )
  })
}

describe('pipe server', () => {
  let server: PipeServer | null = null
  afterEach(async () => {
    await server?.close()
    server = null
  })

  // A plugin tool that waits until it's released or aborted, for the async cases.
  let release: ((text: string) => void) | null = null
  let aborted = false
  let changed: (() => void) | null = null
  let generation = 0 // one per test: a call left over from the last test is aborted late
  const handler: PipeHandler = {
    call: (tool, args, signal) => {
      if (tool === 'get_row') throw new Error('There is no row with id 9.')
      if (tool === 'slow__tool')
        return new Promise((resolve, reject) => {
          const mine = generation
          release = resolve
          signal.addEventListener('abort', () => {
            if (mine === generation) aborted = true
            reject(new Error('Stopped'))
          })
        })
      if (tool === 'gone__tool') return Promise.reject(new Error('Its plugin is off'))
      return `${tool} ${JSON.stringify(args)}`
    },
    listTools: () => [
      { name: 'wc__count', title: 'Count', description: 'Counts', inputSchema: { type: 'object' } }
    ],
    onToolsChanged: (cb) => {
      changed = cb
      return () => (changed = null)
    }
  }

  const start = async (): Promise<{ path: string; token: string }> => {
    release = null
    aborted = false
    generation++
    const token = randomBytes(16).toString('hex')
    const path = pipePath(token)
    server = await startPipeServer({ path, token, handle: handler })
    return { path, token }
  }

  it('derives a fixed, per-token address', () => {
    expect(pipePath('abc', 'win32')).toBe(pipePath('abc', 'win32'))
    expect(pipePath('abc', 'win32')).toMatch(/^\\\\\.\\pipe\\review-assistant-[0-9a-f]{16}$/)
    expect(pipePath('abd', 'win32')).not.toBe(pipePath('abc', 'win32'))
  })

  it('answers requests that carry the token, including errors', async () => {
    const { path, token } = await start()
    const c = await client(path)
    c.send(JSON.stringify({ id: 1, token, tool: 'get_rows', args: { limit: 2 } }))
    expect(await c.next()).toEqual({ id: 1, ok: true, text: 'get_rows {"limit":2}' })
    c.send(JSON.stringify({ id: 2, token, tool: 'get_row', args: { row_id: 9 } }))
    expect(await c.next()).toEqual({ id: 2, ok: false, error: 'There is no row with id 9.' })
    c.send(JSON.stringify({ id: 3, token, tool: 'gone__tool', args: {} }))
    expect(await c.next()).toEqual({ id: 3, ok: false, error: 'Its plugin is off' })
    c.send(JSON.stringify({ id: 3, token, tool: 'delete_rows', args: {} }))
    expect(await c.next()).toEqual({ id: 3, ok: false, error: 'Invalid request' })
    await c.closed // an invalid request also ends the connection
  })

  it('refuses a wrong token and hangs up', async () => {
    const { path } = await start()
    const c = await client(path)
    c.send(JSON.stringify({ id: 1, token: 'wrong', tool: 'list_tabs', args: {} }))
    const res = await c.next()
    expect(res).toMatchObject({ id: 1, ok: false })
    await c.closed
  })

  it('hangs up on garbage and on over-long lines', async () => {
    const { path } = await start()
    const a = await client(path)
    a.send('not json')
    await a.closed
    const b = await client(path)
    b.socket.write('x'.repeat(70_000))
    await b.closed
    const c = await client(path) // a whole line that is too long, arriving at once
    c.send(
      JSON.stringify({ id: 1, token: 'x', tool: 'list_tabs', args: { pad: 'y'.repeat(65_000) } })
    )
    await c.closed
  })

  it('cuts connected clients off when closed, and stops listening', async () => {
    const { path, token } = await start()
    const c = await client(path)
    c.send(JSON.stringify({ id: 1, token, tool: 'list_tabs' }))
    await c.next()
    await server!.close()
    server = null
    await c.closed
    await expect(client(path)).rejects.toThrow()
  })

  it('lists the plugin tools and tells trusted connections when they change', async () => {
    const { path, token } = await start()
    const trusted = await client(path)
    const stranger = await client(path) // connected, but has sent no token yet
    trusted.send(JSON.stringify({ id: 1, token, list: 'tools' }))
    expect(await trusted.next()).toEqual({
      id: 1,
      ok: true,
      tools: [
        {
          name: 'wc__count',
          title: 'Count',
          description: 'Counts',
          inputSchema: { type: 'object' }
        }
      ]
    })
    changed!()
    expect(await trusted.next()).toEqual({ event: 'tools_changed' })
    stranger.send(JSON.stringify({ id: 1, token, tool: 'list_tabs' }))
    expect(await stranger.next()).toMatchObject({ id: 1, ok: true }) // no event before it
  })

  it('gives no listing or events without the token, and ignores a stranger’s cancel', async () => {
    const { path, token } = await start()
    const stranger = await client(path)
    changed!()
    stranger.send(JSON.stringify({ id: 1, token: 'wrong', list: 'tools' }))
    expect(await stranger.next()).toMatchObject({ id: 1, ok: false }) // not an event, no tools
    await stranger.closed
    const owner = await client(path)
    owner.send(JSON.stringify({ id: 1, token, tool: 'slow__tool', args: {} }))
    owner.send(JSON.stringify({ id: 2, token, tool: 'list_tabs' }))
    expect(await owner.next()).toMatchObject({ id: 2, ok: true })
    const other = await client(path)
    other.send(JSON.stringify({ id: 9, token: 'wrong', cancel: 1 }))
    await other.closed
    expect(aborted).toBe(false)
  })

  it('refuses a second call with an id still running', async () => {
    const { path, token } = await start()
    const c = await client(path)
    c.send(JSON.stringify({ id: 1, token, tool: 'slow__tool', args: {} }))
    c.send(JSON.stringify({ id: 1, token, tool: 'list_tabs' }))
    expect(await c.next()).toEqual({
      id: 1,
      ok: false,
      error: 'A call with this id is already running'
    })
  })

  it('answers calls as they finish, and stops one that is cancelled', async () => {
    const { path, token } = await start()
    const c = await client(path)
    c.send(JSON.stringify({ id: 1, token, tool: 'slow__tool', args: {} }))
    c.send(JSON.stringify({ id: 2, token, tool: 'list_tabs' }))
    expect(await c.next()).toMatchObject({ id: 2, ok: true }) // not held up by call 1
    release!('done')
    expect(await c.next()).toEqual({ id: 1, ok: true, text: 'done' })
    expect(aborted).toBe(false)
    c.send(JSON.stringify({ id: 3, token, tool: 'slow__tool', args: {} }))
    c.send(JSON.stringify({ id: 4, token, tool: 'list_tabs' }))
    expect(await c.next()).toMatchObject({ id: 4, ok: true }) // so call 3 has started
    c.send(JSON.stringify({ id: 5, token, cancel: 3 }))
    expect(await c.next()).toEqual({ id: 3, ok: false, error: 'Stopped' })
    expect(aborted).toBe(true)
  })

  it('stops a running call when its connection drops', async () => {
    const { path, token } = await start()
    const c = await client(path)
    c.send(JSON.stringify({ id: 1, token, tool: 'slow__tool', args: {} }))
    await new Promise((r) => setTimeout(r, 50)) // the call has started
    c.socket.destroy()
    await c.closed
    await new Promise((r) => setTimeout(r, 50))
    expect(aborted).toBe(true)
  })
})
