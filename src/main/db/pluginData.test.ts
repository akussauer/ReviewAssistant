import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { runMigrations } from './migrations'
import {
  deletePluginValue,
  getPluginValue,
  MAX_VALUE_CHARS,
  pluginKeys,
  setPluginValue
} from './pluginData'

// ra.fileStorage's table (migration 4, spec §15).

const db = (): Database.Database => {
  const d = new Database(':memory:')
  runMigrations(d)
  return d
}

describe('plugin data in the review file', () => {
  it('keeps JSON values per plugin and key', () => {
    const d = db()
    setPluginValue(d, 'wc', 'counts', { a: [1, 2] })
    setPluginValue(d, 'wc', 'last', 'x')
    setPluginValue(d, 'other', 'counts', 3)
    setPluginValue(d, 'wc', 'last', 'y') // replaces
    expect(getPluginValue(d, 'wc', 'counts')).toEqual({ a: [1, 2] })
    expect(getPluginValue(d, 'wc', 'last')).toBe('y')
    expect(getPluginValue(d, 'wc', 'missing')).toBeUndefined()
    expect(pluginKeys(d, 'wc')).toEqual(['counts', 'last'])
    deletePluginValue(d, 'wc', 'counts')
    expect(pluginKeys(d, 'wc')).toEqual(['last'])
    expect(pluginKeys(d, 'other')).toEqual(['counts'])
  })

  it('refuses what isn’t JSON or is too large', () => {
    const d = db()
    expect(() => setPluginValue(d, 'wc', 'k', undefined)).toThrow('JSON')
    expect(() => setPluginValue(d, 'wc', 'k', 'x'.repeat(MAX_VALUE_CHARS))).toThrow('too large')
  })

  it('treats a damaged value as missing', () => {
    const d = db()
    d.prepare("INSERT INTO plugin_data VALUES ('wc', 'k', '{oops')").run()
    expect(getPluginValue(d, 'wc', 'k')).toBeUndefined()
  })
})
