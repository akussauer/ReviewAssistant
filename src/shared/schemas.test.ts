import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from './ipc'
import { SettingsSchema, TabUpdateSchema } from './schemas'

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
