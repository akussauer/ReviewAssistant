import { app, BrowserWindow, net, protocol } from 'electron'
import { execFile } from 'child_process'
import { existsSync } from 'fs'
import { join } from 'path'
import { pathToFileURL } from 'url'
import type { PluginErrorReport, PluginsState, RunnablePlugin } from '../shared/ipc'
import { dialog } from './dialogs'
import { t } from './i18n'
import { createLogger, log, type Logger } from './log'
import { offersToDesktop, toolHost } from './pluginTools'
import { listPlugins, pluginFile, toInfo, type ListedPlugin } from './plugins'
import { createMarker, startChoice } from './restricted'
import { closeReview, config } from './review'
import { logsDir } from './userData'

// Community plugins (spec §15, plan M12a). Plugin code runs in the page, all plugins
// together, like Obsidian; main's part is deciding which plugins may run, serving their
// files on plugin://<id>/, logging their errors, and Restricted mode (start with plugins
// off after a freeze or crash). Plugin code is user-trusted: none of this is a sandbox.

export const pluginsRoot = (): string => join(app.getPath('userData'), 'Plugins')

// ---- Restricted mode
// A marker file exists while plugins run and is removed on a clean quit. If it's still
// there at the next start, the app froze or crashed with plugins on, so the user is offered
// to start with them off. Restricted lasts for this session only; settings don't change.

const OFF_SWITCH = '--plugins-off'
let marker: ReturnType<typeof createMarker> | null = null
const theMarker = (): ReturnType<typeof createMarker> =>
  (marker ??= createMarker(join(app.getPath('userData'), 'plugins-running'), (err) =>
    log.error(`Could not update the plugins marker: ${String(err)}`)
  ))
let restricted = process.argv.includes(OFF_SWITCH)
let running = false // plugin code may be running in the page this session
let shiftCheck: Promise<boolean> = Promise.resolve(false)

const pluginsWouldRun = (): boolean => {
  const { communityPlugins, enabledPlugins } = config.get()
  return communityPlugins && enabledPlugins.length > 0
}

function setRunning(on: boolean): void {
  if (on === running) return
  running = on
  theMarker().set(on)
}

// Shift held at launch (Obsidian-style). Electron can't read key state, so on Windows ask
// .NET through PowerShell; it only runs when plugins would run, and the page waits for it
// before loading any (not the app). Anything that goes wrong counts as "not held".
function shiftHeld(): Promise<boolean> {
  if (process.platform !== 'win32') return Promise.resolve(false)
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Control]::ModifierKeys'
      ],
      { timeout: 3000, windowsHide: true },
      (err, stdout) => resolve(!err && /\bShift\b/.test(stdout))
    )
  })
}

// At startup, after the app is ready and before the window opens.
export function decideRestricted(): void {
  const choice = startChoice({
    offSwitch: restricted,
    markerFound: theMarker().takeFound(),
    pluginsWouldRun: pluginsWouldRun()
  })
  if (choice === 'off' || !pluginsWouldRun()) return
  shiftCheck = shiftHeld()
  if (choice !== 'ask') return
  log.warn('Plugins were running when the app last stopped without quitting.')
  const answer = dialog.showMessageBoxSync({
    type: 'warning',
    title: t('pluginHost.crashTitle'),
    message: t('pluginHost.crashMessage'),
    detail: t('pluginHost.crashDetail'),
    buttons: [t('pluginHost.startOff'), t('pluginHost.startNormally')],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  })
  if (answer === 0) restricted = true
}

export function endRestricted(): void {
  restricted = false
}

// The window stopped responding (Chromium notices after about 30 s): if plugins run, one
// may be stuck in a loop, so offer to restart with them off.
export function watchForFreezes(win: BrowserWindow): void {
  let asking: AbortController | null = null
  // The page recovered on its own: the offer no longer applies.
  win.on('responsive', () => asking?.abort())
  win.on('unresponsive', () => {
    log.warn(`Window not responding (plugins running: ${running})`)
    if (!running || asking) return
    const ask = new AbortController()
    asking = ask
    void dialog
      .showMessageBox(win, {
        signal: ask.signal,
        type: 'warning',
        title: t('pluginHost.frozenTitle'),
        message: t('pluginHost.frozenMessage'),
        detail: t('pluginHost.frozenDetail'),
        buttons: [t('pluginHost.restartOff'), t('pluginHost.wait')],
        defaultId: 0,
        cancelId: 1,
        noLink: true
      })
      .then(({ response }) => {
        asking = null
        if (ask.signal.aborted || response !== 0 || win.isDestroyed()) return
        log.warn('Restarting with plugins off after a freeze')
        closeReview() // every edit is already saved; this closes SQLite cleanly
        setRunning(false)
        const args = process.argv.slice(1).filter((a) => a !== OFF_SWITCH)
        app.relaunch({ args: [...args, OFF_SWITCH] })
        app.exit(0)
      })
  })
}

export function stopPlugins(): void {
  setRunning(false)
}

// ---- Which plugins run

const listed = (): ListedPlugin[] =>
  listPlugins(pluginsRoot(), config.get().enabledPlugins, app.getVersion())

export function pluginsState(): PluginsState {
  const { communityPlugins, communityPluginsWarned, pluginAiCosts, claudeDesktop } = config.get()
  const withTools = new Set(toolHost.list().map((t) => t.plugin.id))
  return {
    community: communityPlugins,
    warned: communityPluginsWarned,
    restricted,
    claudeDesktop,
    plugins: listed().map((p) => {
      const info = toInfo(p)
      if (!p.id) return info
      const usage = pluginAiCosts[p.id]
      return {
        ...info,
        ...(usage ? { aiUsage: usage } : {}),
        ...(withTools.has(p.id) ? { offersTools: true } : {}),
        ...(offersToDesktop(p.id) ? { desktopTools: true } : {})
      }
    })
  }
}

// id -> folder of the plugins the page may load files from right now.
let served = new Map<string, string>()

// A plugin that stops running keeps the plugin API (not plugin://) this long, so its
// onunload can still save (this.saveData, fileStorage), as Obsidian plugins usually do.
export const UNLOAD_GRACE_MS = 15_000
const leaving = new Map<string, { folder: string; until: number }>()

// id -> name, for what main shows of a running plugin (e.g. its AI providers).
const names = new Map<string, string>()
const stopListeners = new Set<(ids: string[]) => void>()

// What a plugin added in main (e.g. AI providers) goes when it stops.
export function onPluginsStopped(cb: (ids: string[]) => void): () => void {
  stopListeners.add(cb)
  return () => stopListeners.delete(cb)
}

function setServed(next: Map<string, string>): void {
  const until = Date.now() + UNLOAD_GRACE_MS
  const stopped = [...served.keys()].filter((id) => !next.has(id))
  for (const [id, folder] of served) if (!next.has(id)) leaving.set(id, { folder, until })
  for (const id of next.keys()) leaving.delete(id)
  served = next
  if (stopped.length) stopListeners.forEach((cb) => cb(stopped))
}

// A plugin running now (not one in its unload grace): its name, else undefined.
export const runningName = (id: string): string | undefined =>
  served.has(id) ? (names.get(id) ?? id) : undefined

// The folder of a plugin running now, or stopped within the grace period; else undefined.
// Gates every plugin API call in main (pluginApi.ts).
export function runningFolder(id: string): string | undefined {
  const folder = served.get(id)
  if (folder) return folder
  const left = leaving.get(id)
  if (left && Date.now() < left.until) return left.folder
  leaving.delete(id)
  return undefined
}

// After a plugin is disabled or deleted, or community plugins are turned off: main stops
// serving those plugins itself, rather than waiting for the page to ask again.
export function stopUnwanted(): void {
  const { communityPlugins, enabledPlugins } = config.get()
  const keep = communityPlugins && !restricted ? new Set(enabledPlugins) : new Set<string>()
  setServed(new Map([...served].filter(([, folder]) => keep.has(folder))))
}

// What the page should run now; also what plugin:// serves.
export async function runnablePlugins(): Promise<RunnablePlugin[]> {
  if (!restricted && (await shiftCheck)) {
    log.info('Shift held at launch: plugins off for this session')
    restricted = true
  }
  shiftCheck = Promise.resolve(false)
  const on = config.get().communityPlugins && !restricted
  const list = on
    ? listed().flatMap((p) =>
        p.enabled && p.id && p.manifest
          ? [
              {
                id: p.id,
                folder: p.folder,
                name: p.name,
                version: p.manifest.version,
                entry: `plugin://${p.id}/${p.manifest.main}`
              }
            ]
          : []
      )
    : []
  for (const p of list) names.set(p.id, p.name)
  setServed(new Map(list.map((p) => [p.id, p.folder])))
  setRunning(list.length > 0)
  return list
}

// ---- plugin://<id>/<path>

// Before app 'ready'. standard: relative imports inside a plugin resolve; secure: treated
// like https; corsEnabled + supportFetchAPI: module scripts and fetch() can use it.
export function registerPluginScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'plugin',
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
    }
  ])
}

const TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.wasm': 'application/wasm'
}

// After app 'ready'. Only enabled plugins are served, and only from their own folder.
export function servePlugins(): void {
  protocol.handle('plugin', async (req) => {
    const url = new URL(req.url)
    const folder = served.get(url.hostname)
    const file = folder ? pluginFile(pluginsRoot(), folder, url.pathname) : null
    if (!file || !existsSync(file)) return new Response('Not found', { status: 404 })
    const res = await net.fetch(pathToFileURL(file).href)
    const ext = file.slice(file.lastIndexOf('.')).toLowerCase()
    return new Response(res.body, {
      status: res.status,
      headers: {
        'content-type': TYPES[ext] ?? 'application/octet-stream',
        // The page is file:// (or the dev server), so plugin:// is another origin: module
        // scripts from it need this header.
        'access-control-allow-origin': '*',
        'cache-control': 'no-store' // a rebuilt plugin is picked up on reload
      }
    })
  })
}

// ---- Errors: Logs/plugins.log (the app log only notes that one happened)

let pluginLog: Logger | null = null

export function logPluginError({ id, phase, message }: PluginErrorReport): void {
  pluginLog ??= createLogger(logsDir(), 1024 * 1024, 3, 'plugins.log')
  pluginLog.error(`[${id}] ${phase}: ${message}`)
  log.warn(`Plugin ${id} failed (${phase}); see plugins.log`)
}
