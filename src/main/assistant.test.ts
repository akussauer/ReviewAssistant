import { rmSync } from 'fs'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type AssistantSettings, type PluginProviderInput } from '../shared/ipc'

// The assistant's main side (spec §10, §15) with Electron and the open review stood in:
// which key goes where, and what the status says about a plugin's provider.

const h = vi.hoisted(() => ({
  userData: '',
  assistant: {} as AssistantSettings,
  modelCache: null as unknown,
  fetch: vi.fn()
}))

vi.mock('electron', async () => {
  const fs = await import('fs')
  const os = await import('os')
  const path = await import('path')
  h.userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ra-assistant-'))
  return {
    app: { getPath: () => h.userData },
    // Reverses the text: stands in for the OS's encryption.
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (t: string) => Buffer.from([...t].reverse().join('')),
      decryptString: (b: Buffer) => [...b.toString()].reverse().join('')
    }
  }
})
vi.mock('./dialogs', () => ({ dialog: {} }))
vi.mock('./log', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('./review', () => ({
  config: {
    get: () => ({ assistant: h.assistant, modelCache: h.modelCache }),
    update: (patch: { modelCache?: unknown }) => {
      if ('modelCache' in patch) h.modelCache = patch.modelCache
    }
  },
  currentFile: () => null,
  getDb: () => {
    throw new Error('no file')
  },
  liveWindow: () => null,
  onReviewClose: () => {}
}))

vi.stubGlobal('fetch', h.fetch)
const assistant = await import('./assistant')
const { setPluginProviders } = await import('./llm/registry')

const ok = (): Response => new Response(JSON.stringify({ data: [] }), { status: 200 })
const deepseek = (baseUrl = 'https://api.deepseek.com/v1'): PluginProviderInput => ({
  id: 'deepseek',
  name: 'DeepSeek',
  baseUrl
})
const plugin = { id: 'ds', name: 'DeepSeek' }

beforeEach(() => {
  h.assistant = { ...DEFAULT_SETTINGS.assistant, provider: 'ds/deepseek', baseUrl: '' }
  h.modelCache = null
  h.fetch.mockReset().mockImplementation(async () => ok())
  setPluginProviders(plugin, [])
})
afterAll(() => rmSync(h.userData, { recursive: true, force: true }))

const urls = (): string[] => h.fetch.mock.calls.map((c) => String(c[0]))
const auth = (i: number): string | undefined =>
  (h.fetch.mock.calls[i][1] as RequestInit).headers?.['Authorization' as never]

describe('a plugin’s provider in the assistant', () => {
  it('is unavailable while its plugin is off, and checked again when it’s back', async () => {
    expect((await assistant.recheck()).reason).toContain('isn’t available')
    setPluginProviders(plugin, [deepseek()]) // triggers a check by itself
    await vi.waitFor(() => expect(assistant.assistantStatus().reason).toMatch(/No API key/))
    expect(h.fetch).not.toHaveBeenCalled() // no key: nothing is sent
  })

  it('sends its saved key only to the address it was saved for', async () => {
    setPluginProviders(plugin, [deepseek()])
    assistant.setKey('ds/deepseek', 'sk-ds')
    await vi.waitFor(() => expect(assistant.assistantStatus().state).toBe('ok'))
    expect(urls()[0]).toBe('https://api.deepseek.com/v1/models')
    expect(auth(0)).toBe('Bearer sk-ds')

    // An update points the provider somewhere else: the key stays, but isn't sent there.
    h.fetch.mockClear()
    setPluginProviders(plugin, [deepseek('https://elsewhere.example/v1')])
    await vi.waitFor(() =>
      expect(assistant.assistantStatus().reason).toMatch(/address has changed/)
    )
    expect(h.fetch).not.toHaveBeenCalled()
    expect(assistant.hasKey('ds/deepseek')).toBe(true)
  })

  it('can’t be given a key while its plugin is off', () => {
    expect(() => assistant.setKey('ds/deepseek', 'sk')).toThrow('isn’t available')
  })
})

describe('Test in Preferences', () => {
  it('uses the saved key only for the saved provider, ignoring a leftover address', async () => {
    h.assistant = { ...h.assistant, provider: 'openrouter', baseUrl: 'https://leftover.example' }
    assistant.setKey('openrouter', 'sk-or')
    await assistant.recheck() // the check and the model fetch after it, finished
    h.fetch.mockClear()
    // OpenRouter's address is fixed, so the leftover one doesn't count.
    expect((await assistant.testConnection({ provider: 'openrouter', baseUrl: '' })).ok).toBe(true)
    expect(auth(0)).toBe('Bearer sk-or')
    // Another provider never gets it.
    const other = await assistant.testConnection({ provider: 'openai', baseUrl: 'https://x.org' })
    expect(other.ok).toBe(false)
    expect(h.fetch).toHaveBeenCalledTimes(1)
  })
})

describe('the model cache', () => {
  it('adds the plugin’s current model details when read', async () => {
    setPluginProviders(plugin, [deepseek()])
    assistant.setKey('ds/deepseek', 'sk-ds')
    h.fetch.mockImplementation(
      async () => new Response(JSON.stringify({ data: [{ id: 'deepseek-chat' }] }), { status: 200 })
    )
    await assistant.refreshModels({ provider: 'ds/deepseek', baseUrl: '' })
    expect(assistant.cachedModels()[0].priceIn).toBeNull()
    // The plugin updates its prices: they apply without fetching again.
    setPluginProviders(plugin, [{ ...deepseek(), models: [{ id: 'deepseek-chat', priceIn: 1 }] }])
    expect(assistant.cachedModels()[0].priceIn).toBe(1e-6)
  })
})
