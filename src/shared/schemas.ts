// Zod schemas for every IPC payload. Main validates each incoming payload with these,
// because the renderer is treated as untrusted input (like a web form posting to a server).
// `satisfies z.ZodType<T>` makes TypeScript check that each schema matches its type in ipc.ts.
import { z } from 'zod'
import {
  APP_FOLDERS,
  COLUMN_TYPES,
  EXPORT_MODES,
  fixedShortcut,
  IF_EXISTS,
  LIST_STYLES,
  MARKDOWN_SCOPES,
  HOTKEY_NAMES,
  MARKDOWN_KINDS,
  BUILTIN_PROVIDERS,
  SKILL_PROMPT_CHARS,
  MAX_SPELLCHECK_LANGUAGES,
  type PluginAiRequest,
  type PluginProviderInput,
  type PluginToolInput,
  type PluginToolOutcome,
  type AssistantSettings,
  type ConnectionInput,
  type ExportKind,
  type ColumnExport,
  type MarkdownExportInput,
  type MarkdownSettings,
  type PluginErrorReport,
  type PluginOpenDialogInput,
  type PluginRequestInput,
  type PluginSaveDialogInput,
  type SendInput,
  type Settings,
  type CellValue,
  type ColumnCreateInput,
  type ColumnOptionsInput,
  type ColumnUpdateInput,
  type RowCreateInput,
  type TabCreateInput,
  type TabView,
  type TabUpdateInput
} from './ipc'
import { UI_LANGUAGES } from './i18n/locales'

export const NoInput = z.undefined()

export const Id = z.number().int().positive()
export const IdList = z.array(Id)
export const PathInput = z.string().min(1)

const Label = z.string().trim().min(1, 'Name cannot be empty').max(200)

export const CellValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.array(z.string().min(1).max(100)).max(1000), // checklist: ticked item ids
  z.null()
]) satisfies z.ZodType<CellValue>

const ColumnOptionsInputSchema = z.object({
  choices: z
    .array(z.object({ id: z.string().min(1).optional(), label: z.string().trim().min(1) }))
    .max(1000) // as many as a checklist cell can hold
    .optional(),
  // Same range as the reference app's spin boxes.
  min: z.number().int().min(-999999).max(999999).optional(),
  max: z.number().int().min(-999999).max(999999).optional(),
  style: z.enum(LIST_STYLES).optional()
}) satisfies z.ZodType<ColumnOptionsInput>

export const ColumnCreateSchema = z.object({
  label: Label,
  type: z.enum(COLUMN_TYPES),
  options: ColumnOptionsInputSchema,
  width: z.number().int().min(20).max(5000).optional(),
  index: z.number().int().min(0).optional()
}) satisfies z.ZodType<ColumnCreateInput>

export const ColumnUpdateSchema = z.object({
  id: Id,
  label: Label.optional(),
  type: z.enum(COLUMN_TYPES).optional(),
  options: ColumnOptionsInputSchema.optional(),
  width: z.number().int().min(20).max(5000).optional()
}) satisfies z.ZodType<ColumnUpdateInput>

export const RowCreateSchema = z
  .object({ before: Id.optional(), after: Id.optional(), tabId: Id.optional() })
  .refine((v) => v.before === undefined || v.after === undefined, 'Use before or after, not both')
  .optional() satisfies z.ZodType<RowCreateInput | undefined>

export const UpdateCellSchema = z.object({
  rowId: Id,
  columnId: Id,
  value: CellValueSchema,
  generation: z.number().int().optional()
})
export const SetHeightSchema = z.object({ rowId: Id, height: z.number().int().min(16).max(5000) })
export const SetCheckedSchema = z.object({ rowIds: IdList, checked: z.boolean() })
export const CheckAllSchema = z.boolean()

export const SearchBarSchema = z.boolean()
export const AppFolderSchema = z.enum(APP_FOLDERS)

const TabType = z.enum(['review', 'synthesis'])
const View = z.looseObject({
  sort: z.object({ columnId: Id, desc: z.boolean() }).nullable().optional(),
  search: z.string().max(2000).optional(),
  filters: z.record(z.string(), z.string().max(2000)).optional(),
  pluginPanel: z.string().max(200).nullable().optional(),
  pluginPanelWidth: z.number().int().min(0).max(10_000).optional(),
  skill: z.string().max(200).nullable().optional(),
  skillName: z.string().max(60).nullable().optional()
}) satisfies z.ZodType<TabView>

export const TabCreateSchema = z.object({
  label: Label,
  type: TabType,
  rowIds: IdList.optional()
}) satisfies z.ZodType<TabCreateInput>

export const TabUpdateSchema = z.object({
  id: Id,
  label: Label.optional(),
  type: TabType.optional(),
  assistantEnabled: z.boolean().optional(),
  assistantWidth: z.number().int().min(200).max(5000).nullable().optional(),
  assistantModel: z.string().min(1).max(300).nullable().optional(),
  view: View.optional()
}) satisfies z.ZodType<TabUpdateInput>

export const SeedCountSchema = z.number().int().min(1).max(100_000)

export const TabRowsSchema = z.object({ tabId: Id, rowIds: IdList })

export const ExportKindSchema = z.enum(['csv', 'json']) satisfies z.ZodType<ExportKind>

const ColumnExportSchema = z.object({
  mode: z.enum(EXPORT_MODES),
  property: z.string().max(100).optional()
}) satisfies z.ZodType<ColumnExport>

export const MarkdownSettingsSchema = z.object({
  scope: z.enum(MARKDOWN_SCOPES),
  fileNameColumnId: Id.nullable(),
  ifExists: z.enum(IF_EXISTS),
  tagsFromTabs: z.boolean(),
  extraTags: z.string().max(2000),
  source: z.boolean(),
  header: z.string().max(20_000)
}) satisfies z.ZodType<MarkdownSettings>

export const MarkdownExportSchema = z.object({
  rowIds: IdList.min(1, 'No rows to export').max(100_000),
  settings: MarkdownSettingsSchema,
  columns: z.array(z.object({ id: Id, export: ColumnExportSchema })).max(1000)
}) satisfies z.ZodType<MarkdownExportInput>

// A hotkey: Ctrl/Cmd or Alt (optionally Shift), then a letter, digit or F1–F12.
export const AcceleratorSchema = z
  .string()
  .regex(
    /^(CmdOrCtrl\+)?(Alt\+)?(Shift\+)?([A-Z0-9]|F[1-9]|F1[0-2])$/,
    'Use Ctrl or Alt with a letter, digit or F-key'
  )
  .refine((a) => /CmdOrCtrl|Alt/.test(a), 'Add Ctrl or Alt')
  .refine((a) => !fixedShortcut(a), 'Already used by a fixed shortcut')

export const ThemeSchema = z.enum(['light', 'dark', 'system'])
export const UiLanguageSchema = z.enum(UI_LANGUAGES)

export const HexColour = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Expected a colour like #0E80A3')

// A menu item's position in the application menu (plan M10c), e.g. "0.3".
export const MenuClickSchema = z.object({
  id: z.string().regex(/^\d{1,3}(\.\d{1,3}){0,4}$/),
  label: z.string().max(1000)
})
export const TitleBarColoursSchema = z.object({ color: HexColour, symbolColor: HexColour })

// A built-in provider, or a plugin's: "<plugin id>/<provider id>" (spec §15). Whether a
// plugin's is available right now is main's business, not the schema's.
export const ProviderSchema = z.union([
  z.enum(BUILTIN_PROVIDERS),
  z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}\/[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/)
])

// '' = the provider's usual address. Only http(s), so a typo can't point at a file.
const BaseUrl = z
  .string()
  .trim()
  .max(500)
  .refine((u) => u === '' || /^https?:\/\/[^\s]+$/i.test(u), 'Use an http:// or https:// address')

const ModelId = z.string().min(1).max(300)

export const AssistantSettingsSchema = z.object({
  provider: ProviderSchema,
  baseUrl: BaseUrl,
  enabledModels: z.array(ModelId).max(500),
  defaultModel: ModelId.nullable(),
  fallbackContext: z.number().int().min(1_000).max(10_000_000),
  showMeter: z.boolean(),
  showCosts: z.boolean()
}) satisfies z.ZodType<AssistantSettings>

// A Chromium spellcheck code, e.g. "de-DE", "es-419", "en-GB-oxendict", "hy". Main also
// drops ones the spellchecker doesn't offer.
export const SpellcheckCode = z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/)
export const SpellcheckLanguagesSchema = z
  .array(SpellcheckCode)
  .max(MAX_SPELLCHECK_LANGUAGES)
  .refine((codes) => new Set(codes).size === codes.length, 'A language is chosen twice')

// "<plugin id>:<command id>" -> an accelerator, or '' for none (spec §15).
export const PluginCommandKey = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_-]{0,63}:[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/)
export const PluginHotkeysSchema = z
  .record(PluginCommandKey, z.union([AcceleratorSchema, z.literal('')]))
  .refine((h) => Object.keys(h).length <= 1000, 'Too many plugin hotkeys')

export const SettingsSchema = z
  .object({
    theme: ThemeSchema,
    uiLanguage: UiLanguageSchema,
    spellcheckLanguages: SpellcheckLanguagesSchema,
    markdownColour: HexColour,
    markdownColourOverride: z.boolean(),
    markdownColours: z.partialRecord(z.enum(MARKDOWN_KINDS), HexColour),
    searchHighlightColour: HexColour,
    searchHighlightOverride: z.boolean(),
    hotkeys: z
      .object({
        newRow: AcceleratorSchema,
        newColumn: AcceleratorSchema,
        saveAs: AcceleratorSchema,
        toggleAssistant: AcceleratorSchema
      })
      .refine(
        (h) => new Set(Object.values(h)).size === HOTKEY_NAMES.length,
        'Each hotkey must be different'
      ),
    pluginHotkeys: PluginHotkeysSchema,
    assistant: AssistantSettingsSchema,
    claudeDesktop: z.boolean()
  })
  .refine((s) => {
    // A plugin command's hotkey can't be a built-in one's or another command's.
    const used = Object.values(s.pluginHotkeys).filter(Boolean)
    const builtIn = new Set(Object.values(s.hotkeys))
    return new Set(used).size === used.length && !used.some((a) => builtIn.has(a))
  }, 'Each hotkey must be different') satisfies z.ZodType<Settings>

// The key being typed in Preferences. Trimmed, since pasting often adds a space.
const ApiKey = z.string().trim().min(1, 'Enter a key').max(1000)

export const ConnectionInputSchema = z.object({
  provider: ProviderSchema,
  baseUrl: BaseUrl,
  key: ApiKey.optional()
}) satisfies z.ZodType<ConnectionInput>

export const SetKeySchema = z.object({ provider: ProviderSchema, key: ApiKey.nullable() })

// A chat message: generous, but it has to fit in a request.
export const SendInputSchema = z.object({
  tabId: Id,
  text: z.string().trim().min(1, 'Type a message').max(200_000),
  rowIds: IdList.nullable(),
  fileIds: z.array(z.string().uuid()).max(50),
  model: ModelId,
  generation: z.number().int(),
  skill: z
    .object({
      name: z.string().trim().min(1).max(60),
      plugin: z.string().trim().min(1).max(200),
      prompt: z.string().trim().min(1).max(SKILL_PROMPT_CHARS)
    })
    .optional()
}) satisfies z.ZodType<SendInput>

// ra.ai.registerSkill (spec §15): checked in the page when a plugin registers one.
export const PluginSkillSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/, 'Not a skill id'),
  name: z.string().trim().min(1, 'A skill needs a name').max(60),
  description: z.string().trim().max(300).optional(),
  prompt: z.string().trim().min(1, 'A skill needs a prompt').max(SKILL_PROMPT_CHARS)
})

export const FileIdSchema = z.string().uuid()

// A folder name inside our Themes/Plugins folders (main also checks it's one it listed).
export const FolderName = z
  .string()
  .min(1)
  .max(255)
  .refine((f) => !/[\\/]/.test(f) && f !== '.' && f !== '..', 'Not a folder name')

export const ThemeIdSchema = z
  .string()
  .regex(/^(local|vault):/, 'Not a theme id')
  .refine((id) => FolderName.safeParse(id.slice(id.indexOf(':') + 1)).success, 'Not a theme id')
export const ActiveThemeIdSchema = ThemeIdSchema.nullable()

export const PluginEnabledSchema = z.object({ folder: FolderName, enabled: z.boolean() })

export const CommunityPluginsSchema = z.boolean()

// A plugin id: lowercase letters, digits, - and _ (it's the plugin://<id>/ host name).
export const PluginIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, 'Not a plugin id')

export const PluginErrorReportSchema = z.object({
  id: PluginIdSchema,
  phase: z.enum(['load', 'onload', 'onunload', 'runtime']),
  message: z.string().max(10_000)
}) satisfies z.ZodType<PluginErrorReport>

// ---- The plugin API's main-side half (spec §15)

const PluginStorageKey = z.string().min(1).max(200)
const Generation = z.number().int().nonnegative()
// An absolute path: plugins have full file access (spec §15), so only the form is checked.
const AbsolutePath = z
  .string()
  .min(1)
  .max(4096)
  .refine((p) => /^([a-zA-Z]:[\\/]|[\\/]{2}[^\\/]|\/)/.test(p), 'Use an absolute path')
const Bytes = z.instanceof(Uint8Array)

export const PluginIdOnly = z.object({ id: PluginIdSchema })
export const PluginSaveDataSchema = z.object({ id: PluginIdSchema, data: z.json() })
export const PluginFileKeySchema = z.object({
  id: PluginIdSchema,
  key: PluginStorageKey,
  generation: Generation
})
export const PluginFileSetSchema = PluginFileKeySchema.extend({ value: z.json() })
export const PluginFileKeysSchema = z.object({ id: PluginIdSchema, generation: Generation })
export const PluginRequestSchema = z.object({
  id: PluginIdSchema,
  input: z.object({
    url: z
      .string()
      .max(8192)
      .regex(/^https?:\/\//i, 'Use an http:// or https:// address'),
    method: z
      .string()
      .regex(/^[A-Za-z]{1,16}$/)
      .optional(),
    headers: z.record(z.string().max(200), z.string().max(16_384)).optional(),
    body: z.union([z.string(), Bytes]).optional()
  })
}) satisfies z.ZodType<{ id: string; input: PluginRequestInput }>
export const PluginPathSchema = z.object({ id: PluginIdSchema, path: AbsolutePath })
export const PluginFsWriteSchema = PluginPathSchema.extend({ data: Bytes })
const FileFilters = z
  .array(
    z.object({
      name: z.string().max(200),
      extensions: z.array(z.string().regex(/^(\*|[A-Za-z0-9_-]{1,32})$/)).max(50)
    })
  )
  .max(20)
export const PluginOpenDialogSchema = z.object({
  id: PluginIdSchema,
  input: z.object({
    title: z.string().max(200).optional(),
    filters: FileFilters.optional(),
    multiple: z.boolean().optional(),
    folders: z.boolean().optional()
  })
}) satisfies z.ZodType<{ id: string; input: PluginOpenDialogInput }>
export const PluginSaveDialogSchema = z.object({
  id: PluginIdSchema,
  input: z.object({
    title: z.string().max(200).optional(),
    defaultPath: z.string().max(4096).optional(),
    filters: FileFilters.optional()
  })
}) satisfies z.ZodType<{ id: string; input: PluginSaveDialogInput }>

// ra.ai.registerProvider (spec §15). Ids are unique within the plugin.
const HttpUrl = z
  .string()
  .trim()
  .max(500)
  .regex(/^https?:\/\/[^\s]+$/i, 'Use an http:// or https:// address')
const Price = z.number().finite().min(0).max(1_000_000) // USD per million tokens
export const PluginProviderSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/, 'Not a provider id'),
  name: z.string().trim().min(1).max(60),
  baseUrl: HttpUrl,
  needsKey: z.boolean().optional(),
  keyUrl: HttpUrl.optional(),
  models: z
    .array(
      z.object({
        id: ModelId,
        name: z.string().trim().min(1).max(200).optional(),
        contextLength: z.number().int().positive().max(100_000_000).optional(),
        priceIn: Price.optional(),
        priceOut: Price.optional()
      })
    )
    .max(500)
    .optional(),
  suggested: z.array(ModelId).max(20).optional()
}) satisfies z.ZodType<PluginProviderInput>
// ra.ai.complete/stream. The size limit is the model's context, checked in main; this
// only keeps a request within reason.
const AiRequestId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
export const PluginAiRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(
          ['system', 'user', 'assistant'],
          'A message’s role must be system, user or assistant'
        ),
        content: z.string('A message’s content must be text')
      })
    )
    .min(1, 'A request needs at least one message')
    .max(1000, 'A request can have at most 1000 messages')
    .refine((m) => m.some((x) => x.role !== 'system'), 'A request needs a user message')
    .refine(
      (m) => m.reduce((n, x) => n + x.content.length, 0) <= 10_000_000,
      'A request can be at most 10 million characters'
    ),
  model: ModelId.optional()
}) satisfies z.ZodType<PluginAiRequest>
export const PluginAiCompleteSchema = z.object({
  id: PluginIdSchema,
  requestId: AiRequestId,
  request: PluginAiRequestSchema,
  stream: z.boolean()
})
export const PluginAiCancelSchema = z.object({ id: PluginIdSchema, requestId: AiRequestId })
export const PluginDesktopToolsSchema = z.object({ id: PluginIdSchema, on: z.boolean() })
export const PluginAiUsageSchema = z.object({
  cost: z.number().finite().min(0),
  estimated: z.boolean(),
  missing: z.boolean(),
  requests: z.number().int().min(0)
})

// ra.ai.registerTool. The model sees "<plugin id>__<name>", which providers allow up to
// 64 characters of letters, digits, _ and -.
export const TOOL_NAME = /^[A-Za-z0-9_-]{1,64}$/
export const PluginToolSchema = z.object({
  name: z.string().regex(TOOL_NAME, 'A tool’s name can have letters, digits, _ and - only'),
  title: z.string().trim().min(1).max(60).optional(),
  description: z.string().trim().min(1, 'A tool needs a description').max(2000),
  inputSchema: z
    .record(z.string(), z.json())
    .refine((s) => s.type === 'object', 'A tool’s inputSchema must have type: "object"')
    .refine((s) => JSON.stringify(s).length <= 20_000, 'A tool’s inputSchema is too large')
}) satisfies z.ZodType<PluginToolInput>
export const PluginSetToolsSchema = z
  .object({
    id: PluginIdSchema,
    tools: z
      .array(PluginToolSchema)
      .max(50)
      .refine((t) => new Set(t.map((x) => x.name)).size === t.length, 'A tool name is used twice')
  })
  .refine(
    ({ id, tools }) => tools.every((t) => `${id}__${t.name}`.length <= 64),
    'A tool’s name is too long together with the plugin’s id (64 characters at most)'
  )
export const PluginToolOutcomeSchema = z.union([
  z.object({ callId: AiRequestId, ok: z.literal(true), result: z.string().max(1_000_000) }),
  z.object({ callId: AiRequestId, ok: z.literal(false), error: z.string().max(10_000) })
]) satisfies z.ZodType<PluginToolOutcome>

export const PluginSetProvidersSchema = z.object({
  id: PluginIdSchema,
  providers: z
    .array(PluginProviderSchema)
    .max(20)
    .refine((p) => new Set(p.map((x) => x.id)).size === p.length, 'A provider id is used twice')
})
