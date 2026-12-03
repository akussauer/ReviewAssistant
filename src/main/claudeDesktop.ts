import { app, shell } from 'electron'
import { dialog } from './dialogs'
import { randomBytes } from 'crypto'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import icon from '../../resources/icon.png?asset'
import { IPC, type ClaudeDesktopStatus } from '../shared/ipc'
import { t } from './i18n'
import { log } from './log'
import { buildBundle, buildManifest } from './mcp/bundle'
import { TOOL_NAMES, type ToolName } from '../shared/mcp'
import { pipePath, startPipeServer, type PipeHandler, type PipeServer } from './mcp/pipe'
import { runTool } from './mcp/tools'
import { desktopListings, desktopTools, onDesktopToolsChanged, toolHost } from './pluginTools'
import { config, currentFile, getDb, liveWindow } from './review'

// Connect to Claude Desktop (spec §10.1, plan M8a). While the setting is on, a local pipe
// lets our Claude Desktop extension read the open review with read-only tools, plus the
// tools of plugins the user lets it have (plan M12c). Off: no pipe exists. The chat itself
// happens in Claude Desktop, on the user's own plan.

let server: PipeServer | null = null
let status: ClaudeDesktopStatus = { state: 'off', calls: 0, lastCall: null }
// Starting and stopping take a moment; queueing them keeps quick toggles in order.
let queue: Promise<void> = Promise.resolve()
let quitting = false

const reasonOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

// Writes a failure's reason in the UI language of the moment (see relabelClaudeDesktop).
let reasonText: (() => string) | null = null

function setStatus(patch: Partial<ClaudeDesktopStatus>): void {
  if (patch.state && patch.state !== 'failed') reasonText = null
  status = { ...status, ...patch, ...(reasonText ? { reason: reasonText() } : {}) }
  liveWindow()?.webContents.send(IPC.claudeDesktopStatusChanged, status)
}

// The UI language changed: say the same thing in the new one.
export function relabelClaudeDesktop(): void {
  if (reasonText) setStatus({})
}

export const claudeDesktopStatus = (): ClaudeDesktopStatus => status

// The secret shared with the extension, made once per install.
function token(): string {
  const saved = config.get().mcpToken
  if (saved) return saved
  const fresh = randomBytes(24).toString('hex')
  config.update({ mcpToken: fresh })
  return fresh
}

const counted = (tool: string): void => {
  log.info(`Claude Desktop: ${tool}`)
  setStatus({ calls: status.calls + 1, lastCall: new Date().toISOString() })
}

// One tool call from Claude Desktop: a built-in tool reads the open review here (read-only,
// mcp/tools.ts); a plugin's tool runs in the page like the assistant's (spec §15), with
// the review's reads only, if its plugin is running and offers it to Claude Desktop.
const handle: PipeHandler = {
  async call(tool, args, signal) {
    // Plugin tools too (spec §10.1 "Which file"): they read the review open in the app.
    const file = currentFile()
    if (!file) throw new Error('No review is open in Review Assistant. Ask the user to open one.')
    if ((TOOL_NAMES as readonly string[]).includes(tool)) {
      const text = runTool(getDb(), file.name, tool as ToolName, args)
      counted(tool)
      return text
    }
    if (!desktopTools().some((t) => t.name === tool))
      throw new Error(
        `Review Assistant doesn’t offer a tool called "${tool}" now: its plugin is off, or isn’t offering tools to Claude Desktop.`
      )
    // The page runs it; without one the call would only wait for the time limit.
    if (!liveWindow()) throw new Error('Review Assistant’s window is closed. Try again shortly.')
    const text = await toolHost.run(tool, args, signal)
    counted(tool)
    return text
  },
  listTools: desktopListings,
  onToolsChanged: onDesktopToolsChanged
}

// Matches the pipe to the setting: called at startup and whenever settings are saved.
export function applyClaudeDesktop(): Promise<void> {
  queue = queue.then(async () => {
    const on = config.get().claudeDesktop && !quitting
    if (on && !server) {
      try {
        server = await startPipeServer({ path: pipePath(token()), token: token(), handle })
        log.info('Claude Desktop: listening')
        setStatus({ state: 'listening', reason: undefined })
      } catch (err) {
        const inUse = (err as NodeJS.ErrnoException).code === 'EADDRINUSE'
        const detail = reasonOf(err)
        reasonText = () =>
          inUse
            ? t('claudeDesktopMain.inUse')
            : t('claudeDesktopMain.couldNotStart', { reason: detail })
        log.warn(`Claude Desktop: ${inUse ? 'pipe in use' : detail}`)
        setStatus({ state: 'failed' })
      }
    } else if (!on) {
      if (server) {
        await server.close()
        server = null
        log.info('Claude Desktop: stopped')
      }
      setStatus({ state: 'off', reason: undefined })
    }
  })
  return queue
}

// On quit, before the review closes: cut Claude off at once (close() destroys the
// connections straight away) and don't start again.
export function stopClaudeDesktop(): void {
  quitting = true
  void server?.close()
  server = null
}

// "Save extension for Claude Desktop…": writes the .mcpb, then shows it in its folder so
// the user can double-click it. The script is built by vite.mcp.config.ts.
export async function saveExtension(): Promise<string | null> {
  const win = liveWindow()
  if (!win) return null
  const script = join(__dirname, '../mcp/server.js')
  if (!existsSync(script)) {
    await dialog.showMessageBox(win, {
      type: 'error',
      title: t('claudeDesktopMain.title'),
      message: t('claudeDesktopMain.scriptMissing'),
      detail: t('claudeDesktopMain.scriptMissingHint')
    })
    return null
  }
  const pick = await dialog.showSaveDialog(win, {
    title: t('claudeDesktopMain.saveTitle'),
    defaultPath: join(app.getPath('downloads'), `${t('claudeDesktopMain.fileName')}.mcpb`),
    filters: [{ name: t('claudeDesktopMain.filter'), extensions: ['mcpb'] }]
  })
  if (pick.canceled || !pick.filePath) return null
  try {
    const secret = token()
    const manifest = buildManifest({
      version: app.getVersion(),
      author: 'Alex Kussauer',
      pipe: pipePath(secret),
      token: secret
    })
    writeFileSync(
      pick.filePath,
      buildBundle({ manifest, script: readFileSync(script), icon: readFileSync(icon) })
    )
    log.info(`Claude Desktop: saved the extension to ${pick.filePath}`)
    shell.showItemInFolder(pick.filePath)
    return pick.filePath
  } catch (err) {
    log.error(`Claude Desktop: could not save the extension: ${reasonOf(err)}`)
    await dialog.showMessageBox(win, {
      type: 'error',
      title: t('claudeDesktopMain.title'),
      message: t('claudeDesktopMain.saveFailed'),
      detail: reasonOf(err)
    })
    return null
  }
}
