import { describe, expect, it } from 'vitest'
import type { Column, Row, Tab } from '../../../shared/ipc'
import { reviewEvents, scopedRowIds, toPluginColumn, toPluginRow } from './reviewData'

// The open review as plugins read it, and the events a store change means (spec §15).

const columns: Column[] = [
  { id: 1, label: 'Title', type: 'text', options: {}, width: 150, position: 0 },
  {
    id: 2,
    label: 'Design',
    type: 'dropdown',
    options: { choices: [{ id: 'a', label: 'RCT' }] },
    width: 150,
    position: 1
  },
  { id: 3, label: 'Year', type: 'number', options: { min: 1900 }, width: 80, position: 2 }
]
const row = (id: number, title: string, year: number, checked = false): Row => ({
  id,
  data: { '1': title, '2': 'a', '3': year },
  position: id,
  height: 80,
  checked
})
const tab = (id: number, rowIds: number[], view: Tab['view'] = {}): Tab => ({
  id,
  label: id === 1 ? 'Main' : `Tab ${id}`,
  type: id === 1 ? 'main' : 'review',
  position: id,
  assistantEnabled: false,
  assistantWidth: null,
  assistantModel: null,
  view,
  rowIds
})

const rows = [row(1, 'Beta', 2010), row(2, 'Alpha', 2020, true), row(3, 'Gamma', 2015)]
type Data = Parameters<typeof reviewEvents>[0]
const state = (over: Partial<Data> = {}): Data => ({
  columns,
  rowsById: Object.fromEntries(rows.map((r) => [r.id, r])),
  rowOrder: [1, 2, 3],
  tabs: [tab(1, []), tab(2, [1, 3])],
  activeTabId: 1,
  keptRowIds: [],
  ...over
})

describe('plugin copies', () => {
  it('gives readable text by label and stored values by id, frozen', () => {
    const r = toPluginRow(rows[1], columns)
    expect(r).toEqual({
      id: 2,
      checked: true,
      text: { Title: 'Alpha', Design: 'RCT', Year: '2020' },
      values: { '1': 'Alpha', '2': 'a', '3': 2020 }
    })
    expect(Object.isFrozen(r) && Object.isFrozen(r.text) && Object.isFrozen(r.values)).toBe(true)
  })

  it('describes columns without exposing the app’s objects', () => {
    const c = toPluginColumn(columns[1])
    expect(c).toEqual({
      id: 2,
      label: 'Design',
      type: 'dropdown',
      choices: [{ id: 'a', label: 'RCT' }]
    })
    expect(c.choices).not.toBe(columns[1].options.choices)
    expect(toPluginColumn(columns[2])).toMatchObject({ min: 1900 })
  })
})

describe('scopedRowIds', () => {
  it('gives all, checked or shown rows of a tab', () => {
    const s = state()
    expect(scopedRowIds(s, 1, 'all')).toEqual([1, 2, 3])
    expect(scopedRowIds(s, 1, 'checked')).toEqual([2])
    expect(scopedRowIds(s, 2, 'all')).toEqual([1, 3])
    expect(scopedRowIds(s, 9, 'all')).toEqual([])
  })

  it('applies the tab’s search and sort for "shown"', () => {
    const s = state({
      tabs: [tab(1, [], { search: 'a', sort: { columnId: 3, desc: true } }), tab(2, [1, 3])]
    })
    // "a" is in every title; sorted by year, newest first.
    expect(scopedRowIds(s, 1, 'shown')).toEqual([2, 3, 1])
    const filtered = state({ tabs: [tab(1, [], { search: 'gamma' })] })
    expect(scopedRowIds(filtered, 1, 'shown')).toEqual([3])
  })
})

describe('reviewEvents', () => {
  it('tells edits, checks, tabs, views and the active tab apart', () => {
    const before = state()
    const edited = { ...rows[0], data: { ...rows[0].data, '1': 'Beta 2' } }
    const checked = { ...rows[2], checked: true }
    const after = state({
      rowsById: { 1: edited, 2: rows[1], 3: checked },
      tabs: [tab(1, [], { search: 'x' }), tab(2, [1])],
      activeTabId: 2
    })
    expect(reviewEvents(before, after)).toEqual([
      { name: 'rowsChanged', payload: { rowIds: [1] } },
      { name: 'checksChanged', payload: { rowIds: [3] } },
      { name: 'tabsChanged', payload: {} },
      { name: 'viewChanged', payload: { tabId: 1 } },
      { name: 'tabChanged', payload: { tabId: 2 } }
    ])
  })

  it('counts added and deleted rows as changed', () => {
    const before = state()
    const added = row(4, 'Delta', 2001)
    const after = state({
      rowsById: { 1: rows[0], 2: rows[1], 4: added },
      rowOrder: [1, 2, 4]
    })
    expect(reviewEvents(before, after)).toEqual([
      { name: 'rowsChanged', payload: { rowIds: [4, 3] } }
    ])
  })

  it('ignores changes plugins can’t see (a row height, a column width)', () => {
    const before = state()
    const after = state({
      rowsById: { ...before.rowsById, 1: { ...rows[0], height: 120 } },
      columns: columns.map((c) => (c.id === 1 ? { ...c, width: 300 } : c))
    })
    expect(reviewEvents(before, after)).toEqual([])
    const renamed = state({ columns: columns.map((c) => (c.id === 1 ? { ...c, label: 'T' } : c)) })
    expect(reviewEvents(before, renamed)).toEqual([{ name: 'columnsChanged', payload: {} }])
  })

  it('doesn’t call reloaded but unchanged rows changed', () => {
    const before = state()
    const reloaded = Object.fromEntries(rows.map((r) => [r.id, { ...r, data: { ...r.data } }]))
    expect(reviewEvents(before, state({ rowsById: reloaded }))).toEqual([])
  })

  it('counts a row added to Main as a tabs change', () => {
    const before = state()
    const after = state({
      rowsById: { ...before.rowsById, 4: row(4, 'Delta', 2001) },
      rowOrder: [1, 2, 3, 4]
    })
    expect(reviewEvents(before, after).map((e) => e.name)).toEqual(['rowsChanged', 'tabsChanged'])
  })
})
