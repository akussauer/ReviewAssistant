import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PluginToolInput } from '../shared/ipc'

// Claude Desktop's share of the plugin tools (spec §15): only plugins switched on.
const state = vi.hoisted(() => ({ config: { pluginDesktopTools: [] as string[] } }))
vi.mock('./review', () => ({
  liveWindow: () => null,
  config: {
    get: () => state.config,
    update: (patch: Partial<typeof state.config>) => (state.config = { ...state.config, ...patch })
  }
}))

const {
  desktopListings,
  desktopTools,
  forgetDesktopTools,
  onDesktopToolsChanged,
  setDesktopTools,
  toolHost
} = await import('./pluginTools')

const tool = (name: string): PluginToolInput => ({
  name,
  description: `Does ${name}`,
  inputSchema: { type: 'object' }
})

describe('plugin tools for Claude Desktop', () => {
  beforeEach(() => {
    state.config = { pluginDesktopTools: [] }
    toolHost.clear()
    toolHost.setPluginTools({ id: 'abs', name: 'Abstract summary' }, [tool('summary')])
    toolHost.setPluginTools({ id: 'wc', name: 'Word count' }, [tool('count')])
  })

  it('offers none until a plugin is switched on, then only that plugin’s', () => {
    expect(desktopTools()).toEqual([])
    setDesktopTools('abs', true)
    expect(desktopTools().map((t) => t.name)).toEqual(['abs__summary'])
    expect(desktopListings()[0].description).toMatch(/^Does summary \(From .*“Abstract summary”/)
    setDesktopTools('abs', false)
    expect(desktopTools()).toEqual([])
  })

  it('keeps the switch while the plugin is off, and forgets it on delete', () => {
    setDesktopTools('abs', true)
    toolHost.dropPlugin('abs')
    expect(desktopTools()).toEqual([])
    expect(state.config.pluginDesktopTools).toEqual(['abs'])
    forgetDesktopTools('abs')
    expect(state.config.pluginDesktopTools).toEqual([])
  })

  it('tells listeners when a switch or a plugin’s tools change', () => {
    const cb = vi.fn()
    const stop = onDesktopToolsChanged(cb)
    setDesktopTools('wc', true)
    toolHost.dropPlugin('wc')
    expect(cb).toHaveBeenCalledTimes(2)
    stop()
    setDesktopTools('abs', true)
    expect(cb).toHaveBeenCalledTimes(2)
  })
})
