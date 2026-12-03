import { connect, type Socket } from 'net'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type Tool
} from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import {
  BUILTIN_TIMEOUT_MS,
  MAX_REQUEST_CHARS,
  PLUGIN_TOOL_TIMEOUT_MS,
  TOOL_NAME_PATTERN,
  isPluginToolName,
  PipeEventSchema,
  SERVER_INSTRUCTIONS,
  TOOL_ARGS,
  TOOL_DESCRIPTIONS,
  TOOL_NAMES,
  ToolResponseSchema,
  type PluginToolListing,
  type ToolResponse
} from '../shared/mcp'

// The MCP server that Claude Desktop runs from the .mcpb bundle (spec §10.1), with Claude
// Desktop's own Node.js, not inside the app. It holds no data: each tool call is passed
// over a local pipe to the running Review Assistant, which reads the open review and
// answers with text. Built on its own by vite.mcp.config.ts into out/mcp/server.js.
//
// Besides the built-in tools, it offers the tools of the app's plugins that the user lets
// Claude Desktop have (spec §15). They come and go while it runs: the app says when they
// change, and Claude Desktop is told (MCP's tools/list_changed). While the app isn't
// reachable, it looks for it again every few seconds, so they appear once the app starts.
//
// MCP speaks JSON-RPC over stdin/stdout, so nothing else may be printed to stdout;
// messages for the user's logs go to stderr.

const PIPE = process.env.REVIEW_ASSISTANT_PIPE ?? ''
const TOKEN = process.env.REVIEW_ASSISTANT_TOKEN ?? ''
const LIST_TIMEOUT_MS = 5_000
const RETRY_MS = 10_000 // looking for the app again while it isn't reachable
const PROGRESS_MS = 10_000 // "still working" notices during a long plugin tool
const NOT_RUNNING =
  'Review Assistant is not running, or "Connect to Claude Desktop" is off in its Settings → Preferences. Ask the user to open the app (with a review) and turn it on, then try again.'

// ---- The pipe to the app: one connection, opened when needed and reopened if it drops ----

let socket: Socket | null = null
// While connecting: shared, so tool calls made in parallel use the same connection.
let connecting: Promise<Socket> | null = null
let buffer = ''
let nextId = 1
const pending = new Map<number, { resolve(res: ToolResponse): void; reject(err: Error): void }>()

function failAll(err: Error): void {
  for (const p of pending.values()) p.reject(err)
  pending.clear()
}

function onLine(line: string): void {
  let raw: unknown
  try {
    raw = JSON.parse(line)
  } catch {
    return // not JSON: ignored
  }
  if (PipeEventSchema.safeParse(raw).success) {
    refreshSoon()
    return
  }
  const parsed = ToolResponseSchema.safeParse(raw)
  if (!parsed.success) return
  pending.get(parsed.data.id)?.resolve(parsed.data)
  pending.delete(parsed.data.id)
}

function openPipe(): Promise<Socket> {
  if (socket && !socket.destroyed) return Promise.resolve(socket)
  connecting ??= new Promise<Socket>((resolve, reject) => {
    const s = connect(PIPE)
    s.setEncoding('utf8')
    s.once('connect', () => {
      socket = s
      buffer = ''
      resolve(s)
    })
    s.on('data', (chunk: string) => {
      buffer += chunk
      let nl: number
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl)
        buffer = buffer.slice(nl + 1)
        onLine(line)
      }
    })
    s.on('error', (err) => {
      if (socket !== s)
        reject(err) // couldn't connect
      else failAll(new Error(NOT_RUNNING))
    })
    s.on('close', () => {
      if (socket !== s) return
      socket = null
      failAll(new Error(NOT_RUNNING)) // the app quit or the switch went off
      setPluginTools([]) // its plugins' tools went with it
    })
  }).finally(() => {
    connecting = null
  })
  return connecting
}

// Sends one request and waits for its answer. `signal` (Claude Desktop cancelled the call)
// tells the app to stop it.
async function request(
  body: Record<string, unknown>,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<ToolResponse> {
  if (!PIPE || !TOKEN)
    throw new Error(
      'This extension is incomplete. Save it again from Review Assistant’s Settings → Preferences.'
    )
  const id = nextId++
  const line = JSON.stringify({ ...body, id, token: TOKEN })
  // The app hangs up on a line this long, which would cut off every other call too.
  if (line.length > MAX_REQUEST_CHARS)
    throw new Error('The tool’s input is too large for Review Assistant. Send less.')
  let s: Socket
  try {
    s = await openPipe()
  } catch {
    throw new Error(NOT_RUNNING)
  }
  return new Promise<ToolResponse>((resolve, reject) => {
    const done = (): void => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    const timer = setTimeout(() => {
      pending.delete(id)
      done()
      reject(new Error('Review Assistant did not answer in time. Try again.'))
    }, timeoutMs)
    const onAbort = (): void => {
      if (!pending.delete(id)) return
      done()
      if (!s.destroyed) s.write(`${JSON.stringify({ id: nextId++, token: TOKEN, cancel: id })}\n`)
      reject(new Error('Cancelled'))
    }
    pending.set(id, {
      resolve: (r) => (done(), resolve(r)),
      reject: (e) => (done(), reject(e))
    })
    signal?.addEventListener('abort', onAbort)
    s.write(`${line}\n`)
  })
}

async function ask(
  tool: string,
  args: unknown,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<string> {
  const res = await request({ tool, args }, timeoutMs, signal)
  if (!res.ok) throw new Error(res.error)
  if (!('text' in res)) throw new Error('Review Assistant gave an unexpected answer.')
  return res.text
}

// ---- The plugin tools on offer, kept in step with the app ----

let pluginTools: PluginToolListing[] = []
let initialized = false // Claude Desktop has finished connecting: it may be told of changes

function setPluginTools(tools: PluginToolListing[]): void {
  if (JSON.stringify(tools) === JSON.stringify(pluginTools)) return
  pluginTools = tools
  if (initialized)
    server.sendToolListChanged().catch((err) => console.error('Could not send list_changed:', err))
}

async function refresh(): Promise<void> {
  if (!PIPE || !TOKEN) return
  try {
    const res = await request({ list: 'tools' }, LIST_TIMEOUT_MS)
    setPluginTools(res.ok && 'tools' in res ? res.tools : [])
  } catch {
    setPluginTools([]) // not running (yet), or the switch is off
  }
}

// The app's notices come in bursts (each plugin registering as it starts): one look later.
let refreshTimer: ReturnType<typeof setTimeout> | null = null
function refreshSoon(): void {
  refreshTimer ??= setTimeout(() => {
    refreshTimer = null
    void refresh()
  }, 300)
}

const firstLook = refresh()
// While the app can't be reached, look for it now and then (cheap: a local pipe).
setInterval(() => {
  if (!socket && !connecting) void refresh()
}, RETRY_MS).unref()

// ---- The MCP server ----

// Hints for Claude Desktop: these tools only read. (A plugin's tool may reach the network,
// e.g. to ask an AI, so it isn't marked as closed-world.)
const READ_ONLY = { readOnlyHint: true, destructiveHint: false }

const BUILTIN_TOOLS: Tool[] = TOOL_NAMES.map((name) => ({
  name,
  ...TOOL_DESCRIPTIONS[name],
  inputSchema: z.toJSONSchema(TOOL_ARGS[name], { io: 'input' }) as Tool['inputSchema'],
  annotations: { ...READ_ONLY, idempotentHint: true, openWorldHint: false }
}))

// The SDK's low-level Server (its McpServer only takes Zod schemas, and plugin tools come
// with JSON Schema; the SDK keeps Server for such cases).
const server = new Server(
  { name: 'review-assistant', version: '1.1.0' },
  { capabilities: { tools: { listChanged: true } }, instructions: SERVER_INSTRUCTIONS }
)
server.oninitialized = () => {
  initialized = true
}
// Claude Desktop closed the connection: the open pipe mustn't keep this process alive.
server.onclose = () => process.exit(0)

server.setRequestHandler(ListToolsRequestSchema, async () => {
  await firstLook // so the first list already has the plugin tools, if the app is running
  return {
    tools: [
      ...BUILTIN_TOOLS,
      ...pluginTools.map((t): Tool => ({
        name: t.name,
        title: t.title,
        description: t.description,
        inputSchema: t.inputSchema as Tool['inputSchema'],
        annotations: READ_ONLY
      }))
    ]
  }
})

const textResult = (text: string, isError = false): CallToolResult => ({
  content: [{ type: 'text', text }],
  ...(isError ? { isError: true } : {})
})

server.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
  const { name, arguments: args = {} } = req.params
  const builtin = (TOOL_NAMES as readonly string[]).includes(name)
  // A name the app would refuse as an invalid request (and hang up on) is answered here. A
  // plugin tool the list doesn't show (yet) is still asked for: the app decides, and says why.
  if (!TOOL_NAME_PATTERN.test(name) || (!builtin && !isPluginToolName(name)))
    return textResult(`Review Assistant has no tool called "${name}".`, true)
  const progressToken = req.params._meta?.progressToken
  let progress = 0
  // A plugin tool can take a while: Claude Desktop is told it's still running, if it asked.
  const ticker =
    !builtin && progressToken !== undefined
      ? setInterval(() => {
          extra
            .sendNotification({
              method: 'notifications/progress',
              params: { progressToken, progress: ++progress }
            })
            .catch(() => {})
        }, PROGRESS_MS)
      : null
  try {
    const timeout = builtin ? BUILTIN_TIMEOUT_MS : PLUGIN_TOOL_TIMEOUT_MS
    return textResult(await ask(name, args, timeout, extra.signal))
  } catch (err) {
    return textResult(err instanceof Error ? err.message : String(err), true)
  } finally {
    if (ticker) clearInterval(ticker)
  }
})

server.connect(new StdioServerTransport()).catch((err) => {
  console.error('Review Assistant MCP server failed to start:', err)
  process.exit(1)
})
