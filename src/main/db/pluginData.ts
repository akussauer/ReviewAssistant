import type { DB } from './types'

// ra.fileStorage (spec §15): plugin data kept inside the .review file, by plugin id and
// key. Values are stored as JSON text. Nothing here touches rows or columns.

export const MAX_VALUE_CHARS = 5_000_000

export function getPluginValue(db: DB, pluginId: string, key: string): unknown {
  const row = db
    .prepare('SELECT value FROM plugin_data WHERE plugin_id = ? AND key = ?')
    .get(pluginId, key) as { value: string } | undefined
  if (!row) return undefined
  try {
    return JSON.parse(row.value)
  } catch {
    return undefined // damaged by another tool: treated as missing
  }
}

export function setPluginValue(db: DB, pluginId: string, key: string, value: unknown): void {
  const text = JSON.stringify(value)
  if (text === undefined) throw new Error('The value must be JSON (text, number, list, object…)')
  if (text.length > MAX_VALUE_CHARS)
    throw new Error(
      `The value is too large (over ${MAX_VALUE_CHARS / 1_000_000} million characters)`
    )
  db.prepare(
    `INSERT INTO plugin_data (plugin_id, key, value) VALUES (?, ?, ?)
     ON CONFLICT (plugin_id, key) DO UPDATE SET value = excluded.value`
  ).run(pluginId, key, text)
}

export function deletePluginValue(db: DB, pluginId: string, key: string): void {
  db.prepare('DELETE FROM plugin_data WHERE plugin_id = ? AND key = ?').run(pluginId, key)
}

export function pluginKeys(db: DB, pluginId: string): string[] {
  return db
    .prepare('SELECT key FROM plugin_data WHERE plugin_id = ? ORDER BY key')
    .pluck()
    .all(pluginId) as string[]
}
