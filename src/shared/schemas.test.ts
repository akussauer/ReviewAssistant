import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from './ipc'
import {
  PluginAiRequestSchema,
  PluginPathSchema,
  PluginRequestSchema,
  ProviderSchema,
  SendInputSchema,
  SettingsSchema,
  TabUpdateSchema
} from './schemas'

describe('TabUpdateSchema view', () => {
  it('keeps unknown view keys, so newer settings survive', () => {
    const parsed = TabUpdateSchema.parse({ id: 2, view: { sort: null, search: 'x' } })
    expect(parsed.view).toEqual({ sort: null, search: 'x' })
  })

  it('accepts search and filters, and rejects malformed ones', () => {
    const view = { search: 'pacing', filters: { '3': '>2015' } }
    expect(TabUpdateSchema.parse({ id: 2, view }).view).toEqual(view)
    expect(() => TabUpdateSchema.parse({ id: 2, view: { filters: { '3': 2015 } } })).toThrow()
    expect(() => TabUpdateSchema.parse({ id: 2, view: { search: 'x'.repeat(2001) } })).toThrow()
  })

  it('rejects a malformed sort', () => {
    expect(() => TabUpdateSchema.parse({ id: 2, view: { sort: { columnId: 'a' } } })).toThrow()
  })
})

describe('SettingsSchema plugin hotkeys', () => {
  const withKeys = (pluginHotkeys: Record<string, string>): boolean =>
    SettingsSchema.safeParse({ ...DEFAULT_SETTINGS, pluginHotkeys }).success

  it('takes hotkeys, or none, for plugin commands', () => {
    expect(withKeys({ 'wc:count': 'CmdOrCtrl+Alt+W', 'wc:other': '' })).toBe(true)
  })
  it('refuses clashes, bad keys and bad command keys', () => {
    expect(withKeys({ 'a:x': 'CmdOrCtrl+Alt+W', 'b:y': 'CmdOrCtrl+Alt+W' })).toBe(false)
    expect(withKeys({ 'a:x': 'CmdOrCtrl+N' })).toBe(false) // New row
    expect(withKeys({ 'a:x': 'W' })).toBe(false)
    expect(withKeys({ 'A B:x': 'CmdOrCtrl+Alt+W' })).toBe(false)
  })
  it('keeps a tab’s plugin panel in its view', () => {
    const parsed = TabUpdateSchema.parse({
      id: 2,
      view: { pluginPanel: 'wc/words', pluginPanelWidth: 320 }
    })
    expect(parsed.view).toEqual({ pluginPanel: 'wc/words', pluginPanelWidth: 320 })
  })
})

describe('plugin API inputs', () => {
  const path = (p: string): boolean => PluginPathSchema.safeParse({ id: 'wc', path: p }).success
  it('takes absolute paths only', () => {
    expect(path('C:\\Users\\me\\a.txt')).toBe(true)
    expect(path('D:/data/a.txt')).toBe(true)
    expect(path('\\\\server\\share\\a.txt')).toBe(true)
    expect(path('/home/me/a.txt')).toBe(true)
    expect(path('a.txt')).toBe(false)
    expect(path('..\\a.txt')).toBe(false)
  })
  it('takes http(s) requests only, with text or bytes', () => {
    const req = (input: object): boolean =>
      PluginRequestSchema.safeParse({ id: 'wc', input }).success
    expect(req({ url: 'https://api.example.org/x', method: 'post', body: 'hi' })).toBe(true)
    expect(req({ url: 'https://x.org', body: new Uint8Array([1]) })).toBe(true)
    expect(req({ url: 'file:///C:/secret.txt' })).toBe(false)
    expect(req({ url: 'https://x.org', method: 'GET /evil' })).toBe(false)
  })
})

describe('ProviderSchema', () => {
  it('takes the built-in providers and plugins’ "<plugin>/<provider>"', () => {
    const ok = (id: string): boolean => ProviderSchema.safeParse(id).success
    expect(['openrouter', 'ollama', 'deepseek/deepseek', 'my-plugin/v2.chat'].every(ok)).toBe(true)
    expect(['openrouterx', 'deepseek', 'Deep/x', 'a/b/c', '../x', 'ds/'].some(ok)).toBe(false)
  })
})

describe('PluginAiRequestSchema', () => {
  const ok = (r: object): boolean => PluginAiRequestSchema.safeParse(r).success
  it('needs a user message, and keeps requests within reason', () => {
    expect(ok({ messages: [{ role: 'user', content: 'Hi' }], model: 'a' })).toBe(true)
    expect(ok({ messages: [{ role: 'system', content: 'Only instructions' }] })).toBe(false)
    expect(ok({ messages: [] })).toBe(false)
    const big = { role: 'user', content: 'x'.repeat(5_000_000) }
    expect(ok({ messages: [big, big, big] })).toBe(false) // over 10 million characters
  })
})

describe('skills in messages and tab views', () => {
  const send = {
    tabId: 1,
    text: 'Hi',
    rowIds: null,
    fileIds: [],
    model: 'm',
    generation: 1
  }
  const skill = { name: 'Methods critic', plugin: 'Abstract summary', prompt: 'Be strict.' }
  const ok = (s: object): boolean => SendInputSchema.safeParse({ ...send, skill: s }).success
  it('takes a skill within its limits', () => {
    expect(ok(skill)).toBe(true)
    expect(ok({ ...skill, prompt: 'x'.repeat(20_001) })).toBe(false)
    expect(ok({ ...skill, name: ' ' })).toBe(false)
    expect(ok({ ...skill, name: 'x'.repeat(61) })).toBe(false)
  })
  it('keeps a tab’s chosen skill in its view', () => {
    const view = (v: object): boolean => TabUpdateSchema.safeParse({ id: 1, view: v }).success
    expect(view({ skill: 'sum/critic', skillName: 'Methods critic' })).toBe(true)
    expect(view({ skill: null, skillName: null })).toBe(true)
    expect(view({ skill: 'x'.repeat(201) })).toBe(false)
  })
})
