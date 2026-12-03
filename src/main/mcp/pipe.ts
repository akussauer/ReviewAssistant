import { createHash, timingSafeEqual } from 'crypto'
import { existsSync, rmSync } from 'fs'
import { createServer, type Server, type Socket } from 'net'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  MAX_REQUEST_CHARS,
  PipeRequestSchema,
  type PipeEvent,
  type PluginToolListing,
  type ToolResponse
} from '../../shared/mcp'

// The app's end of the Claude Desktop connection (spec §10.1): a local pipe that our MCP
// script connects to. No network port is opened. Each line is one request; a request
// with the wrong token gets an error and the connection is closed. Calls are answered as
// they finish, so a slow plugin tool doesn't hold up the others.

// The pipe's address, derived from the token, so only a bundle made by this install
// finds it, and two installs don't collide. Windows: a named pipe; elsewhere a socket file.
export function pipePath(token: string, platform: NodeJS.Platform = process.platform): string {
  const tag = createHash('sha256').update(token).digest('hex').slice(0, 16)
  return platform === 'win32'
    ? `\\\\.\\pipe\\review-assistant-${tag}`
    : join(tmpdir(), `review-assistant-${tag}.sock`)
}

export type PipeHandler = {
  // A tool call; `signal` aborts when Claude Desktop cancels it or the connection drops.
  call(tool: string, args: unknown, signal: AbortSignal): string | Promise<string>
  listTools(): PluginToolListing[] // the plugin tools offered now
  onToolsChanged(cb: () => void): () => void
}

export type PipeServer = { close(): Promise<void> }

// Comparing in constant time, so the token can't be guessed one character at a time.
function sameToken(given: string, token: string): boolean {
  const a = Buffer.from(given)
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

const reasonOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export function startPipeServer(opts: {
  path: string
  token: string
  handle: PipeHandler
}): Promise<PipeServer> {
  const sockets = new Set<Socket>()
  // Connections that have shown the right token: they're told when the tools change.
  const trusted = new Set<Socket>()
  const send = (socket: Socket, line: ToolResponse | PipeEvent): void => {
    if (!socket.destroyed) socket.write(`${JSON.stringify(line)}\n`)
  }
  const stopListening = opts.handle.onToolsChanged(() => {
    for (const s of trusted) send(s, { event: 'tools_changed' })
  })

  const server: Server = createServer((socket) => {
    sockets.add(socket)
    socket.setEncoding('utf8')
    let buffer = ''
    const reply = (res: ToolResponse): void => send(socket, res)
    // This connection's calls still running, by request id.
    const calls = new Map<number, AbortController>()
    socket.on('data', (chunk: string) => {
      buffer += chunk
      let nl: number
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl)
        buffer = buffer.slice(nl + 1)
        if (line.length > MAX_REQUEST_CHARS) {
          socket.destroy() // not a request we'd accept
          return
        }
        if (line.trim()) answer(line)
        if (socket.destroyed) return
      }
      if (buffer.length > MAX_REQUEST_CHARS) socket.destroy() // not a request we'd accept
    })
    socket.on('error', () => socket.destroy())
    socket.on('close', () => {
      sockets.delete(socket)
      trusted.delete(socket)
      for (const c of calls.values()) c.abort() // nobody is waiting for them now
      calls.clear()
    })

    function answer(line: string): void {
      let raw: unknown
      try {
        raw = JSON.parse(line)
      } catch {
        socket.destroy()
        return
      }
      const parsed = PipeRequestSchema.safeParse(raw)
      if (!parsed.success) {
        const id = (raw as { id?: unknown })?.id
        reply({ id: typeof id === 'number' ? id : -1, ok: false, error: 'Invalid request' })
        socket.end() // our script never sends one, so whatever sent it is cut off
        return
      }
      const req = parsed.data
      if (!sameToken(req.token, opts.token)) {
        reply({
          id: req.id,
          ok: false,
          error:
            'This extension belongs to another Review Assistant setup. Save it again from Settings → Preferences.'
        })
        socket.end()
        return
      }
      trusted.add(socket)
      if ('cancel' in req) {
        calls.get(req.cancel)?.abort()
        return
      }
      if ('list' in req) {
        try {
          reply({ id: req.id, ok: true, tools: opts.handle.listTools() })
        } catch (err) {
          reply({ id: req.id, ok: false, error: reasonOf(err) })
        }
        return
      }
      const { id, tool, args } = req
      if (calls.has(id)) {
        reply({ id, ok: false, error: 'A call with this id is already running' })
        return
      }
      const controller = new AbortController()
      calls.set(id, controller)
      // A handler that throws at once is answered the same way as one that rejects.
      new Promise<string>((resolve) => resolve(opts.handle.call(tool, args, controller.signal)))
        .then(
          (text) => reply({ id, ok: true, text }),
          (err: unknown) => reply({ id, ok: false, error: reasonOf(err) })
        )
        .finally(() => {
          if (calls.get(id) === controller) calls.delete(id)
        })
    }
  })

  return new Promise((resolve, reject) => {
    // A socket file left behind by a crash would block listening (not an issue for pipes).
    if (process.platform !== 'win32' && existsSync(opts.path)) rmSync(opts.path)
    server.once('error', reject)
    server.listen(opts.path, () => {
      server.off('error', reject)
      resolve({
        close: () =>
          new Promise<void>((done) => {
            stopListening()
            for (const s of sockets) s.destroy() // cut Claude off at once
            server.close(() => done())
          })
      })
    })
  })
}
