import type { CellValue, ColumnType, ListStyle, TabType } from './ipc'

// The plugin API (spec §15, plan M12): what a plugin sees as `this.app`, also passed to
// `onload(ra)`. Version 1. Within one apiVersion things are only added; a change bumps it.
// M12d turns this file into the @review-assistant/plugin-api type package.
//
// Read-only by design (CLAUDE.md): nothing here changes rows or columns. Every
// `register…`/`add…` is undone when the plugin is disabled, so plugins rarely need to
// clean up themselves; each also returns a function that undoes it earlier.

export type Dispose = () => void

// ---- The open review, read only (the same information as the Claude Desktop tools)

export type PluginColumn = {
  readonly id: number
  readonly label: string
  readonly type: ColumnType
  // Dropdown options or checklist items; values hold their ids, `text` their labels.
  readonly choices?: readonly { readonly id: string; readonly label: string }[]
  readonly min?: number // number columns
  readonly max?: number
  readonly listStyle?: ListStyle // list columns
}

export type PluginTab = {
  readonly id: number // 1 = Main, which holds every row
  readonly label: string
  readonly type: TabType
  readonly rowCount: number
}

export type PluginRow = {
  readonly id: number
  readonly checked: boolean
  // Readable text by column label, as exported (a dropdown's label, "TRUE", "a; b").
  readonly text: Readonly<Record<string, string>>
  // Stored values by column id (a dropdown's option id, a checklist's ticked item ids).
  readonly values: Readonly<Record<string, CellValue>>
}

// shown: the tab's rows as on screen (its filters, search and sort) · checked: the tab's
// checked rows, in main-table order · all: every row of the tab, in main-table order.
export type RowScope = 'shown' | 'checked' | 'all'

export type ReviewReader = {
  isOpen(): boolean
  fileName(): string | null // e.g. "Pacing.review"
  getColumns(): PluginColumn[] // in display order
  getTabs(): PluginTab[] // in display order, Main first
  getActiveTab(): PluginTab | null
  // tab: a tab id (default: the active tab) · scope: default 'all'.
  getRows(options?: { tab?: number; scope?: RowScope }): PluginRow[]
  getRow(id: number): PluginRow | null
}

// ---- Events

export type PluginEvents = {
  fileOpened: { name: string }
  fileClosed: Record<string, never>
  tabChanged: { tabId: number } // another tab became active
  tabsChanged: Record<string, never> // tabs added, removed, renamed, reordered, rows added/removed
  viewChanged: { tabId: number } // a tab's filters, search or sort: its shown rows may differ
  rowsChanged: { rowIds: number[] } // rows added, edited or deleted
  columnsChanged: Record<string, never>
  checksChanged: { rowIds: number[] }
  themeChanged: { dark: boolean }
  languageChanged: { language: string }
}
export type PluginEventName = keyof PluginEvents
export const PLUGIN_EVENTS: readonly PluginEventName[] = [
  'fileOpened',
  'fileClosed',
  'tabChanged',
  'tabsChanged',
  'viewChanged',
  'rowsChanged',
  'columnsChanged',
  'checksChanged',
  'themeChanged',
  'languageChanged'
]

// ---- Commands (the Plugins menu; hotkeys set in Preferences)

export type PluginCommand = {
  id: string // unique within the plugin
  name: string
  // A suggested hotkey, e.g. "CmdOrCtrl+Alt+W". Used only while no other hotkey has it;
  // the user can change or remove it in Preferences.
  hotkey?: string
  run(): void | Promise<void>
}

// ---- UI

export type RowMenuContext = {
  rowId: number // the row right-clicked
  tabId: number
  checkedRowIds: number[] // every checked row in the file, in main-table order
}

export type RowMenuItem = {
  id: string
  title: string
  run(context: RowMenuContext): void | Promise<void>
}

export type PanelSpec = {
  id: string
  title: string
  // The panel was shown (opened, or its tab became active) / hidden. `el` is the panel's
  // own element, kept while the plugin runs.
  onOpen(el: HTMLElement, tabId: number): void
  onClose?(el: HTMLElement): void
}

// A right-hand panel; each tab remembers whether it's open (like the assistant panel).
export type PanelHandle = {
  readonly el: HTMLElement
  open(): void // in the active tab
  close(): void
  toggle(): void
  isOpen(): boolean // in the active tab
  dispose: Dispose
}

export type ConfirmOptions = {
  title: string
  message?: string
  confirmText?: string // default "OK"
  cancelText?: string // default "Cancel"
}

export type PluginUi = {
  notice(text: string): void // a short message in the status bar
  confirm(options: ConfirmOptions): Promise<boolean>
  addRowMenuItem(item: RowMenuItem): Dispose
  addStatusBarItem(): { el: HTMLElement; dispose: Dispose }
  addPanel(panel: PanelSpec): PanelHandle
}

export type SettingsSection = {
  // Shown under the plugin's name in Settings > Plugins while that dialog is open.
  // May return a clean-up, run when the dialog closes.
  render(el: HTMLElement): void | (() => void)
}

// ---- The whole object

export type PluginApp = {
  readonly apiVersion: number
  readonly appVersion: string
  readonly app: {
    language(): string // the UI language: 'en', 'de', 'fr' or 'es'
    isDark(): boolean
  }
  readonly review: ReviewReader
  readonly events: {
    on<K extends PluginEventName>(name: K, listener: (payload: PluginEvents[K]) => void): Dispose
  }
  readonly commands: { register(command: PluginCommand): Dispose }
  readonly ui: PluginUi
  readonly settings: { addSection(section: SettingsSection): Dispose }
}

export type PluginManifest = {
  readonly id: string
  readonly name: string
  readonly version: string
}

// Ids a plugin gives its commands, panels and menu items.
export const CONTRIBUTION_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/

// A plugin command's key in Settings.pluginHotkeys: "<plugin id>:<command id>".
export const commandKey = (pluginId: string, commandId: string): string =>
  `${pluginId}:${commandId}`
