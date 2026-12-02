import { describe, expect, it, vi } from 'vitest'
import type { Api, PluginErrorReport, RunnablePlugin } from '../../../shared/ipc'
import { createPluginHost, pluginIdOf, type PluginHost } from './host'
import { Plugin, type PluginApp } from './Plugin'

// The page's plugin host with a fake `api` and a fake import(): main's list of runnable
// plugins is `want`, and each entry address maps to a module in `modules`.

const entry = (id: string): RunnablePlugin => ({
  id,
  folder: id,
  name: `Plugin ${id}`,
  version: '1.0.0',
  entry: `plugin://${id}/main.js`
})

type Setup = {
  host: PluginHost
  reports: PluginErrorReport[]
  imports: string[]
  modules: Record<string, unknown>
  want(...ids: string[]): Promise<void>
  setVersion(id: string, version: string): void
}

function setup(modules: Record<string, unknown>, onloadTimeout = 1000): Setup {
  let want: RunnablePlugin[] = []
  const versions: Record<string, string> = {}
  const asked: RunnablePlugin[][] = [] // main's list as it was when each sync was asked for
  const reports: PluginErrorReport[] = []
  const api = {
    plugins: {
      runnable: async () => asked.shift() ?? want,
      reportError: async (r: PluginErrorReport) => void reports.push(r)
    }
  } as unknown as Api
  const imports: string[] = []
  const host = createPluginHost({
    api,
    appVersion: async () => '2.1.0',
    importEntry: async (url) => {
      imports.push(url)
      const id = pluginIdOf(url)!
      if (!(id in modules)) throw new Error(`Failed to fetch ${url}`)
      return { default: modules[id] }
    },
    onloadTimeout
  })
  const listed = (id: string): RunnablePlugin => ({
    ...entry(id),
    version: versions[id] ?? '1.0.0'
  })
  return {
    host,
    reports,
    imports,
    modules,
    want: (...ids: string[]) => {
      want = ids.map(listed)
      asked.push(want)
      return host.sync()
    },
    setVersion: (id, version) => {
      versions[id] = version
      want = want.map((p) => listed(p.id))
    }
  }
}

describe('plugin host', () => {
  it('runs what main lists, handing each plugin the app and its manifest', async () => {
    const seen: Array<{ ra: PluginApp; id: string }> = []
    class A extends Plugin {
      onload(ra: PluginApp): void {
        seen.push({ ra, id: this.manifest.id })
      }
    }
    const t = setup({ a: A })
    await t.want('a')
    expect(t.host.store.getState().loaded).toEqual(['a'])
    expect(seen).toEqual([{ ra: { apiVersion: 1, appVersion: '2.1.0' }, id: 'a' }])
    await t.want('a') // already running: not loaded twice
    expect(t.imports).toHaveLength(1)
  })

  it('unloads a plugin main no longer lists, undoing what it registered', async () => {
    const order: string[] = []
    class A extends Plugin {
      onload(): void {
        this.register(() => order.push('cleanup 1'))
        this.register(() => order.push('cleanup 2'))
      }
      onunload(): void {
        order.push('onunload')
      }
    }
    const t = setup({ a: A })
    await t.want('a')
    await t.want()
    expect(order).toEqual(['onunload', 'cleanup 2', 'cleanup 1'])
    expect(t.host.store.getState().loaded).toEqual([])
  })

  it('removes registered DOM listeners on unload', async () => {
    const target = new EventTarget()
    const handler = vi.fn()
    class A extends Plugin {
      onload(): void {
        this.registerDomEvent(target as unknown as Document, 'ping', handler)
      }
    }
    const t = setup({ a: A })
    await t.want('a')
    target.dispatchEvent(new Event('ping'))
    await t.want()
    target.dispatchEvent(new Event('ping'))
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('reports a plugin that throws in onload, undoes it, and keeps the others', async () => {
    const cleanup = vi.fn()
    class Bad extends Plugin {
      onload(): void {
        this.register(cleanup)
        throw new Error('boom')
      }
    }
    class Good extends Plugin {}
    const t = setup({ bad: Bad, good: Good })
    await t.want('bad', 'good')
    expect(t.host.store.getState().loaded).toEqual(['good'])
    expect(cleanup).toHaveBeenCalledOnce()
    expect(t.reports).toMatchObject([{ id: 'bad', phase: 'onload' }])
    expect(t.reports[0].message).toContain('boom')
    expect(t.host.store.getState().errors.bad).toBe('Error: boom')

    await t.want('bad', 'good') // not retried while it stays enabled
    expect(t.imports.filter((u) => u.includes('//bad/'))).toHaveLength(1)
    await t.want('good') // disabled: the error goes, and it may be tried again
    expect(t.host.store.getState().errors).toEqual({})
    await t.want('bad', 'good')
    expect(t.imports.filter((u) => u.includes('//bad/'))).toHaveLength(2)
  })

  it('reports a module that fails to import or isn’t a Plugin', async () => {
    const t = setup({ plain: { not: 'a class' } })
    await t.want('missing', 'plain')
    expect(t.reports.map((r) => [r.id, r.phase])).toEqual([
      ['missing', 'load'],
      ['plain', 'load']
    ])
    expect(t.reports[1].message).toContain('extends Plugin')
    expect(t.host.store.getState().loaded).toEqual([])
  })

  it('reports an onload that never finishes, but keeps the plugin', async () => {
    class Slow extends Plugin {
      onload(): Promise<void> {
        return new Promise(() => {})
      }
    }
    const t = setup({ slow: Slow }, 10)
    await t.want('slow')
    expect(t.reports).toMatchObject([{ id: 'slow', phase: 'onload' }])
    expect(t.host.store.getState().loaded).toEqual(['slow'])
  })

  it('attributes later errors to the plugin in whose code they happened', async () => {
    class A extends Plugin {}
    const t = setup({ a: A })
    await t.want('a')
    const target = new EventTarget()
    const stop = t.host.watchRuntimeErrors(target as unknown as Window)
    const fire = (err: Error): void => {
      const event = Object.assign(new Event('error'), { error: err, message: err.message })
      target.dispatchEvent(event)
    }
    const fromPlugin = new Error('late')
    fromPlugin.stack = 'Error: late\n    at tick (plugin://a/main.js?load=1:3:9)'
    fire(fromPlugin)
    const fromApp = new Error('app bug')
    fromApp.stack = 'Error: app bug\n    at x (file:///out/renderer/index.js:1:1)'
    fire(fromApp)
    stop()
    fire(fromPlugin)
    expect(t.reports).toMatchObject([{ id: 'a', phase: 'runtime' }])
  })
})

describe('plugin host, edge cases', () => {
  it('tries a failed plugin again when a new version arrives', async () => {
    class Bad extends Plugin {
      onload(): void {
        throw new Error('v1 bug')
      }
    }
    const t = setup({ bad: Bad })
    await t.want('bad')
    await t.want('bad') // same version: not retried
    expect(t.imports).toHaveLength(1)
    // main now lists a fixed build
    const api = t.host as unknown as { sync(): Promise<void> }
    t.modules.bad = class Fixed extends Plugin {}
    t.setVersion('bad', '1.0.1')
    await api.sync()
    expect(t.imports).toHaveLength(2)
    expect(t.host.store.getState().loaded).toEqual(['bad'])
  })

  it('reports a plugin’s runtime errors at most once a second', async () => {
    class A extends Plugin {}
    const t = setup({ a: A })
    await t.want('a')
    const target = new EventTarget()
    t.host.watchRuntimeErrors(target as unknown as Window)
    const err = new Error('every frame')
    err.stack = 'Error: every frame\n    at f (plugin://a/main.js:1:1)'
    for (let i = 0; i < 50; i++)
      target.dispatchEvent(Object.assign(new Event('error'), { error: err, message: '' }))
    expect(t.reports).toHaveLength(1)
  })

  it('unloads a slow onload that fails after the time limit', async () => {
    let fail: (err: Error) => void = () => {}
    const cleanup = vi.fn()
    class Slow extends Plugin {
      onload(): Promise<void> {
        this.register(cleanup)
        return new Promise((_resolve, reject) => (fail = reject))
      }
    }
    const t = setup({ slow: Slow }, 10)
    await t.want('slow')
    fail(new Error('gave up'))
    await new Promise((r) => setTimeout(r, 0))
    expect(cleanup).toHaveBeenCalledOnce()
    expect(t.reports.map((r) => r.message.split('\n')[0])).toEqual([
      "Error: onload didn't finish within 0.01 s",
      'Error: gave up'
    ])
    expect(t.host.store.getState().loaded).toEqual([])
  })

  it('runs overlapping syncs one after another', async () => {
    const order: string[] = []
    class A extends Plugin {
      async onload(): Promise<void> {
        order.push('a start')
        await new Promise((r) => setTimeout(r, 5))
        order.push('a end')
      }
      onunload(): void {
        order.push('a unload')
      }
    }
    const t = setup({ a: A })
    const first = t.want('a')
    const second = t.want() // asked for while the first is still loading
    await Promise.all([first, second])
    expect(order).toEqual(['a start', 'a end', 'a unload'])
  })

  it('cuts a huge error to what main accepts', async () => {
    class Big extends Plugin {
      onload(): void {
        throw new Error('x'.repeat(50_000))
      }
    }
    const t = setup({ big: Big })
    await t.want('big')
    expect(t.reports[0].message.length).toBe(10_000)
  })
})

describe('pluginIdOf', () => {
  it('finds the plugin id in a stack or address', () => {
    expect(pluginIdOf('at f (plugin://word-count/lib/x.js:1:2)')).toBe('word-count')
    expect(pluginIdOf('file:///app/index.js')).toBeNull()
    expect(pluginIdOf(undefined)).toBeNull()
  })
})
