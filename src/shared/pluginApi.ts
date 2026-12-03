import type {
  AiErrorCode,
  CellValue,
  ColumnType,
  ListStyle,
  PluginFsEntry,
  PluginAiMessage,
  PluginAiResult,
  PluginOpenDialogInput,
  PluginProviderInput,
  PluginProviderModel,
  PluginRequestInput,
  PluginToolInput,
  PluginSaveDialogInput,
  TabType
} from './ipc'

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
  // Just the ids, in the same order: cheaper, e.g. with a cache filled by getRow.
  getRowIds(options?: { tab?: number; scope?: RowScope }): number[]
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
  setTitle(title: string): void // e.g. when the app's language changes
  dispose: Dispose
}

export type ConfirmOptions = {
  title: string
  message?: string
  confirmText?: string // default "OK"
  cancelText?: string // default "Cancel"
}

export type { PluginFsEntry, PluginOpenDialogInput, PluginSaveDialogInput }

export type PluginUi = {
  notice(text: string): void // a short message in the status bar
  confirm(options: ConfirmOptions): Promise<boolean>
  addRowMenuItem(item: RowMenuItem): Dispose
  addStatusBarItem(): { el: HTMLElement; dispose: Dispose }
  addPanel(panel: PanelSpec): PanelHandle
  // The app's own file dialogs; null = cancelled.
  openDialog(options?: PluginOpenDialogInput): Promise<string[] | null>
  saveDialog(options?: PluginSaveDialogInput): Promise<string | null>
}

// ---- Storage, network, files (done by the app's main process)

// JSON values: text, numbers, true/false, null, lists and plain objects of them.
export type PluginStorage = {
  load(): Promise<unknown> // what save() last stored; null if nothing yet
  save(data: unknown): Promise<void> // <userData>/Plugins/<folder>/data.json, ≤ 10 million chars
}

// Kept inside the open .review file (so it travels with it), per plugin and key. Calls
// reject while no file is open, and a call started for a file closed meanwhile.
export type PluginFileStorage = {
  get(key: string): Promise<unknown> // undefined if not set
  set(key: string, value: unknown): Promise<void> // up to 5 million characters as JSON
  delete(key: string): Promise<void>
  keys(): Promise<string[]>
}

export type RequestUrlParam = PluginRequestInput & {
  contentType?: string // sets the content-type header
  throw?: boolean // default true: a status of 400 or more rejects
}
export type RequestUrlResponse = {
  readonly status: number
  readonly headers: Readonly<Record<string, string>> // names in lower case
  readonly bytes: Uint8Array
  readonly text: string // the body as UTF-8
  readonly json: unknown // the body parsed as JSON; throws if it isn't
}

// Files anywhere the user can reach, by absolute path (full access: spec §15).
export type PluginFs = {
  readText(path: string): Promise<string> // UTF-8
  readBytes(path: string): Promise<Uint8Array>
  writeText(path: string, text: string): Promise<void>
  writeBytes(path: string, bytes: Uint8Array): Promise<void> // not the open review file
  list(path: string): Promise<PluginFsEntry[]>
  exists(path: string): Promise<boolean>
  mkdir(path: string): Promise<void> // with any missing parent folders
}

// ---- AI (plan M12c)

export type { AiErrorCode, PluginProviderInput, PluginProviderModel, PluginToolInput }

export type AiMessage = PluginAiMessage
export type AiRequest = {
  messages?: AiMessage[] // the conversation; or, for a single question:
  prompt?: string // a user message (after `messages`, if both are given)
  system?: string // instructions, sent first
  // One of the models the user ticked in Preferences > Assistant; default: their default.
  model?: string
  signal?: AbortSignal // cancels the request, which then rejects with an AbortError
}
// What the reply cost is added to the plugin's total in Settings > Plugins.
export type AiResult = PluginAiResult

// What a tool's run gets besides its input: the review's reads only (tools are read-only),
// and a signal that aborts when the user stops the reply or the call takes too long.
export type ToolContext = { review: ReviewReader; signal: AbortSignal }

// A tool the assistant may use (spec §15). `inputSchema` is a JSON Schema for the input
// object the model sends; check the input yourself, since models get it wrong at times.
// `run` returns text, or anything JSON can hold (sent as JSON); a thrown error's message
// goes to the model, which can carry on. At most 120 s per call.
export type PluginTool = PluginToolInput & {
  run(input: unknown, context: ToolContext): unknown
}

// A skill: standing instructions the user can choose for a tab's chat in the assistant
// panel (e.g. "Critique the methods"). While chosen, it's sent with every message of that
// tab as instructions the user's own messages can override.
export type PluginSkill = {
  id: string // unique within the plugin
  name: string // shown in the panel's Skill list and on its chip
  description?: string // shown as the chip's tooltip
  prompt: string // the instructions, up to 20,000 characters
}

export type PluginAi = {
  // Asks the model the user chose in Preferences, with their key (which stays with the
  // app). When the app refuses, it rejects with an Error whose message is for the user
  // (translated) and whose `code` (AiErrorCode) is for the plugin, e.g. 'no-provider' when
  // none is set up: a plugin should work without one, as the app does with no API key.
  // The provider's own errors (e.g. a refused key) have no code. Cancelling rejects with
  // an error named 'AbortError'.
  complete(request: AiRequest): Promise<AiResult>
  // The same, with the reply's text passed to onText piece by piece as it arrives.
  stream(request: AiRequest, onText: (text: string) => void): Promise<AiResult>
  // Adds an AI provider to Preferences > Assistant, next to the built-in ones: a
  // description of an OpenAI-compatible API (address, models, prices). The app does the
  // talking, and the key the user saves for it stays with the app: no `ra` call hands it
  // to the plugin, and it's only sent to the address the provider had when it was saved.
  // Its id in the app's settings is "<plugin id>/<provider id>".
  registerProvider(provider: PluginProviderInput): Dispose
  // Offers the assistant a tool (where the provider supports tools; not with Ollama). It
  // runs when the model asks for it, and the reply shows that it was used. The model sees
  // it as "<plugin id>__<name>" (64 characters at most).
  registerTool(tool: PluginTool): Dispose
  // Offers a skill in the assistant panel. A tab that chose it keeps the choice while the
  // plugin is off (its chip says so), and uses it again when the plugin is back.
  registerSkill(skill: PluginSkill): Dispose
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
  readonly commands: {
    register(command: PluginCommand): Dispose
    // Renames a registered command in place (e.g. when the app's language changes); it
    // keeps its hotkey.
    setName(id: string, name: string): void
  }
  readonly ui: PluginUi
  readonly settings: { addSection(section: SettingsSection): Dispose }
  readonly storage: PluginStorage
  readonly fileStorage: PluginFileStorage
  // Network requests through the app, without the page's CORS limits (like Obsidian's).
  requestUrl(request: string | RequestUrlParam): Promise<RequestUrlResponse>
  readonly fs: PluginFs
  readonly ai: PluginAi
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
