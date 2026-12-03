import { describe, expect, it, vi } from 'vitest'
import type { PluginToolCall } from '../../shared/ipc'
import { createToolHost, MAX_RESULT_CHARS } from './tools'

// Plugins' assistant tools in main (spec §15): which exist, and running one in the page.

const plugin = { id: 'sum', name: 'Abstract summary' }
const tool = {
  name: 'summarize',
  title: 'Abstract summary',
  description: 'Summarises abstracts',
  inputSchema: { type: 'object' }
}

function setup(timeoutMs?: number): {
  host: ReturnType<typeof createToolHost>
  calls: PluginToolCall[]
  cancelled: string[]
} {
  const calls: PluginToolCall[] = []
  const cancelled: string[] = []
  const host = createToolHost({
    send: (c) => calls.push(c),
    cancel: (id) => cancelled.push(id),
    timeoutMs
  })
  host.setPluginTools(plugin, [tool])
  return { host, calls, cancelled }
}

describe('the tool host', () => {
  it('lists plugins’ tools under "<plugin>__<name>" and says when they change', () => {
    const { host } = setup()
    const changed = vi.fn()
    host.onChanged(changed)
    expect(host.list()).toEqual([{ ...tool, name: 'sum__summarize', plugin }])
    host.setPluginTools(plugin, [tool]) // the same: nothing to say
    host.dropPlugin('sum')
    expect(host.list()).toEqual([])
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('refuses a name another plugin’s tool already has', () => {
    const { host } = setup()
    // Plugin "sum__x" with tool "y", and plugin "sum" with tool "x__y": both "sum__x__y".
    host.setPluginTools({ id: 'sum__x', name: 'First' }, [{ ...tool, name: 'y' }])
    expect(() => host.setPluginTools(plugin, [tool, { ...tool, name: 'x__y' }])).toThrow(
      'already offered by First'
    )
  })

  it('runs a tool in the page and gives back its answer, cut to size', async () => {
    const { host, calls } = setup()
    const pending = host.run('sum__summarize', { rows: [1] }, new AbortController().signal)
    expect(calls).toEqual([
      { callId: expect.any(String), pluginId: 'sum', name: 'summarize', input: { rows: [1] } }
    ])
    host.result({ callId: calls[0].callId, ok: true, result: 'x'.repeat(MAX_RESULT_CHARS + 5) })
    expect((await pending).endsWith('[…cut short]')).toBe(true)
  })

  it('passes a tool’s failure on, and refuses unknown tools', async () => {
    const { host, calls } = setup()
    const pending = host.run('sum__summarize', {}, new AbortController().signal)
    host.result({ callId: calls[0].callId, ok: false, error: 'No abstract column' })
    await expect(pending).rejects.toThrow('No abstract column')
    await expect(host.run('sum__other', {}, new AbortController().signal)).rejects.toThrow(
      'no tool called'
    )
  })

  it('gives up after the time limit, and on stop, telling the page', async () => {
    const { host, calls, cancelled } = setup(20)
    await expect(host.run('sum__summarize', {}, new AbortController().signal)).rejects.toThrow(
      'longer than'
    )
    const stop = new AbortController()
    const pending = host.run('sum__summarize', {}, stop.signal)
    stop.abort()
    await expect(pending).rejects.toThrow('Stopped')
    expect(cancelled).toEqual([calls[0].callId, calls[1].callId])
    host.result({ callId: calls[1].callId, ok: true, result: 'late' }) // ignored
  })

  it('fails running calls when the plugin stops or the page reloads', async () => {
    const { host } = setup()
    const a = host.run('sum__summarize', {}, new AbortController().signal)
    host.dropPlugin('sum')
    await expect(a).rejects.toThrow('turned off')
    host.setPluginTools(plugin, [tool])
    const b = host.run('sum__summarize', {}, new AbortController().signal)
    host.clear()
    await expect(b).rejects.toThrow('reloaded')
    expect(host.list()).toEqual([])
  })
})
