import { existsSync, readdirSync, readFileSync, statSync } from 'fs'
import { join, normalize, sep } from 'path'
import { z } from 'zod'
import { SUPPORTED_PLUGIN_API_VERSIONS, type PluginInfo } from '../shared/ipc'
import { PluginIdSchema } from '../shared/schemas'
import { t } from './i18n'

// Settings > Plugins (spec §15): each plugin is a folder in <userData>/Plugins with a
// manifest.json. This file only reads manifests and decides whether a plugin can run; the
// page's plugin host (renderer/src/plugins) runs the ones that can.

// A file inside the plugin's folder: no absolute paths, no "..", .js/.mjs only.
const PluginFile = z
  .string()
  .regex(/^(?!.*(^|\/)\.\.?(\/|$))[\w.-]+(\/[\w.-]+)*\.m?js$/, 'Not a plugin file')

// Obsidian's fields (id, name, version, author, description, minAppVersion) plus ours.
// A manifest without apiVersion is taken to be an Obsidian plugin.
const ManifestSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(100), // shown in menus and sent with skills
  version: z.string().min(1),
  author: z.string().optional(),
  description: z.string().optional(),
  apiVersion: z.number().int().positive().optional(),
  minAppVersion: z.string().optional(),
  main: PluginFile.default('main.js'),
  node: PluginFile.optional() // reserved for the Node half (plan M12e); not loaded yet
})

export type Manifest = z.infer<typeof ManifestSchema>

// A plugin as main sees it: what the dialog lists, plus what the loader needs.
export type ListedPlugin = PluginInfo & { manifest?: Manifest }

// Compares dotted version numbers ("2.10.0" > "2.9"); anything after a "-" is ignored.
export function compareVersions(a: string, b: string): number {
  const parts = (v: string): number[] =>
    v
      .split('-')[0]
      .split('.')
      .map((p) => parseInt(p, 10) || 0)
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0)
    if (d) return Math.sign(d)
  }
  return 0
}

// Why a valid manifest can't run in this app, or undefined if it can.
function blocker(dir: string, folder: string, m: Manifest, appVersion: string): string | undefined {
  if (m.apiVersion === undefined) return t('addons.obsidianPlugin')
  if (!PluginIdSchema.safeParse(m.id).success) return t('addons.badPluginId')
  const supported = SUPPORTED_PLUGIN_API_VERSIONS
  if (m.apiVersion > Math.max(...supported)) return t('addons.needsNewerApp')
  if (!supported.includes(m.apiVersion)) return t('addons.needsOlderApp')
  if (m.minAppVersion && compareVersions(m.minAppVersion, appVersion) > 0)
    return t('addons.needsAppVersion', { version: m.minAppVersion })
  if (!existsSync(join(dir, folder, ...m.main.split('/'))))
    return t('addons.mainMissing', { file: m.main })
  return undefined
}

function describe(
  dir: string,
  folder: string,
  enabled: Set<string>,
  appVersion: string
): ListedPlugin {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(join(dir, folder, 'manifest.json'), 'utf8'))
  } catch (err) {
    const missing = (err as NodeJS.ErrnoException).code === 'ENOENT'
    return {
      folder,
      name: folder,
      enabled: false,
      error: missing ? t('addons.noManifest') : t('addons.invalidManifest')
    }
  }
  const parsed = ManifestSchema.safeParse(raw)
  if (!parsed.success)
    return { folder, name: folder, enabled: false, error: t('addons.invalidManifest') }
  const manifest = parsed.data
  const { id, name, version, author, description } = manifest
  const error = blocker(dir, folder, manifest, appVersion)
  return {
    folder,
    id,
    name,
    version,
    author,
    description,
    // A plugin that can't run counts as off, even if the config still lists it.
    enabled: !error && enabled.has(folder),
    error,
    manifest
  }
}

// Every folder in `dir`, by name; a folder that can't run is listed with `error`.
export function listPlugins(dir: string, enabled: string[], appVersion: string): ListedPlugin[] {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return [] // no Plugins folder yet
  }
  // An entry that can't be read (e.g. a broken link) is skipped, not the whole list.
  const folders = entries.filter((f) => {
    try {
      return statSync(join(dir, f)).isDirectory()
    } catch {
      return false
    }
  })
  const on = new Set(enabled)
  const list = folders
    .map((f) => describe(dir, f, on, appVersion))
    .sort((a, b) => a.name.localeCompare(b.name) || a.folder.localeCompare(b.folder))
  // Two folders with the same id would share one plugin:// address: only the first runs.
  const seen = new Set<string>()
  return list.map((p) => {
    if (p.error || !p.id) return p
    if (!seen.has(p.id)) {
      seen.add(p.id)
      return p
    }
    return { ...p, enabled: false, error: t('addons.duplicateId', { id: p.id }) }
  })
}

// What the dialog gets (without the parsed manifest).
export function toInfo(plugin: ListedPlugin): PluginInfo {
  const info: ListedPlugin = { ...plugin }
  delete info.manifest
  return info
}

// Resolves plugin://<id>/<path> to a file inside that plugin's folder, or null.
export function pluginFile(root: string, folder: string, pathname: string): string | null {
  const base = join(root, folder)
  let file: string
  try {
    file = normalize(join(base, decodeURIComponent(pathname)))
  } catch {
    return null // a malformed %-escape
  }
  // Inside the folder, and a file name (not the folder itself or a sub-folder).
  return file.startsWith(base + sep) && !file.endsWith(sep) ? file : null
}
