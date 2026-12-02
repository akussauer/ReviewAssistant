import { displayText } from '../../../shared/conversion'
import { MAIN_TAB_ID, type CellValue, type Column, type Row, type Tab } from '../../../shared/ipc'
import type {
  PluginColumn,
  PluginEventName,
  PluginEvents,
  PluginRow,
  PluginTab,
  RowScope
} from '../../../shared/pluginApi'
import { visibleRowIds } from '../lib/filter'
import { sortRowIds } from '../lib/sort'
import { tabRowIds, type ReviewState } from '../store/review'

// The open review as plugins read it (spec §15): fresh, frozen copies, so a plugin can't
// change the app's state by editing what it was given. Pure functions, for the tests.

type ReviewData = Pick<
  ReviewState,
  'columns' | 'rowsById' | 'rowOrder' | 'tabs' | 'activeTabId' | 'keptRowIds'
>

const freeze = <T>(value: T): T => Object.freeze(value)

export function toPluginColumn(c: Column): PluginColumn {
  return freeze({
    id: c.id,
    label: c.label,
    type: c.type,
    ...(c.options.choices && {
      choices: freeze(c.options.choices.map((o) => freeze({ id: o.id, label: o.label })))
    }),
    ...(c.options.min !== undefined && { min: c.options.min }),
    ...(c.options.max !== undefined && { max: c.options.max }),
    ...(c.type === 'list' && { listStyle: c.options.style ?? 'bullets' })
  })
}

const copyValue = (v: CellValue | undefined): CellValue =>
  Array.isArray(v) ? freeze([...v]) : (v ?? null)

export function toPluginRow(row: Row, columns: Column[]): PluginRow {
  const text: Record<string, string> = {}
  const values: Record<string, CellValue> = {}
  for (const c of columns) {
    const v = row.data[String(c.id)]
    text[c.label] = displayText(c, v)
    values[String(c.id)] = copyValue(v)
  }
  return freeze({ id: row.id, checked: row.checked, text: freeze(text), values: freeze(values) })
}

export function toPluginTab(tab: Tab, s: Pick<ReviewData, 'rowOrder'>): PluginTab {
  const rowCount = tab.id === MAIN_TAB_ID ? s.rowOrder.length : tab.rowIds.length
  return freeze({ id: tab.id, label: tab.label, type: tab.type, rowCount })
}

// A tab's row ids in the given scope (see RowScope). Unknown tab: none.
export function scopedRowIds(s: ReviewData, tabId: number, scope: RowScope): number[] {
  const tab = s.tabs.find((t) => t.id === tabId)
  if (!tab) return []
  const all = tabRowIds(s, tabId)
  if (scope === 'all') return all
  if (scope === 'checked') return all.filter((id) => s.rowsById[id]?.checked)
  // As the table shows them (useTabRows); rows just added stay only in the active tab.
  const kept = new Set(tabId === s.activeTabId ? s.keptRowIds : [])
  const shown = visibleRowIds(all, s.rowsById, s.columns, tab.view, kept)
  const sort = tab.view.sort
  const column = sort ? s.columns.find((c) => c.id === sort.columnId) : undefined
  return column ? sortRowIds(shown, s.rowsById, column, sort!.desc) : shown
}

// ---- Events from a store change (one file; opening/closing files is the runtime's job)

export type ReviewEvent = {
  [K in PluginEventName]: { name: K; payload: PluginEvents[K] }
}[PluginEventName]

const sameIds = (a: number[], b: number[]): boolean =>
  a.length === b.length && a.every((id, i) => id === b[i])

const sameTabs = (a: Tab[], b: Tab[]): boolean =>
  a.length === b.length &&
  a.every(
    (t, i) =>
      t.id === b[i].id &&
      t.label === b[i].label &&
      t.type === b[i].type &&
      sameIds(t.rowIds, b[i].rowIds)
  )

const viewKey = (t: Tab): string =>
  JSON.stringify([t.view.sort ?? null, t.view.search ?? '', t.view.filters ?? {}])

export function reviewEvents(prev: ReviewData, next: ReviewData): ReviewEvent[] {
  const events: ReviewEvent[] = []
  if (prev.columns !== next.columns) {
    const ids = (cs: Column[]): string => JSON.stringify(cs.map((c) => [c.id, c.label, c.type]))
    const opts = (cs: Column[]): string => JSON.stringify(cs.map((c) => c.options.choices ?? null))
    if (ids(prev.columns) !== ids(next.columns) || opts(prev.columns) !== opts(next.columns))
      events.push({ name: 'columnsChanged', payload: {} })
  }
  if (prev.rowsById !== next.rowsById || prev.rowOrder !== next.rowOrder) {
    const changed: number[] = []
    const checks: number[] = []
    for (const id of next.rowOrder) {
      const a = prev.rowsById[id]
      const b = next.rowsById[id]
      if (!b) continue
      // After a column change the store reloads every row as new objects: compare contents.
      if (!a || (a.data !== b.data && JSON.stringify(a.data) !== JSON.stringify(b.data)))
        changed.push(id)
      if (a && a.checked !== b.checked) checks.push(id)
    }
    const kept = new Set(next.rowOrder)
    for (const id of prev.rowOrder) if (!kept.has(id)) changed.push(id)
    if (changed.length) events.push({ name: 'rowsChanged', payload: { rowIds: changed } })
    if (checks.length) events.push({ name: 'checksChanged', payload: { rowIds: checks } })
  }
  // Main holds every row, so a row added or deleted changes it too.
  const mainCount = prev.rowOrder.length !== next.rowOrder.length
  if (mainCount || prev.tabs !== next.tabs) {
    if (mainCount || !sameTabs(prev.tabs, next.tabs))
      events.push({ name: 'tabsChanged', payload: {} })
    const before = new Map(prev.tabs.map((t) => [t.id, viewKey(t)]))
    for (const t of next.tabs)
      if (before.has(t.id) && before.get(t.id) !== viewKey(t))
        events.push({ name: 'viewChanged', payload: { tabId: t.id } })
  }
  if (prev.activeTabId !== next.activeTabId)
    events.push({ name: 'tabChanged', payload: { tabId: next.activeTabId } })
  return events
}
