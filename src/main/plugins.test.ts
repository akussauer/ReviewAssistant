import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { compareVersions, listPlugins, pluginFile, toInfo } from './plugins'

const dirs: string[] = []
const tempDir = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'ra-plugins-'))
  dirs.push(d)
  return d
}
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))

const write = (path: string, text: string): void => {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text, 'utf8')
}

// A plugin folder with a manifest (merged over a valid v1 one) and, unless told not to,
// its main.js.
function plugin(dir: string, folder: string, manifest: object = {}, withMain = true): void {
  const full = { id: folder, name: folder, version: '1.0.0', apiVersion: 1, ...manifest }
  write(join(dir, folder, 'manifest.json'), JSON.stringify(full))
  if (withMain) write(join(dir, folder, 'main.js'), 'export default class {}')
}

const errorOf = (dir: string, folder: string, enabled: string[] = []): string | undefined =>
  listPlugins(dir, enabled, '2.1.0').find((p) => p.folder === folder)?.error

describe('listPlugins', () => {
  it('lists plugin folders, flagging missing or invalid manifests', () => {
    const dir = tempDir()
    plugin(dir, 'good', { name: 'Good plugin', author: 'Me', description: 'Does things' })
    write(join(dir, 'broken', 'manifest.json'), '{"name":')
    write(join(dir, 'partial', 'manifest.json'), '{"name":"No id"}')
    mkdirSync(join(dir, 'empty'))
    write(join(dir, 'stray.txt'), 'not a folder')
    expect(listPlugins(dir, ['good', 'broken'], '2.1.0').map(toInfo)).toEqual([
      { folder: 'broken', name: 'broken', enabled: false, error: 'Invalid manifest' },
      { folder: 'empty', name: 'empty', enabled: false, error: 'No manifest.json' },
      {
        folder: 'good',
        id: 'good',
        name: 'Good plugin',
        version: '1.0.0',
        author: 'Me',
        description: 'Does things',
        enabled: true,
        error: undefined
      },
      { folder: 'partial', name: 'partial', enabled: false, error: 'Invalid manifest' }
    ])
  })

  it('returns nothing when there is no Plugins folder', () => {
    expect(listPlugins(join(tempDir(), 'missing'), [], '2.1.0')).toEqual([])
  })

  it('names an Obsidian plugin (no apiVersion) and never enables it', () => {
    const dir = tempDir()
    plugin(dir, 'dataview', { apiVersion: undefined, minAppVersion: '0.15.0' })
    expect(errorOf(dir, 'dataview', ['dataview'])).toBe(
      'This is an Obsidian plugin; it can’t run here'
    )
    expect(listPlugins(dir, ['dataview'], '2.1.0')[0].enabled).toBe(false)
  })

  it('checks the API version and the minimum app version', () => {
    const dir = tempDir()
    plugin(dir, 'future', { apiVersion: 2 })
    plugin(dir, 'recent', { minAppVersion: '2.2.0' })
    plugin(dir, 'fits', { minAppVersion: '2.1.0' })
    expect(errorOf(dir, 'future')).toBe('Needs a newer Review Assistant')
    expect(errorOf(dir, 'recent')).toBe('Needs Review Assistant 2.2.0 or newer')
    expect(errorOf(dir, 'fits')).toBeUndefined()
  })

  it('needs an id fit for a plugin:// address and an existing main file', () => {
    const dir = tempDir()
    plugin(dir, 'Upper', { id: 'My Plugin' })
    plugin(dir, 'nomain', {}, false)
    plugin(dir, 'custom', { main: 'dist/index.js' }, false)
    write(join(dir, 'custom', 'dist', 'index.js'), '')
    expect(errorOf(dir, 'Upper')).toBe('Invalid id: use lowercase letters, digits, - and _')
    expect(errorOf(dir, 'nomain')).toBe('main.js is missing')
    expect(errorOf(dir, 'custom')).toBeUndefined()
  })

  it('refuses a main file outside the plugin folder', () => {
    const dir = tempDir()
    for (const main of ['../other/main.js', '/abs.js', 'a/../../x.js', 'main.css'])
      plugin(dir, `p${main.length}`, { main })
    for (const p of listPlugins(dir, [], '2.1.0')) expect(p.error).toBe('Invalid manifest')
  })

  it('lets only the first of two folders with the same id run', () => {
    const dir = tempDir()
    plugin(dir, 'a-copy', { id: 'same', name: 'Same' })
    plugin(dir, 'b-copy', { id: 'same', name: 'Same' })
    const [first, second] = listPlugins(dir, ['a-copy', 'b-copy'], '2.1.0')
    expect([first.folder, first.enabled, first.error]).toEqual(['a-copy', true, undefined])
    expect([second.folder, second.enabled, second.error]).toEqual([
      'b-copy',
      false,
      'Another plugin uses the id "same"'
    ])
  })
})

describe('pluginFile', () => {
  const root = join(tmpdir(), 'Plugins')
  it('resolves a path inside the plugin folder', () => {
    expect(pluginFile(root, 'wc', '/main.js')).toBe(join(root, 'wc', 'main.js'))
    expect(pluginFile(root, 'wc', '/lib/a%20b.js')).toBe(join(root, 'wc', 'lib', 'a b.js'))
  })
  it('refuses anything outside it, even when escaped', () => {
    expect(pluginFile(root, 'wc', '/../other/main.js')).toBeNull()
    expect(pluginFile(root, 'wc', '/%2e%2e/%2e%2e/config.json')).toBeNull()
    expect(pluginFile(root, 'wc', '/..%5c..%5cconfig.json')).toBeNull()
    expect(pluginFile(root, 'wc', '/')).toBeNull()
    expect(pluginFile(root, 'wc', '/%E0%A4%A')).toBeNull()
  })
})

describe('compareVersions', () => {
  it('compares numerically, part by part', () => {
    expect(compareVersions('2.10.0', '2.9')).toBe(1)
    expect(compareVersions('2.1', '2.1.0')).toBe(0)
    expect(compareVersions('1.0.0-beta', '1.0.1')).toBe(-1)
  })
})
