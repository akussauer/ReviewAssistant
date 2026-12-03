import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The plugin API's main-side half (spec §15), with Electron and the open review stood in:
// only running plugins get through, file storage only reaches the file it was meant for,
// and the limits hold.

const state = vi.hoisted(() => ({
  root: '',
  running: new Map<string, string>(),
  file: null as null | { path: string; name: string; generation: number },
  fetch: vi.fn(),
  stopped: (ids: string[]): void => void ids // pluginHost's onPluginsStopped callback
}))

vi.mock('electron', () => ({ net: { fetch: state.fetch } }))
vi.mock('./dialogs', () => ({ dialog: {} }))
// ra.ai's own rules are tested in llm/pluginAi.test.ts.
vi.mock('./assistant', () => ({
  aiTarget: () => {
    throw new Error('No AI provider is ready')
  }
}))
vi.mock('./log', () => ({ log: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }))
vi.mock('./pluginHost', () => ({
  pluginsRoot: () => state.root,
  runningFolder: (id: string) => state.running.get(id),
  runningName: (id: string) => (state.running.has(id) ? `Plugin ${id}` : undefined),
  onPluginsStopped: (cb: (ids: string[]) => void) => {
    state.stopped = cb
    return () => {}
  }
}))
vi.mock('./review', () => ({
  currentFile: () => state.file,
  getDb: () => {
    throw new Error('not needed: refused before')
  },
  liveWindow: () => null
}))

const api = await import('./pluginApi')

beforeEach(() => {
  state.root = mkdtempSync(join(tmpdir(), 'ra-plugin-api-'))
  mkdirSync(join(state.root, 'wc-folder'))
  state.running = new Map([['wc', 'wc-folder']])
  state.file = null
})
afterEach(() => rmSync(state.root, { recursive: true, force: true }))

describe('the gate', () => {
  it('refuses plugins that aren’t running, for every call', async () => {
    expect(() => api.loadPluginData('other')).toThrow('not running')
    expect(() => api.savePluginData('other', {})).toThrow('not running')
    expect(() => api.fsExists('other', 'C:/x')).toThrow('not running')
    await expect(api.fsRead('other', 'C:/x')).rejects.toThrow('not running')
    await expect(api.pluginRequest('other', { url: 'https://x.org' })).rejects.toThrow(
      'not running'
    )
    expect(state.fetch).not.toHaveBeenCalled()
  })

  it('takes AI providers only from running plugins, named after the plugin', async () => {
    const { providerSpec, setPluginProviders } = await import('./llm/registry')
    const provider = { id: 'p', name: 'P', baseUrl: 'https://p.example/v1' }
    expect(() => api.setProviders('other', [provider])).toThrow('not running')
    api.setProviders('wc', [provider])
    expect(providerSpec('wc/p')?.plugin).toEqual({ id: 'wc', name: 'Plugin wc' })
    state.stopped(['wc']) // the plugin stops: its providers go with it
    expect(providerSpec('wc/p')).toBeUndefined()
    setPluginProviders({ id: 'wc', name: '' }, [])
  })

  it('refuses file storage for a file that is no longer open', () => {
    state.file = { path: 'C:/a.review', name: 'a.review', generation: 2 }
    expect(() => api.fileGet('wc', 'k', 1)).toThrow('no longer open')
  })

  it('refuses writing over the open review file or its journal', async () => {
    const review = join(state.root, 'a.review')
    state.file = { path: review, name: 'a.review', generation: 1 }
    await expect(api.fsWrite('wc', review, new Uint8Array())).rejects.toThrow('open review')
    await expect(api.fsWrite('wc', `${review}-journal`, new Uint8Array())).rejects.toThrow(
      'open review'
    )
    await api.fsWrite('wc', join(state.root, 'other.txt'), new Uint8Array([65]))
    expect(readFileSync(join(state.root, 'other.txt'), 'utf8')).toBe('A')
  })
})

describe('data.json', () => {
  it('saves in full and loads back, leaving no temporary file', () => {
    api.savePluginData('wc', { a: 1 })
    expect(api.loadPluginData('wc')).toEqual({ a: 1 })
    expect(existsSync(join(state.root, 'wc-folder', 'data.json.tmp'))).toBe(false)
  })

  it('keeps an unreadable file aside instead of losing it', () => {
    const file = join(state.root, 'wc-folder', 'data.json')
    writeFileSync(file, '{broken')
    expect(api.loadPluginData('wc')).toBeNull()
    expect(readFileSync(`${file}.bad`, 'utf8')).toBe('{broken')
  })
})

describe('requestUrl bodies', () => {
  const stream = (chunks: number[]): Response =>
    new Response(
      new ReadableStream({
        start(c) {
          for (const n of chunks) c.enqueue(new Uint8Array(n))
          c.close()
        }
      })
    )

  it('reads a body without a declared size, up to the limit', async () => {
    expect((await api.readLimited(stream([3, 4]), 10)).byteLength).toBe(7)
    await expect(api.readLimited(stream([6, 6]), 10)).rejects.toThrow('too large')
  })

  it('gives up at once on a declared size over the limit', async () => {
    const res = new Response('x'.repeat(20), { headers: { 'content-length': '20' } })
    await expect(api.readLimited(res, 10)).rejects.toThrow('too large')
  })
})
