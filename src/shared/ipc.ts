import type { ActiveLocale, UiLanguage } from './i18n/locales'

// The single source of truth for the renderer <-> main boundary.
// Channel names live here so main (ipcMain.handle) and preload (ipcRenderer.invoke)
// can't drift apart, and `Api` describes exactly what the renderer sees as `window.api`.

export const IPC = {
  // Requests (renderer -> main, answered with a value)
  fileCurrent: 'file:current',
  fileNew: 'file:new',
  fileOpen: 'file:open',
  fileOpenRecent: 'file:open-recent',
  fileRecent: 'file:recent',
  fileLoad: 'file:load',
  fileSaveAs: 'file:save-as',
  fileImportJson: 'file:import-json',
  fileExport: 'file:export',
  fileShowInFolder: 'file:show-in-folder',
  fileOpenRequested: 'file:open-requested',
  columnsCreate: 'columns:create',
  columnsUpdate: 'columns:update',
  columnsDelete: 'columns:delete',
  columnsReorder: 'columns:reorder',
  rowsCreate: 'rows:create',
  rowsUpdateCell: 'rows:update-cell',
  rowsSetHeight: 'rows:set-height',
  rowsSetChecked: 'rows:set-checked',
  rowsCheckAll: 'rows:check-all',
  rowsDelete: 'rows:delete',
  rowsTabUsage: 'rows:tab-usage',
  tabsCreate: 'tabs:create',
  tabsUpdate: 'tabs:update',
  tabsDelete: 'tabs:delete',
  tabsReorder: 'tabs:reorder',
  tabsAddRows: 'tabs:add-rows',
  tabsRemoveRows: 'tabs:remove-rows',
  tabsSetActive: 'tabs:set-active',
  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  settingsPreviewTheme: 'settings:preview-theme',
  settingsPreviewLanguage: 'settings:preview-language',
  i18nLocale: 'i18n:locale',
  themeIsDark: 'theme:is-dark',
  themesList: 'themes:list',
  themesActive: 'themes:active',
  themesSetActive: 'themes:set-active',
  themesAdd: 'themes:add',
  themesDelete: 'themes:delete',
  themesChooseVault: 'themes:choose-vault',
  themesClearVault: 'themes:clear-vault',
  themesOpenFolder: 'themes:open-folder',
  pluginsList: 'plugins:list',
  pluginsSetEnabled: 'plugins:set-enabled',
  pluginsDelete: 'plugins:delete',
  pluginsOpenFolder: 'plugins:open-folder',
  pluginsSetCommunity: 'plugins:set-community',
  pluginsEndRestricted: 'plugins:end-restricted',
  pluginsRunnable: 'plugins:runnable',
  pluginsReportError: 'plugins:report-error',
  pluginsResetAiUsage: 'plugins:reset-ai-usage',
  pluginsSetDesktopTools: 'plugins:set-desktop-tools',
  // The plugin API's main-side half (spec §15): only for plugins running now.
  pluginLoadData: 'plugin-api:load-data',
  pluginSaveData: 'plugin-api:save-data',
  pluginFileGet: 'plugin-api:file-get',
  pluginFileSet: 'plugin-api:file-set',
  pluginFileDelete: 'plugin-api:file-delete',
  pluginFileKeys: 'plugin-api:file-keys',
  pluginRequest: 'plugin-api:request',
  pluginFsRead: 'plugin-api:fs-read',
  pluginFsWrite: 'plugin-api:fs-write',
  pluginFsList: 'plugin-api:fs-list',
  pluginFsExists: 'plugin-api:fs-exists',
  pluginFsMkdir: 'plugin-api:fs-mkdir',
  pluginOpenDialog: 'plugin-api:open-dialog',
  pluginSaveDialog: 'plugin-api:save-dialog',
  pluginSetProviders: 'plugin-api:set-providers',
  pluginAiComplete: 'plugin-api:ai-complete',
  pluginAiCancel: 'plugin-api:ai-cancel',
  pluginSetTools: 'plugin-api:set-tools',
  pluginToolResult: 'plugin-api:tool-result',
  assistantStatus: 'assistant:status',
  assistantProviders: 'assistant:providers',
  assistantRecheck: 'assistant:recheck',
  assistantTest: 'assistant:test',
  assistantHasKey: 'assistant:has-key',
  assistantSetKey: 'assistant:set-key',
  assistantFetchModels: 'assistant:fetch-models',
  assistantModels: 'assistant:models',
  assistantMessages: 'assistant:messages',
  assistantClear: 'assistant:clear',
  assistantAttach: 'assistant:attach',
  assistantDetach: 'assistant:detach',
  assistantSend: 'assistant:send',
  assistantStop: 'assistant:stop',
  claudeDesktopStatus: 'claude-desktop:status',
  claudeDesktopSaveExtension: 'claude-desktop:save-extension',
  menuGet: 'menu:get',
  menuClick: 'menu:click',
  windowTitleBarColours: 'window:title-bar-colours',
  uiSearchBar: 'ui:search-bar',
  uiSetSearchBar: 'ui:set-search-bar',
  appInfo: 'app:info',
  appOpenFolder: 'app:open-folder',
  spellcheckLanguages: 'spellcheck:languages',
  uiTakeNotices: 'ui:take-notices',
  markdownState: 'markdown:state',
  markdownChooseFolder: 'markdown:choose-folder',
  markdownExport: 'markdown:export',
  devSeed: 'dev:seed', // only registered in development builds
  // Events (main -> renderer, pushed without a request)
  fileChanged: 'file:changed',
  fileOpenRequest: 'file:open-request', // a double-clicked file is waiting (plan M9)
  menuCommand: 'menu:command',
  menuChanged: 'menu:changed',
  themeChanged: 'theme:changed',
  localeChanged: 'i18n:locale-changed',
  notice: 'ui:notice', // main has status-bar messages waiting (ui.takeNotices)
  activeThemeChanged: 'themes:active-changed',
  assistantStatusChanged: 'assistant:status-changed',
  assistantProvidersChanged: 'assistant:providers-changed',
  pluginAiChunk: 'plugin-api:ai-chunk',
  pluginToolCall: 'plugin-api:tool-call',
  pluginToolCancel: 'plugin-api:tool-cancel',
  pluginsInfoChanged: 'plugins:info-changed',
  assistantChunk: 'assistant:chunk',
  claudeDesktopStatusChanged: 'claude-desktop:status-changed'
} as const

// ---- Columns ----------------------------------------------------------------

export const COLUMN_TYPES = [
  'text',
  'list',
  'dropdown',
  'checklist',
  'checkbox',
  'date',
  'number'
] as const
export type ColumnType = (typeof COLUMN_TYPES)[number]

export type DropdownChoice = { id: string; label: string }

export const LIST_STYLES = ['bullets', 'numbered'] as const
export type ListStyle = (typeof LIST_STYLES)[number]

// What `columns.options` holds, depending on the column type. `export` (any type) is the
// column's Markdown export setting (spec §9.1); missing = the type's default.
export type ColumnOptions = {
  choices?: DropdownChoice[] // dropdown, checklist (its items)
  min?: number // number
  max?: number // number
  style?: ListStyle // list
  export?: ColumnExport
}

export type Column = {
  id: number
  label: string
  type: ColumnType
  options: ColumnOptions
  width: number
  position: number
}

// When creating or editing a dropdown, new choices have no id yet; main assigns one.
export type ChoiceInput = { id?: string; label: string }
export type ColumnOptionsInput = {
  choices?: ChoiceInput[]
  min?: number
  max?: number
  style?: ListStyle
}

export type ColumnCreateInput = {
  label: string
  type: ColumnType
  options: ColumnOptionsInput
  width?: number
  index?: number // 0-based place to insert; default = at the end
}

// A new `type` converts every value (shared/conversion.ts); main backs up first.
export type ColumnUpdateInput = {
  id: number
  label?: string
  type?: ColumnType
  options?: ColumnOptionsInput
  width?: number
}

// ---- Rows ---------------------------------------------------------------------

// text, list: string · number: integer · date: 'YYYY-MM-DD' · checkbox: boolean ·
// dropdown: option id · checklist: the ticked item ids, in item order
export type CellValue = string | number | boolean | string[] | null

export type Row = {
  id: number
  data: Record<string, CellValue> // keyed by column id (as a string, since it's JSON)
  position: number
  height: number
  checked: boolean
}

export type RowCreateInput = {
  // Insert next to an existing row; default = at the bottom.
  before?: number
  after?: number
  // A user tab's id: the new row also joins that tab.
  tabId?: number
}

export type RowsDeleteResult = {
  deletedIds: number[]
  // The main table is never empty: if the last row went, this blank row replaced it.
  replacement: Row | null
}

export type TabUsage = { rows: number; tabs: number }

// ---- Tabs ---------------------------------------------------------------------

export const MAIN_TAB_ID = 1
export type TabType = 'main' | 'review' | 'synthesis'

// A tab's saved view state. M3 stores the sort; M5 adds filters and search.
// Unknown keys are kept, so older/newer files don't lose each other's settings.
export type SortSpec = { columnId: number; desc: boolean }
// filters: per column id, what's typed in the filter box. Text/number/date: a query or
// comparison (">2015", "2010..2020"); dropdown: an option id; checkbox: 'checked' |
// 'unchecked'; checklist: "any:<ids>" or "all:<ids>" (comma-separated item ids, plus
// "none" for rows with nothing ticked). Missing or '' = no filter.
export type TabView = {
  sort?: SortSpec | null
  search?: string
  filters?: Record<string, string>
  // The plugin panel open in this tab ("<plugin id>/<panel id>"; spec §15) and its width.
  pluginPanel?: string | null
  pluginPanelWidth?: number
  // The plugin skill chosen for this tab's chat ("<plugin id>/<skill id>"; spec §15), and
  // its name then, shown while its plugin is off.
  skill?: string | null
  skillName?: string | null
  [key: string]: unknown
}

export type Tab = {
  id: number
  label: string
  type: TabType
  position: number
  assistantEnabled: boolean
  assistantWidth: number | null // the panel's width in px; null = default
  assistantModel: string | null // the model picked in this tab's panel; null = default
  view: TabView
  rowIds: number[] // in main-table order; always empty for the main tab
}

export type TabCreateInput = { label: string; type: 'review' | 'synthesis'; rowIds?: number[] }

export type TabUpdateInput = {
  id: number
  label?: string
  type?: 'review' | 'synthesis'
  assistantEnabled?: boolean
  assistantWidth?: number | null
  assistantModel?: string | null
  view?: TabView
}

// ---- Files --------------------------------------------------------------------

export type FileInfo = {
  path: string
  name: string
  // Goes up on every open/create, so recreating the same path still counts as a change.
  generation: number
}

// Everything the renderer needs to show an open review, loaded in one call.
export type ReviewSnapshot = {
  file: FileInfo
  columns: Column[]
  rows: Row[]
  tabs: Tab[]
  activeTabId: number
}

export type ExportKind = 'csv' | 'json'
export type ExportResult = { path: string; name: string; rows: number }

// ---- Markdown / Obsidian export (spec §9.1) -------------------------------------------

export const EXPORT_MODES = ['property', 'section', 'skip'] as const
export type ExportMode = (typeof EXPORT_MODES)[number]
// property: the name typed over the default slug; '' or missing = the slug.
export type ColumnExport = { mode: ExportMode; property?: string }

export const MARKDOWN_SCOPES = ['checked', 'tab', 'all'] as const
export type MarkdownScope = (typeof MARKDOWN_SCOPES)[number]
export const IF_EXISTS = ['overwrite-ours', 'skip', 'overwrite'] as const
export type IfExists = (typeof IF_EXISTS)[number]

// The dialog's choices, remembered per file (the folder separately: only main sets it).
export type MarkdownSettings = {
  scope: MarkdownScope
  fileNameColumnId: number | null // null = the first text column
  ifExists: IfExists
  tagsFromTabs: boolean
  extraTags: string // comma-separated
  source: boolean
  header: string // markdown written under the frontmatter of every note
}

export type MarkdownState = {
  settings: MarkdownSettings | null // null = never exported from this file
  folder: string | null
  columns: Record<number, ColumnExport> // only the columns that have a saved setting
}

export type MarkdownExportInput = {
  rowIds: number[] // the rows in scope; main writes them in main-table order
  settings: MarkdownSettings
  columns: { id: number; export: ColumnExport }[]
}

export type MarkdownExportResult = {
  folder: string
  written: number
  skipped: number // existed and could not be replaced (see IfExists)
  failed: number // could not be written, e.g. locked by another program
  error: string | null // the first failure, e.g. "Pacing.md: EBUSY: resource busy…"
  path: string // for "Show in folder": the first note written (or the folder)
}

// Menu items that main hands to the renderer, which saves pending edits first.
// devSeed only exists under `npm run dev` (the Developer menu).
export type MenuCommand =
  | 'saveAs'
  | 'importJson'
  | 'exportCsv'
  | 'exportJson'
  | 'exportMarkdown'
  | 'preferences'
  | 'plugins'
  | 'about'
  | 'devSeed'

// The menu as the page draws it in the title bar (plan M10c): a plain copy of main's
// application menu. `id` is the item's position, e.g. "0.3" = 4th item of the 1st menu.
export type MenuNode =
  | { kind: 'separator' }
  | {
      kind: 'item'
      id: string
      label: string
      sublabel?: string // e.g. an Open Recent file's full path
      accelerator?: string // shown, e.g. "Ctrl+Shift+S"
      shortcut?: string // the page runs the item on this key, e.g. "CmdOrCtrl+Shift+S"
      enabled: boolean
      checked?: boolean // a checkbox item that is ticked
      submenu?: MenuNode[]
    }

// Colours for Windows' own minimise/maximise/close buttons, to match the page's title bar.
export type TitleBarColours = { color: string; symbolColor: string } // #rrggbb

// File > About (spec §2).
export type AppInfo = {
  version: string
  settingsDir: string
  logsDir: string
  electron: string
  os: string // e.g. "Windows 11 Pro (10.0.26200, x64)"
}
export const APP_FOLDERS = ['settings', 'logs'] as const
export type AppFolder = (typeof APP_FOLDERS)[number]

// ---- Settings (spec §12) ----------------------------------------------------------

export type Theme = 'light' | 'dark' | 'system'

// The markdown elements text cells colour separately (renderer/lib/markdown.ts). Each is
// drawn with the CSS variable --md-<kind>, falling back to --md-colour. "rule" also covers
// <br>; "task" is "- [ ]", and also colours the app's checkboxes.
export const MARKDOWN_KINDS = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'bold',
  'italic',
  'strike',
  'list',
  'task',
  'code',
  'quote',
  'link',
  'rule'
] as const
export type MarkdownKind = (typeof MARKDOWN_KINDS)[number]
export const HOTKEY_NAMES = ['newRow', 'newColumn', 'saveAs', 'toggleAssistant'] as const
export type HotkeyName = (typeof HOTKEY_NAMES)[number]

// ---- Assistant (spec §10) -----------------------------------------------------------

// openai = any OpenAI-compatible endpoint. Those three are spoken to through the OpenAI
// chat-completions format (Ollama serves it at /v1); anthropic = Claude through
// Anthropic's own API (its SDK, in main).
export const BUILTIN_PROVIDERS = ['openrouter', 'anthropic', 'openai', 'ollama'] as const
export type BuiltinProvider = (typeof BUILTIN_PROVIDERS)[number]
// A provider's id: a built-in one, or a plugin's as "<plugin id>/<provider id>" (spec §15).
export type Provider = string
export const isBuiltinProvider = (id: string): id is BuiltinProvider =>
  (BUILTIN_PROVIDERS as readonly string[]).includes(id)

// A provider as Preferences and the chat panel see it. Built-in ones are named by the
// page's translations; a plugin's by the plugin.
export type ProviderInfo = {
  id: Provider
  name: string
  needsKey: boolean
  addressEditable: boolean // false: always `defaultBaseUrl`
  defaultBaseUrl: string
  keyUrl: string | null // where to get a key, if the provider says
  suggested: string[] // model ids offered while none are ticked
  plugin: { id: string; name: string } | null
}

export type AssistantSettings = {
  provider: Provider
  baseUrl: string // '' = the provider's usual address
  enabledModels: string[] // model ids ticked in Preferences
  defaultModel: string | null
  fallbackContext: number // tokens, for models whose context length isn't known
  showMeter: boolean
  showCosts: boolean
}

// A model from the provider's list. Prices are USD per token; null = not given.
export type ModelInfo = {
  id: string
  name: string
  contextLength: number | null
  priceIn: number | null
  priceOut: number | null
  tools?: boolean // whether it can use plugin tools, where the provider says (OpenRouter)
}

// The last key check. 'none': no key saved (for providers that need one).
export type AssistantStatus = {
  state: 'none' | 'checking' | 'ok' | 'failed'
  provider: Provider
  reason?: string
}

// What Preferences sends to Test or to fetch models: the draft settings, plus the key
// being typed (omitted = use the saved one).
export type ConnectionInput = { provider: Provider; baseUrl: string; key?: string }
export type TestResult = { ok: boolean; message: string }

export type ChatMessage = {
  id: number
  role: 'user' | 'assistant'
  content: string // what the user typed, or the reply
  context: string[] // labels of the chips sent with it, e.g. "This tab (12 rows)", "a.pdf"
  model: string | null
  tokensIn: number | null // as reported by the provider (assistant messages)
  tokensOut: number | null
  cost: number | null // USD
  costEstimated: boolean // worked out from token counts × list prices, not reported
  createdAt: string
}

// A file attached in the chat panel. Main keeps its text; the page only sees its size.
export type AttachedFile = { id: string; name: string; chars: number }

export type SendInput = {
  tabId: number
  text: string
  rowIds: number[] | null // the rows shown in the tab; null = the tab chip was removed
  fileIds: string[]
  model: string
  generation: number // FileInfo.generation, so a send can't land in a newly opened file
  skill?: SkillInput // the tab's chosen plugin skill, sent as standing instructions
}

// A plugin's skill (ra.ai.registerSkill, spec §15) as a message carries it.
export type SkillInput = { name: string; plugin: string; prompt: string }
export const SKILL_PROMPT_CHARS = 20_000
// A saved user message's context entry for the skill it was sent with: "/skill:<name>"
// (a file name can't contain "/").
export const SKILL_CONTEXT_PREFIX = '/skill:'

export type SendResult = {
  user: ChatMessage
  reply: ChatMessage | null // null: it failed before any text arrived (see error)
  error?: string
  droppedMessages: number // old messages left out to fit
}

// A piece of the reply as it arrives; `tool` names a plugin tool the assistant is using
// right now (spec §15), shown while it runs.
export type AssistantChunk = { tabId: number; generation: number; text: string; tool?: string }

// A saved assistant message's context entry for each plugin tool it used (spec §15): the
// tool's title after this prefix, e.g. "/tool:Abstract summary". Context entries are
// otherwise file names, which can't contain "/".
export const TOOL_CONTEXT_PREFIX = '/tool:'

// The Claude Desktop connection (spec §10.1). off: the switch is off, nothing listens ·
// listening: Claude Desktop's extension can read the open review · failed: see reason.
export type ClaudeDesktopStatus = {
  state: 'off' | 'listening' | 'failed'
  reason?: string
  calls: number // tool calls answered since the app started
  lastCall: string | null // ISO time of the latest one, for the status bar's activity note
}

// App-wide settings, edited in the Preferences dialog. Hotkeys are Electron accelerators,
// e.g. "CmdOrCtrl+Shift+N".
export type Settings = {
  theme: Theme
  // The UI language (plan M10d); 'system' = Windows' language if the app has it.
  uiLanguage: UiLanguage
  // 0–3 Chromium codes, e.g. ['de-DE', 'en-GB'] (plan M10d); a word passes if any of
  // them accepts it. Empty = spellcheck off.
  spellcheckLanguages: string[]
  markdownColour: string // e.g. #0E80A3
  // While an Obsidian theme is active, markdown uses the theme's accent unless this is on.
  markdownColourOverride: boolean
  // Per element (heading level, bold, list marker, …); a missing one uses markdownColour.
  markdownColours: Partial<Record<MarkdownKind, string>>
  // Marks search matches (spec §7), drawn at ~40% so text shows through. While an Obsidian
  // theme is active, its highlight colour is used unless this override is on.
  searchHighlightColour: string // e.g. #FFD400
  searchHighlightOverride: boolean
  hotkeys: Record<HotkeyName, string>
  // Plugin commands' hotkeys (spec §15), by "<plugin id>:<command id>". '' = none, even if
  // the plugin suggests one; a command not listed uses its suggestion while that's free.
  pluginHotkeys: Record<string, string>
  assistant: AssistantSettings
  // Settings > Preferences > Connect to Claude Desktop (spec §10.1): the local pipe that the
  // Claude Desktop extension reads the open review through. Off by default.
  claudeDesktop: boolean
}

// Reset to defaults in the Preferences dialog returns to these (main's config uses them too).
export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  uiLanguage: 'system',
  spellcheckLanguages: ['en-GB'],
  markdownColour: '#0E80A3',
  markdownColourOverride: false,
  markdownColours: {},
  searchHighlightColour: '#FFD400',
  searchHighlightOverride: false,
  hotkeys: {
    newRow: 'CmdOrCtrl+N',
    newColumn: 'CmdOrCtrl+Shift+N',
    saveAs: 'CmdOrCtrl+Shift+S',
    toggleAssistant: 'CmdOrCtrl+Shift+A'
  },
  pluginHotkeys: {},
  assistant: {
    provider: 'openrouter',
    baseUrl: '',
    enabledModels: [],
    defaultModel: null,
    fallbackContext: 32_000,
    showMeter: true,
    showCosts: true
  },
  claudeDesktop: false
}

// Shortcuts the app or every text field already uses, which a hotkey must not take. The
// value names what uses it (its text is hotkeys.fixed.<value> in the i18n files).
// Alt + a menu's first letter opens it (plan M10c); the letters of every UI language are
// kept free, since the language can change at any time: File/Edit/Settings,
// Datei/Bearbeiten/Einstellungen, Fichier/Édition/Paramètres, Archivo/Edición/Configuración.
export const FIXED_SHORTCUTS = {
  'CmdOrCtrl+O': 'open',
  'CmdOrCtrl+,': 'preferences',
  'CmdOrCtrl+A': 'selectAll',
  'CmdOrCtrl+C': 'copy',
  'CmdOrCtrl+X': 'cut',
  'CmdOrCtrl+V': 'paste',
  'CmdOrCtrl+Z': 'undo',
  'CmdOrCtrl+Y': 'redo',
  'CmdOrCtrl+Shift+Z': 'redo',
  'CmdOrCtrl+F': 'search',
  'Alt+F4': 'closeWindow',
  // Open the title bar's menus (plan M10c).
  'Alt+F': 'menus',
  'Alt+E': 'menus',
  'Alt+S': 'menus',
  'Alt+D': 'menus',
  'Alt+B': 'menus',
  'Alt+P': 'menus',
  'Alt+A': 'menus',
  'Alt+C': 'menus'
} as const satisfies Record<string, string>
export type FixedShortcut = (typeof FIXED_SHORTCUTS)[keyof typeof FIXED_SHORTCUTS]
export const fixedShortcut = (accelerator: string): FixedShortcut | undefined =>
  (FIXED_SHORTCUTS as Record<string, FixedShortcut>)[accelerator]

export const MAX_SPELLCHECK_LANGUAGES = 3

// A language the spellchecker offers (Electron's list). bundled = its dictionary ships
// with the app, so it works offline.
export type SpellcheckOption = { code: string; bundled: boolean }

// ---- Themes and plugins (spec §12.1) ------------------------------------------------

// local: in <userData>/Themes (can be deleted) · vault: in the chosen Obsidian vault's
// .obsidian/themes (read-only).
export type ThemeSource = 'local' | 'vault'

export type ThemeInfo = {
  id: string // "local:<folder>" or "vault:<folder>"
  name: string
  source: ThemeSource
  version?: string
  author?: string
}

export type ThemesState = {
  themes: ThemeInfo[]
  activeId: string | null // null = Default (also when the chosen theme has gone missing)
  vault: string | null // the chosen Obsidian vault folder
  vaultMissing: boolean // a vault is set but its .obsidian folder isn't there
}

// What the page needs to show a theme: a stylesheet built by main from the theme's CSS
// variables only (see main/obsidianTheme.ts). null = Default.
export type ActiveTheme = { id: string; name: string; css: string } | null

// The plugin API versions this app can run (plan M12). Within one version things are only
// added; a breaking change bumps it.
export const PLUGIN_API_VERSION = 1
export const SUPPORTED_PLUGIN_API_VERSIONS: readonly number[] = [1]

// A folder in <userData>/Plugins (spec §15).
export type PluginInfo = {
  folder: string
  id?: string // from the manifest; also the plugin://<id>/ address
  name: string
  version?: string
  author?: string
  description?: string
  enabled: boolean
  // Why it can't run, in the UI language (e.g. "This is an Obsidian plugin"): listed, can
  // be deleted, can't be enabled.
  error?: string
  aiUsage?: PluginAiUsage // what its ra.ai calls have cost so far, if it made any
  offersTools?: boolean // running and offering assistant tools (ra.ai.registerTool)
  desktopTools?: boolean // its tools are offered to Claude Desktop too (off by default)
}

// A plugin's running total of AI costs (ra.ai.complete/stream, spec §15), kept per plugin id.
// estimated: some figures were worked out from token counts; missing: some calls had no
// known price.
export type PluginAiUsage = { cost: number; estimated: boolean; missing: boolean; requests: number }

export type PluginsState = {
  community: boolean // Settings > Plugins > Community plugins (off by default)
  warned: boolean // the full-access warning has been accepted once
  restricted: boolean // Restricted mode: no plugin runs this session (config unchanged)
  claudeDesktop: boolean // Preferences > Connect to Claude Desktop is on
  plugins: PluginInfo[]
}

// A plugin the page should run now (community plugins on, not restricted, enabled, valid).
export type RunnablePlugin = {
  id: string
  folder: string
  name: string
  version: string
  entry: string // e.g. plugin://word-count/main.js
}

// A plugin's code threw. phase: where (onload, onunload, or later from its own code).
export type PluginErrorReport = {
  id: string
  phase: 'load' | 'onload' | 'onunload' | 'runtime'
  message: string
}

// ---- The plugin API's main-side half (spec §15; shared/pluginApi.ts has the plugin's view)

export type PluginRequestInput = {
  url: string // http:// or https://
  method?: string // default GET
  headers?: Record<string, string>
  body?: string | Uint8Array
}
export type PluginRequestResult = {
  status: number
  headers: Record<string, string>
  bytes: Uint8Array
}
export type PluginFsEntry = { name: string; kind: 'file' | 'folder' | 'other' }
export type PluginFileFilter = { name: string; extensions: string[] }
export type PluginOpenDialogInput = {
  title?: string
  filters?: PluginFileFilter[]
  multiple?: boolean
  folders?: boolean // pick folders instead of files
}
export type PluginSaveDialogInput = {
  title?: string
  defaultPath?: string
  filters?: PluginFileFilter[]
}

// An AI provider a plugin adds (ra.ai.registerProvider, spec §15): a description only. The
// app talks to it with its own code (the OpenAI chat-completions format), so the key the
// user saves for it never leaves main.
export type PluginProviderInput = {
  id: string // unique within the plugin
  name: string // e.g. "DeepSeek"
  baseUrl: string // its OpenAI-compatible API, e.g. "https://api.deepseek.com/v1"
  needsKey?: boolean // default true
  keyUrl?: string // where to get a key; shown in Preferences
  // What the app can't learn from the provider's model list: names, context sizes, prices.
  // Models listed here are offered even if the provider's list leaves them out.
  models?: PluginProviderModel[]
  suggested?: string[] // model ids offered while the user has ticked none
}
// ra.ai.complete/stream as main gets it (spec §15): the conversation, and optionally one
// of the models ticked in Preferences (default: the default model there).
export type PluginAiMessage = { role: 'system' | 'user' | 'assistant'; content: string }
export type PluginAiRequest = { messages: PluginAiMessage[]; model?: string }
export type PluginAiResult = {
  text: string
  model: string
  tokensIn: number | null // as the provider reports them
  tokensOut: number | null
  cost: number | null // USD; null = price unknown
  costEstimated: boolean // worked out from token counts and list prices
}
export type PluginAiChunk = { requestId: string; text: string }

// Why main refused a plugin's AI call, for plugins to act on (the message is translated,
// the code isn't). Within apiVersion 1 codes are only added.
export const AI_ERROR_CODES = [
  'no-provider', // no provider ready: none chosen, no key, or its check failed
  'no-model', // no model chosen in Preferences
  'model-not-allowed', // `model` isn't one the user ticked
  'too-large', // the request doesn't fit the model's context
  'busy', // the plugin already has the most requests running at once
  'not-running' // the plugin isn't running
] as const
export type AiErrorCode = (typeof AI_ERROR_CODES)[number]
// Errors cross IPC as text only, so main puts the code in front: "[ai:busy] …".
export const aiErrorText = (code: AiErrorCode, message: string): string => `[ai:${code}] ${message}`
export function parseAiError(text: string): { code: AiErrorCode | null; message: string } {
  const m = /^\[ai:([a-z-]+)\] ([\s\S]*)$/.exec(text)
  const code =
    m && (AI_ERROR_CODES as readonly string[]).includes(m[1]) ? (m[1] as AiErrorCode) : null
  return code ? { code, message: m![2] } : { code: null, message: text }
}

// A tool a plugin offers the assistant (ra.ai.registerTool, spec §15), as main gets it. The
// model sees it as "<plugin id>__<name>".
export type PluginToolInput = {
  name: string // letters, digits, _ and -
  title?: string // shown to the user, e.g. "Abstract summary"; default: name
  description: string // for the model: what it does and when to use it
  inputSchema: Record<string, unknown> // JSON Schema of the input object ({ type: 'object', … })
}
// What the model gets of a tool's result, at most (characters).
export const TOOL_RESULT_CHARS = 100_000
// Main asks the page to run a tool; the page answers with toolResult.
export type PluginToolCall = { callId: string; pluginId: string; name: string; input: unknown }
export type PluginToolOutcome = { callId: string } & (
  { ok: true; result: string } | { ok: false; error: string }
)

export type PluginProviderModel = {
  id: string
  name?: string
  contextLength?: number // tokens
  priceIn?: number // USD per million input tokens
  priceOut?: number // USD per million output tokens
}

export type Unsubscribe = () => void

export type Api = {
  file: {
    current(): Promise<FileInfo | null>
    // These show a dialog; they resolve to null if the user cancels or opening fails
    // (main shows the error itself).
    create(): Promise<FileInfo | null>
    open(): Promise<FileInfo | null>
    openRecent(path: string): Promise<FileInfo | null>
    recent(): Promise<string[]>
    load(): Promise<ReviewSnapshot>
    // These also show dialogs and resolve to null when cancelled or failed (main shows why).
    saveAs(): Promise<FileInfo | null>
    importJson(): Promise<FileInfo | null>
    export(kind: ExportKind): Promise<ExportResult | null>
    showInFolder(path: string): Promise<void> // only the last exported file
    onChanged(cb: (file: FileInfo | null) => void): Unsubscribe
    // A file double-clicked in Explorer is waiting. Main keeps its path; once pending
    // edits are saved and no dialog is open, openRequested() opens it (null: none waiting
    // or it failed, and main has shown why).
    onOpenRequest(cb: () => void): Unsubscribe
    openRequested(): Promise<FileInfo | null>
  }
  menu: {
    onCommand(cb: (command: MenuCommand) => void): Unsubscribe
    // The title bar's menu (plan M10c).
    get(): Promise<MenuNode[]>
    onChanged(cb: (menu: MenuNode[]) => void): Unsubscribe
    // Runs that item, as a click on the native menu would. The label guards against a
    // menu that changed meanwhile (e.g. Open Recent reordered): then nothing happens.
    click(id: string, label: string): Promise<void>
    setTitleBarColours(colours: TitleBarColours): Promise<void>
  }
  // Markdown / Obsidian export (spec §9.1). The folder is only ever picked with main's
  // own dialog, so the page can't make main write somewhere else.
  markdown: {
    state(): Promise<MarkdownState>
    chooseFolder(): Promise<string | null> // null = cancelled; the choice is saved
    // null = cancelled or failed (main has shown why).
    export(input: MarkdownExportInput): Promise<MarkdownExportResult | null>
  }
  // Window state that isn't part of Preferences, kept in config.json.
  ui: {
    searchBar(): Promise<boolean> // whether the search bar is shown (spec §7)
    setSearchBar(shown: boolean): Promise<void>
    appInfo(): Promise<AppInfo> // File > About
    openFolder(folder: AppFolder): Promise<void>
    // Status-bar messages from main (e.g. a dictionary didn't download), already in the
    // UI language. Main keeps them until taken; onNotice says some are waiting.
    takeNotices(): Promise<string[]>
    onNotice(cb: () => void): Unsubscribe
  }
  spellcheck: {
    languages(): Promise<SpellcheckOption[]> // for Preferences' pickers
  }
  settings: {
    get(): Promise<Settings>
    update(settings: Settings): Promise<Settings>
    // Switches the theme without saving, for the Preferences dialog's live preview.
    previewTheme(theme: Theme): Promise<void>
    // The same for the UI language: main switches its menus and tells the page.
    previewLanguage(language: UiLanguage): Promise<void>
  }
  // The UI language in use (never 'system': main has worked out which one that is).
  i18n: {
    locale(): Promise<ActiveLocale>
    onChange(cb: (locale: ActiveLocale) => void): Unsubscribe
  }
  // Whether the app is dark right now (the Theme setting, or the system's when "System").
  theme: {
    isDark(): Promise<boolean>
    onChange(cb: (dark: boolean) => void): Unsubscribe
  }
  // Settings > Plugins: Obsidian themes. The dialogs (add, choose vault) are main's own;
  // they resolve to null when cancelled or failed (main shows why).
  themes: {
    list(): Promise<ThemesState>
    active(): Promise<ActiveTheme>
    setActive(id: string | null): Promise<ThemesState>
    add(): Promise<ThemesState | null>
    delete(id: string): Promise<ThemesState> // local themes only, to the Recycle Bin
    chooseVault(): Promise<ThemesState | null>
    clearVault(): Promise<ThemesState>
    openFolder(): Promise<void>
    onActiveChange(cb: (theme: ActiveTheme) => void): Unsubscribe
  }
  // Settings > Plugins: community plugins (spec §15). Changes here don't run or stop any
  // plugin code by themselves: the page's plugin host does that (renderer/src/plugins).
  plugins: {
    list(): Promise<PluginsState>
    setEnabled(folder: string, enabled: boolean): Promise<PluginsState>
    setCommunity(on: boolean): Promise<PluginsState> // on = the warning was accepted
    endRestricted(): Promise<PluginsState> // turn plugins back on for this session
    delete(folder: string): Promise<PluginsState> // to the Recycle Bin
    openFolder(): Promise<void>
    runnable(): Promise<RunnablePlugin[]>
    reportError(report: PluginErrorReport): Promise<void>
    resetAiUsage(id: string): Promise<PluginsState> // its AI cost total back to nothing
    setDesktopTools(id: string, on: boolean): Promise<PluginsState> // offer its tools to Claude Desktop
    onInfoChange(cb: () => void): Unsubscribe // an AI total went up, or a plugin's tools changed
  }
  columns: {
    create(input: ColumnCreateInput): Promise<Column[]>
    update(input: ColumnUpdateInput): Promise<Column>
    delete(id: number): Promise<Column[]>
    reorder(ids: number[]): Promise<Column[]>
  }
  rows: {
    create(input?: RowCreateInput): Promise<Row>
    // `generation` (FileInfo.generation when the edit was made) makes main refuse a late
    // save that arrives after another file was opened, since ids repeat between files.
    updateCell(rowId: number, columnId: number, value: CellValue, generation?: number): Promise<Row>
    setHeight(rowId: number, height: number): Promise<void>
    setChecked(rowIds: number[], checked: boolean): Promise<void>
    checkAll(checked: boolean): Promise<void>
    delete(rowIds: number[]): Promise<RowsDeleteResult>
    tabUsage(rowIds: number[]): Promise<TabUsage>
  }
  tabs: {
    create(input: TabCreateInput): Promise<Tab>
    update(input: TabUpdateInput): Promise<Tab>
    delete(id: number): Promise<void>
    reorder(ids: number[]): Promise<Tab[]>
    addRows(tabId: number, rowIds: number[]): Promise<Tab>
    removeRows(tabId: number, rowIds: number[]): Promise<Tab>
    setActive(tabId: number): Promise<void>
  }
  // The API key never comes back to the page: only whether one is saved, and the status.
  assistant: {
    status(): Promise<AssistantStatus>
    recheck(): Promise<AssistantStatus>
    // Built-in providers, then those plugins add (spec §15); changes as plugins come and go.
    providers(): Promise<ProviderInfo[]>
    onProvidersChange(cb: (providers: ProviderInfo[]) => void): Unsubscribe
    onStatusChange(cb: (status: AssistantStatus) => void): Unsubscribe
    test(input: ConnectionInput): Promise<TestResult>
    hasKey(provider: Provider): Promise<boolean>
    setKey(provider: Provider, key: string | null): Promise<void> // null = remove
    fetchModels(input: ConnectionInput): Promise<ModelInfo[]> // from the provider; cached
    models(): Promise<ModelInfo[]> // the cached list for the saved provider
    messages(tabId: number): Promise<ChatMessage[]>
    clear(tabId: number): Promise<void>
    attach(): Promise<AttachedFile[]> // shows main's open dialog; [] if cancelled
    detach(id: string): Promise<void>
    // Resolves when the reply has finished (or was stopped); text arrives via onChunk.
    send(input: SendInput): Promise<SendResult>
    stop(tabId: number): Promise<void>
    onChunk(cb: (chunk: AssistantChunk) => void): Unsubscribe
  }
  // What plugins reach through main (spec §15). Every call names the plugin; main refuses
  // plugins that aren't running. `generation` (FileInfo.generation) makes main refuse a
  // call meant for a file that has since been closed.
  pluginApi: {
    loadData(id: string): Promise<unknown> // null = nothing saved
    saveData(id: string, data: unknown): Promise<void>
    fileGet(id: string, key: string, generation: number): Promise<unknown> // undefined = none
    fileSet(id: string, key: string, value: unknown, generation: number): Promise<void>
    fileDelete(id: string, key: string, generation: number): Promise<void>
    fileKeys(id: string, generation: number): Promise<string[]>
    request(id: string, input: PluginRequestInput): Promise<PluginRequestResult>
    fsRead(id: string, path: string): Promise<Uint8Array>
    fsWrite(id: string, path: string, data: Uint8Array): Promise<void>
    fsList(id: string, path: string): Promise<PluginFsEntry[]>
    fsExists(id: string, path: string): Promise<boolean>
    fsMkdir(id: string, path: string): Promise<void>
    openDialog(id: string, input: PluginOpenDialogInput): Promise<string[] | null>
    saveDialog(id: string, input: PluginSaveDialogInput): Promise<string | null>
    // The plugin's AI providers, all of them each time ([] = none).
    setProviders(id: string, providers: PluginProviderInput[]): Promise<void>
    // ra.ai: the reply's text arrives through onAiChunk while stream is true.
    aiComplete(
      id: string,
      requestId: string,
      request: PluginAiRequest,
      stream: boolean
    ): Promise<PluginAiResult>
    aiCancel(id: string, requestId: string): Promise<void>
    onAiChunk(cb: (chunk: PluginAiChunk) => void): Unsubscribe
    // The plugin's assistant tools, all of them each time ([] = none).
    setTools(id: string, tools: PluginToolInput[]): Promise<void>
    // Main asks for a tool to be run (and maybe stopped); the page answers with toolResult.
    onToolCall(cb: (call: PluginToolCall) => void): Unsubscribe
    onToolCancel(cb: (callId: string) => void): Unsubscribe
    toolResult(outcome: PluginToolOutcome): Promise<void>
  }
  // Claude Desktop connection: turned on with the claudeDesktop setting.
  claudeDesktop: {
    status(): Promise<ClaudeDesktopStatus>
    onStatusChange(cb: (status: ClaudeDesktopStatus) => void): Unsubscribe
    // Shows main's save dialog and writes the .mcpb; null if cancelled or failed.
    saveExtension(): Promise<string | null>
  }
  // Only under `npm run dev`: undefined in a built app, and main doesn't register it.
  dev?: {
    seed(count: number): Promise<void>
  }
}
