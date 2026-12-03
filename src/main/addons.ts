import { app, shell } from 'electron'
import { dialog } from './dialogs'
import { mkdirSync } from 'fs'
import { join } from 'path'
import {
  IPC,
  type ActiveTheme,
  type PluginInfo,
  type PluginsState,
  type ThemesState
} from '../shared/ipc'
import { log } from './log'
import { endRestricted, pluginsRoot, pluginsState, stopUnwanted } from './pluginHost'
import { forgetDesktopTools, setDesktopTools } from './pluginTools'
import { config, liveWindow } from './review'
import {
  installTheme,
  listThemes,
  planThemeInstall,
  themeCss,
  themeFolder,
  vaultThemesDir,
  type ThemeDirs
} from './themes'
import { t } from './i18n'

// Settings > Plugins (spec §12.1, §15): Obsidian themes and community plugins.
// Every change is saved to config.json at once (the dialog has no Save button).

const themesRoot = (): string => join(app.getPath('userData'), 'Themes')

function themeDirs(): ThemeDirs {
  const vault = config.get().obsidianVault
  return { local: themesRoot(), vault: vault ? vaultThemesDir(vault) : null }
}

export function themesState(): ThemesState {
  const dirs = themeDirs()
  const themes = listThemes(dirs)
  const { activeTheme, obsidianVault } = config.get()
  return {
    themes,
    // A chosen theme that's gone (e.g. the vault is on an unplugged drive) shows as
    // Default, but the setting is kept for when it comes back.
    activeId: themes.some((t) => t.id === activeTheme) ? activeTheme : null,
    vault: obsidianVault,
    vaultMissing: obsidianVault !== null && dirs.vault === null
  }
}

export function activeTheme(): ActiveTheme {
  const id = config.get().activeTheme
  if (!id) return null
  // Reading a folder can fail too (e.g. vault permissions): Default, never an error,
  // since the setting may already have been saved.
  try {
    const dirs = themeDirs()
    const folder = themeFolder(dirs, id)
    if (!folder) return null
    const name = listThemes(dirs).find((t) => t.id === id)!.name
    return { id, name, css: themeCss(folder) }
  } catch (err) {
    log.error(`Could not read theme ${id}: ${String(err)}`)
    return null
  }
}

// The page recolours itself when told.
function themeChanged(): ThemesState {
  liveWindow()?.webContents.send(IPC.activeThemeChanged, activeTheme())
  return themesState()
}

export function setActiveTheme(id: string | null): ThemesState {
  if (id !== null && !themeFolder(themeDirs(), id)) throw new Error(t('addons.themeMissing'))
  config.update({ activeTheme: id })
  return themeChanged()
}

function showError(title: string, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err)
  log.error(`${title}: ${message}`)
  const win = liveWindow()
  if (win) dialog.showMessageBoxSync(win, { type: 'error', title, message: title, detail: message })
}

// Add theme…: copies a chosen .css into our Themes folder and switches to it.
export async function addThemeDialog(): Promise<ThemesState | null> {
  const win = liveWindow()
  if (!win) return null
  const pick = await dialog.showOpenDialog(win, {
    title: t('addons.addTitle'),
    filters: [{ name: t('addons.themeFilter'), extensions: ['css'] }],
    properties: ['openFile']
  })
  const path = pick.filePaths[0]
  if (pick.canceled || !path) return null
  try {
    const plan = planThemeInstall(themesRoot(), path)
    if (plan.exists) {
      const answer = dialog.showMessageBoxSync(win, {
        type: 'question',
        title: t('addons.replaceTitle'),
        message: t('addons.replaceMessage', { name: plan.name }),
        buttons: [t('addons.replace'), t('common.cancel')],
        defaultId: 0,
        cancelId: 1
      })
      if (answer !== 0) return null
    }
    const id = installTheme(themesRoot(), path, plan)
    log.info(`Installed theme "${plan.name}" from ${path}`)
    return setActiveTheme(id)
  } catch (err) {
    showError(t('addons.addFailed'), err)
    return null
  }
}

// Our own themes only; the vault's are never changed.
export async function deleteTheme(id: string): Promise<ThemesState> {
  if (!id.startsWith('local:')) throw new Error(t('addons.vaultThemeDelete'))
  const folder = themeFolder(themeDirs(), id)
  if (!folder) throw new Error(t('addons.themeMissing'))
  await shell.trashItem(folder)
  log.info(`Moved theme ${id} to the Recycle Bin`)
  if (config.get().activeTheme === id) config.update({ activeTheme: null })
  return themeChanged()
}

export async function chooseVaultDialog(): Promise<ThemesState | null> {
  const win = liveWindow()
  if (!win) return null
  const pick = await dialog.showOpenDialog(win, {
    title: t('addons.vaultTitle'),
    properties: ['openDirectory']
  })
  const path = pick.filePaths[0]
  if (pick.canceled || !path) return null
  if (!vaultThemesDir(path)) {
    showError(t('addons.notVault'), t('addons.notVaultDetail'))
    return null
  }
  // A theme from the old vault doesn't carry over (a same-named folder in the new vault is
  // a different theme), so that case goes back to Default.
  const vaultTheme = config.get().activeTheme?.startsWith('vault:') ?? false
  config.update({ obsidianVault: path, ...(vaultTheme ? { activeTheme: null } : {}) })
  return themeChanged()
}

export function clearVault(): ThemesState {
  config.update({ obsidianVault: null })
  return themeChanged()
}

async function openFolder(path: string): Promise<void> {
  mkdirSync(path, { recursive: true })
  const error = await shell.openPath(path)
  if (error) throw new Error(error)
}

export const openThemesFolder = (): Promise<void> => openFolder(themesRoot())
export const openPluginsFolder = (): Promise<void> => openFolder(pluginsRoot())

// ---- Community plugins (spec §15). These only change settings; the page's plugin host
// then loads or unloads plugin code to match (it asks main for runnablePlugins()).

function listedPlugin(folder: string): PluginInfo {
  const plugin = pluginsState().plugins.find((p) => p.folder === folder)
  if (!plugin) throw new Error(t('addons.pluginMissing'))
  return plugin
}

export function setPluginEnabled(folder: string, enabled: boolean): PluginsState {
  const plugin = listedPlugin(folder)
  if (enabled && plugin.error) throw new Error(plugin.error)
  const others = config.get().enabledPlugins.filter((f) => f !== folder)
  config.update({ enabledPlugins: enabled ? [...others, folder] : others })
  if (!enabled) stopUnwanted()
  log.info(`Plugin ${folder} ${enabled ? 'enabled' : 'disabled'}`)
  return pluginsState()
}

// The page shows the full-access warning before asking to turn this on.
export function setCommunityPlugins(on: boolean): PluginsState {
  config.update({ communityPlugins: on, ...(on ? { communityPluginsWarned: true } : {}) })
  if (!on) stopUnwanted()
  log.info(`Community plugins turned ${on ? 'on' : 'off'}`)
  return pluginsState()
}

// The plugin's AI cost total back to nothing (Settings > Plugins).
export function resetPluginAiUsage(id: string): PluginsState {
  const rest = { ...config.get().pluginAiCosts }
  delete rest[id]
  config.update({ pluginAiCosts: rest })
  return pluginsState()
}

// The plugin's "Offer tools to Claude Desktop" switch (Settings > Plugins). Claude Desktop
// is told at once if it's connected.
export function setPluginDesktopTools(id: string, on: boolean): PluginsState {
  setDesktopTools(id, on)
  log.info(`Plugin ${id}: tools ${on ? 'offered' : 'no longer offered'} to Claude Desktop`)
  return pluginsState()
}

export function endRestrictedMode(): PluginsState {
  endRestricted()
  log.info('Restricted mode ended: plugins back on for this session')
  return pluginsState()
}

export async function deletePlugin(folder: string): Promise<PluginsState> {
  const { id } = listedPlugin(folder)
  await shell.trashItem(join(pluginsRoot(), folder))
  log.info(`Moved plugin ${folder} to the Recycle Bin`)
  // Its AI cost total and Claude Desktop switch go too: the dialog could no longer show them.
  const costs = { ...config.get().pluginAiCosts }
  if (id) delete costs[id]
  if (id) forgetDesktopTools(id)
  config.update({
    enabledPlugins: config.get().enabledPlugins.filter((f) => f !== folder),
    pluginAiCosts: costs
  })
  stopUnwanted()
  return pluginsState()
}
