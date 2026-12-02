import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearPluginProviders,
  listProviders,
  onProvidersChanged,
  providerSpec,
  setPluginProviders
} from './registry'

// The list of AI providers (spec §10, §15): built-in ones, then plugins'.

const plugin = { id: 'ds', name: 'DeepSeek plugin' }
const deepseek = { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1' }

afterEach(() => setPluginProviders(plugin, []))

describe('the provider registry', () => {
  it('lists the built-in providers first, without main’s details', () => {
    const ids = listProviders().map((p) => p.id)
    expect(ids).toEqual(['openrouter', 'anthropic', 'openai', 'ollama'])
    expect(listProviders()[3]).toMatchObject({ needsKey: false, addressEditable: true })
    expect(listProviders()[0]).not.toHaveProperty('kind')
  })

  it('adds a plugin’s providers under "<plugin>/<provider>", and removes them again', () => {
    const changed = vi.fn()
    const off = onProvidersChanged(changed)
    setPluginProviders(plugin, [deepseek])
    expect(listProviders().at(-1)).toEqual({
      id: 'ds/deepseek',
      name: 'DeepSeek',
      needsKey: true,
      addressEditable: false,
      defaultBaseUrl: 'https://api.deepseek.com/v1',
      keyUrl: null,
      suggested: [],
      plugin
    })
    expect(providerSpec('ds/deepseek')?.kind).toBe('openai')
    setPluginProviders(plugin, [deepseek]) // the same again: no change to announce
    expect(changed).toHaveBeenCalledTimes(1)
    setPluginProviders(plugin, [])
    expect(providerSpec('ds/deepseek')).toBeUndefined()
    expect(changed).toHaveBeenCalledTimes(2)
    off()
  })

  it('drops every plugin’s providers when the page reloads', () => {
    setPluginProviders(plugin, [deepseek])
    setPluginProviders({ id: 'other', name: 'Other' }, [{ ...deepseek, id: 'x' }])
    clearPluginProviders()
    expect(listProviders().map((p) => p.id)).toEqual([
      'openrouter',
      'anthropic',
      'openai',
      'ollama'
    ])
  })
})
