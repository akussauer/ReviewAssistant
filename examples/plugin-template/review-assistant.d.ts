// The Review Assistant plugin API (apiVersion 1), for TypeScript and editor hints.
// Generated from the app's source by scripts/plugin-types.mjs: don't edit by hand.
declare module "shared/i18n/locales" {
    export const LOCALES: readonly ["en", "de", "fr", "es"];
    export type Locale = (typeof LOCALES)[number];
    export type ActiveLocale = Locale | 'pseudo';
    export const UI_LANGUAGES: readonly ["system", "en", "de", "fr", "es"];
    export type UiLanguage = (typeof UI_LANGUAGES)[number];
    export const LOCALE_NAMES: Record<Locale, string>;
    export const INTL_TAGS: Record<ActiveLocale, string>;
    export const isLocale: (v: unknown) => v is Locale;
    export function pickLocale(preferred: readonly string[]): Locale;
}
declare module "shared/ipc" {
    import type { ActiveLocale, UiLanguage } from "shared/i18n/locales";
    export const IPC: {
        readonly fileCurrent: "file:current";
        readonly fileNew: "file:new";
        readonly fileOpen: "file:open";
        readonly fileOpenRecent: "file:open-recent";
        readonly fileRecent: "file:recent";
        readonly fileLoad: "file:load";
        readonly fileSaveAs: "file:save-as";
        readonly fileImportJson: "file:import-json";
        readonly fileExport: "file:export";
        readonly fileShowInFolder: "file:show-in-folder";
        readonly fileOpenRequested: "file:open-requested";
        readonly columnsCreate: "columns:create";
        readonly columnsUpdate: "columns:update";
        readonly columnsDelete: "columns:delete";
        readonly columnsReorder: "columns:reorder";
        readonly rowsCreate: "rows:create";
        readonly rowsUpdateCell: "rows:update-cell";
        readonly rowsSetHeight: "rows:set-height";
        readonly rowsSetChecked: "rows:set-checked";
        readonly rowsCheckAll: "rows:check-all";
        readonly rowsDelete: "rows:delete";
        readonly rowsTabUsage: "rows:tab-usage";
        readonly tabsCreate: "tabs:create";
        readonly tabsUpdate: "tabs:update";
        readonly tabsDelete: "tabs:delete";
        readonly tabsReorder: "tabs:reorder";
        readonly tabsAddRows: "tabs:add-rows";
        readonly tabsRemoveRows: "tabs:remove-rows";
        readonly tabsSetActive: "tabs:set-active";
        readonly settingsGet: "settings:get";
        readonly settingsUpdate: "settings:update";
        readonly settingsPreviewTheme: "settings:preview-theme";
        readonly settingsPreviewLanguage: "settings:preview-language";
        readonly i18nLocale: "i18n:locale";
        readonly themeIsDark: "theme:is-dark";
        readonly themesList: "themes:list";
        readonly themesActive: "themes:active";
        readonly themesSetActive: "themes:set-active";
        readonly themesAdd: "themes:add";
        readonly themesDelete: "themes:delete";
        readonly themesChooseVault: "themes:choose-vault";
        readonly themesClearVault: "themes:clear-vault";
        readonly themesOpenFolder: "themes:open-folder";
        readonly pluginsList: "plugins:list";
        readonly pluginsSetEnabled: "plugins:set-enabled";
        readonly pluginsDelete: "plugins:delete";
        readonly pluginsOpenFolder: "plugins:open-folder";
        readonly pluginsSetCommunity: "plugins:set-community";
        readonly pluginsEndRestricted: "plugins:end-restricted";
        readonly pluginsRunnable: "plugins:runnable";
        readonly pluginsReportError: "plugins:report-error";
        readonly pluginsResetAiUsage: "plugins:reset-ai-usage";
        readonly pluginsSetDesktopTools: "plugins:set-desktop-tools";
        readonly pluginLoadData: "plugin-api:load-data";
        readonly pluginSaveData: "plugin-api:save-data";
        readonly pluginFileGet: "plugin-api:file-get";
        readonly pluginFileSet: "plugin-api:file-set";
        readonly pluginFileDelete: "plugin-api:file-delete";
        readonly pluginFileKeys: "plugin-api:file-keys";
        readonly pluginRequest: "plugin-api:request";
        readonly pluginFsRead: "plugin-api:fs-read";
        readonly pluginFsWrite: "plugin-api:fs-write";
        readonly pluginFsList: "plugin-api:fs-list";
        readonly pluginFsExists: "plugin-api:fs-exists";
        readonly pluginFsMkdir: "plugin-api:fs-mkdir";
        readonly pluginOpenDialog: "plugin-api:open-dialog";
        readonly pluginSaveDialog: "plugin-api:save-dialog";
        readonly pluginSetProviders: "plugin-api:set-providers";
        readonly pluginAiComplete: "plugin-api:ai-complete";
        readonly pluginAiCancel: "plugin-api:ai-cancel";
        readonly pluginSetTools: "plugin-api:set-tools";
        readonly pluginToolResult: "plugin-api:tool-result";
        readonly assistantStatus: "assistant:status";
        readonly assistantProviders: "assistant:providers";
        readonly assistantRecheck: "assistant:recheck";
        readonly assistantTest: "assistant:test";
        readonly assistantHasKey: "assistant:has-key";
        readonly assistantSetKey: "assistant:set-key";
        readonly assistantFetchModels: "assistant:fetch-models";
        readonly assistantModels: "assistant:models";
        readonly assistantMessages: "assistant:messages";
        readonly assistantClear: "assistant:clear";
        readonly assistantAttach: "assistant:attach";
        readonly assistantDetach: "assistant:detach";
        readonly assistantSend: "assistant:send";
        readonly assistantStop: "assistant:stop";
        readonly claudeDesktopStatus: "claude-desktop:status";
        readonly claudeDesktopSaveExtension: "claude-desktop:save-extension";
        readonly menuGet: "menu:get";
        readonly menuClick: "menu:click";
        readonly windowTitleBarColours: "window:title-bar-colours";
        readonly uiSearchBar: "ui:search-bar";
        readonly uiSetSearchBar: "ui:set-search-bar";
        readonly appInfo: "app:info";
        readonly appOpenFolder: "app:open-folder";
        readonly spellcheckLanguages: "spellcheck:languages";
        readonly uiTakeNotices: "ui:take-notices";
        readonly markdownState: "markdown:state";
        readonly markdownChooseFolder: "markdown:choose-folder";
        readonly markdownExport: "markdown:export";
        readonly devSeed: "dev:seed";
        readonly fileChanged: "file:changed";
        readonly fileOpenRequest: "file:open-request";
        readonly menuCommand: "menu:command";
        readonly menuChanged: "menu:changed";
        readonly themeChanged: "theme:changed";
        readonly localeChanged: "i18n:locale-changed";
        readonly notice: "ui:notice";
        readonly activeThemeChanged: "themes:active-changed";
        readonly assistantStatusChanged: "assistant:status-changed";
        readonly assistantProvidersChanged: "assistant:providers-changed";
        readonly pluginAiChunk: "plugin-api:ai-chunk";
        readonly pluginToolCall: "plugin-api:tool-call";
        readonly pluginToolCancel: "plugin-api:tool-cancel";
        readonly pluginsInfoChanged: "plugins:info-changed";
        readonly assistantChunk: "assistant:chunk";
        readonly claudeDesktopStatusChanged: "claude-desktop:status-changed";
    };
    export const COLUMN_TYPES: readonly ["text", "list", "dropdown", "checklist", "checkbox", "date", "number"];
    export type ColumnType = (typeof COLUMN_TYPES)[number];
    export type DropdownChoice = {
        id: string;
        label: string;
    };
    export const LIST_STYLES: readonly ["bullets", "numbered"];
    export type ListStyle = (typeof LIST_STYLES)[number];
    export type ColumnOptions = {
        choices?: DropdownChoice[];
        min?: number;
        max?: number;
        style?: ListStyle;
        export?: ColumnExport;
    };
    export type Column = {
        id: number;
        label: string;
        type: ColumnType;
        options: ColumnOptions;
        width: number;
        position: number;
    };
    export type ChoiceInput = {
        id?: string;
        label: string;
    };
    export type ColumnOptionsInput = {
        choices?: ChoiceInput[];
        min?: number;
        max?: number;
        style?: ListStyle;
    };
    export type ColumnCreateInput = {
        label: string;
        type: ColumnType;
        options: ColumnOptionsInput;
        width?: number;
        index?: number;
    };
    export type ColumnUpdateInput = {
        id: number;
        label?: string;
        type?: ColumnType;
        options?: ColumnOptionsInput;
        width?: number;
    };
    export type CellValue = string | number | boolean | string[] | null;
    export type Row = {
        id: number;
        data: Record<string, CellValue>;
        position: number;
        height: number;
        checked: boolean;
    };
    export type RowCreateInput = {
        before?: number;
        after?: number;
        tabId?: number;
    };
    export type RowsDeleteResult = {
        deletedIds: number[];
        replacement: Row | null;
    };
    export type TabUsage = {
        rows: number;
        tabs: number;
    };
    export const MAIN_TAB_ID = 1;
    export type TabType = 'main' | 'review' | 'synthesis';
    export type SortSpec = {
        columnId: number;
        desc: boolean;
    };
    export type TabView = {
        sort?: SortSpec | null;
        search?: string;
        filters?: Record<string, string>;
        pluginPanel?: string | null;
        pluginPanelWidth?: number;
        skill?: string | null;
        skillName?: string | null;
        [key: string]: unknown;
    };
    export type Tab = {
        id: number;
        label: string;
        type: TabType;
        position: number;
        assistantEnabled: boolean;
        assistantWidth: number | null;
        assistantModel: string | null;
        view: TabView;
        rowIds: number[];
    };
    export type TabCreateInput = {
        label: string;
        type: 'review' | 'synthesis';
        rowIds?: number[];
    };
    export type TabUpdateInput = {
        id: number;
        label?: string;
        type?: 'review' | 'synthesis';
        assistantEnabled?: boolean;
        assistantWidth?: number | null;
        assistantModel?: string | null;
        view?: TabView;
    };
    export type FileInfo = {
        path: string;
        name: string;
        generation: number;
    };
    export type ReviewSnapshot = {
        file: FileInfo;
        columns: Column[];
        rows: Row[];
        tabs: Tab[];
        activeTabId: number;
    };
    export type ExportKind = 'csv' | 'json';
    export type ExportResult = {
        path: string;
        name: string;
        rows: number;
    };
    export const EXPORT_MODES: readonly ["property", "section", "skip"];
    export type ExportMode = (typeof EXPORT_MODES)[number];
    export type ColumnExport = {
        mode: ExportMode;
        property?: string;
    };
    export const MARKDOWN_SCOPES: readonly ["checked", "tab", "all"];
    export type MarkdownScope = (typeof MARKDOWN_SCOPES)[number];
    export const IF_EXISTS: readonly ["overwrite-ours", "skip", "overwrite"];
    export type IfExists = (typeof IF_EXISTS)[number];
    export type MarkdownSettings = {
        scope: MarkdownScope;
        fileNameColumnId: number | null;
        ifExists: IfExists;
        tagsFromTabs: boolean;
        extraTags: string;
        source: boolean;
        header: string;
    };
    export type MarkdownState = {
        settings: MarkdownSettings | null;
        folder: string | null;
        columns: Record<number, ColumnExport>;
    };
    export type MarkdownExportInput = {
        rowIds: number[];
        settings: MarkdownSettings;
        columns: {
            id: number;
            export: ColumnExport;
        }[];
    };
    export type MarkdownExportResult = {
        folder: string;
        written: number;
        skipped: number;
        failed: number;
        error: string | null;
        path: string;
    };
    export type MenuCommand = 'saveAs' | 'importJson' | 'exportCsv' | 'exportJson' | 'exportMarkdown' | 'preferences' | 'plugins' | 'about' | 'devSeed';
    export type MenuNode = {
        kind: 'separator';
    } | {
        kind: 'item';
        id: string;
        label: string;
        sublabel?: string;
        accelerator?: string;
        shortcut?: string;
        enabled: boolean;
        checked?: boolean;
        submenu?: MenuNode[];
    };
    export type TitleBarColours = {
        color: string;
        symbolColor: string;
    };
    export type AppInfo = {
        version: string;
        settingsDir: string;
        logsDir: string;
        electron: string;
        os: string;
    };
    export const APP_FOLDERS: readonly ["settings", "logs"];
    export type AppFolder = (typeof APP_FOLDERS)[number];
    export type Theme = 'light' | 'dark' | 'system';
    export const MARKDOWN_KINDS: readonly ["h1", "h2", "h3", "h4", "h5", "h6", "bold", "italic", "strike", "list", "task", "code", "quote", "link", "rule"];
    export type MarkdownKind = (typeof MARKDOWN_KINDS)[number];
    export const HOTKEY_NAMES: readonly ["newRow", "newColumn", "saveAs", "toggleAssistant"];
    export type HotkeyName = (typeof HOTKEY_NAMES)[number];
    export const BUILTIN_PROVIDERS: readonly ["openrouter", "anthropic", "openai", "ollama"];
    export type BuiltinProvider = (typeof BUILTIN_PROVIDERS)[number];
    export type Provider = string;
    export const isBuiltinProvider: (id: string) => id is BuiltinProvider;
    export type ProviderInfo = {
        id: Provider;
        name: string;
        needsKey: boolean;
        addressEditable: boolean;
        defaultBaseUrl: string;
        keyUrl: string | null;
        suggested: string[];
        plugin: {
            id: string;
            name: string;
        } | null;
    };
    export type AssistantSettings = {
        provider: Provider;
        baseUrl: string;
        enabledModels: string[];
        defaultModel: string | null;
        fallbackContext: number;
        showMeter: boolean;
        showCosts: boolean;
    };
    export type ModelInfo = {
        id: string;
        name: string;
        contextLength: number | null;
        priceIn: number | null;
        priceOut: number | null;
        tools?: boolean;
    };
    export type AssistantStatus = {
        state: 'none' | 'checking' | 'ok' | 'failed';
        provider: Provider;
        reason?: string;
    };
    export type ConnectionInput = {
        provider: Provider;
        baseUrl: string;
        key?: string;
    };
    export type TestResult = {
        ok: boolean;
        message: string;
    };
    export type ChatMessage = {
        id: number;
        role: 'user' | 'assistant';
        content: string;
        context: string[];
        model: string | null;
        tokensIn: number | null;
        tokensOut: number | null;
        cost: number | null;
        costEstimated: boolean;
        createdAt: string;
    };
    export type AttachedFile = {
        id: string;
        name: string;
        chars: number;
    };
    export type SendInput = {
        tabId: number;
        text: string;
        rowIds: number[] | null;
        fileIds: string[];
        model: string;
        generation: number;
        skill?: SkillInput;
    };
    export type SkillInput = {
        name: string;
        plugin: string;
        prompt: string;
    };
    export const SKILL_PROMPT_CHARS = 20000;
    export const SKILL_CONTEXT_PREFIX = "/skill:";
    export type SendResult = {
        user: ChatMessage;
        reply: ChatMessage | null;
        error?: string;
        droppedMessages: number;
    };
    export type AssistantChunk = {
        tabId: number;
        generation: number;
        text: string;
        tool?: string;
    };
    export const TOOL_CONTEXT_PREFIX = "/tool:";
    export type ClaudeDesktopStatus = {
        state: 'off' | 'listening' | 'failed';
        reason?: string;
        calls: number;
        lastCall: string | null;
    };
    export type Settings = {
        theme: Theme;
        uiLanguage: UiLanguage;
        spellcheckLanguages: string[];
        markdownColour: string;
        markdownColourOverride: boolean;
        markdownColours: Partial<Record<MarkdownKind, string>>;
        searchHighlightColour: string;
        searchHighlightOverride: boolean;
        hotkeys: Record<HotkeyName, string>;
        pluginHotkeys: Record<string, string>;
        assistant: AssistantSettings;
        claudeDesktop: boolean;
    };
    export const DEFAULT_SETTINGS: Settings;
    export const FIXED_SHORTCUTS: {
        readonly 'CmdOrCtrl+O': "open";
        readonly 'CmdOrCtrl+,': "preferences";
        readonly 'CmdOrCtrl+A': "selectAll";
        readonly 'CmdOrCtrl+C': "copy";
        readonly 'CmdOrCtrl+X': "cut";
        readonly 'CmdOrCtrl+V': "paste";
        readonly 'CmdOrCtrl+Z': "undo";
        readonly 'CmdOrCtrl+Y': "redo";
        readonly 'CmdOrCtrl+Shift+Z': "redo";
        readonly 'CmdOrCtrl+F': "search";
        readonly 'Alt+F4': "closeWindow";
        readonly 'Alt+F': "menus";
        readonly 'Alt+E': "menus";
        readonly 'Alt+S': "menus";
        readonly 'Alt+D': "menus";
        readonly 'Alt+B': "menus";
        readonly 'Alt+P': "menus";
        readonly 'Alt+A': "menus";
        readonly 'Alt+C': "menus";
    };
    export type FixedShortcut = (typeof FIXED_SHORTCUTS)[keyof typeof FIXED_SHORTCUTS];
    export const fixedShortcut: (accelerator: string) => FixedShortcut | undefined;
    export const MAX_SPELLCHECK_LANGUAGES = 3;
    export type SpellcheckOption = {
        code: string;
        bundled: boolean;
    };
    export type ThemeSource = 'local' | 'vault';
    export type ThemeInfo = {
        id: string;
        name: string;
        source: ThemeSource;
        version?: string;
        author?: string;
    };
    export type ThemesState = {
        themes: ThemeInfo[];
        activeId: string | null;
        vault: string | null;
        vaultMissing: boolean;
    };
    export type ActiveTheme = {
        id: string;
        name: string;
        css: string;
    } | null;
    export const PLUGIN_API_VERSION = 1;
    export const SUPPORTED_PLUGIN_API_VERSIONS: readonly number[];
    export type PluginInfo = {
        folder: string;
        id?: string;
        name: string;
        version?: string;
        author?: string;
        description?: string;
        enabled: boolean;
        error?: string;
        aiUsage?: PluginAiUsage;
        offersTools?: boolean;
        desktopTools?: boolean;
    };
    export type PluginAiUsage = {
        cost: number;
        estimated: boolean;
        missing: boolean;
        requests: number;
    };
    export type PluginsState = {
        community: boolean;
        warned: boolean;
        restricted: boolean;
        claudeDesktop: boolean;
        plugins: PluginInfo[];
    };
    export type RunnablePlugin = {
        id: string;
        folder: string;
        name: string;
        version: string;
        entry: string;
    };
    export type PluginErrorReport = {
        id: string;
        phase: 'load' | 'onload' | 'onunload' | 'runtime';
        message: string;
    };
    export type PluginRequestInput = {
        url: string;
        method?: string;
        headers?: Record<string, string>;
        body?: string | Uint8Array;
    };
    export type PluginRequestResult = {
        status: number;
        headers: Record<string, string>;
        bytes: Uint8Array;
    };
    export type PluginFsEntry = {
        name: string;
        kind: 'file' | 'folder' | 'other';
    };
    export type PluginFileFilter = {
        name: string;
        extensions: string[];
    };
    export type PluginOpenDialogInput = {
        title?: string;
        filters?: PluginFileFilter[];
        multiple?: boolean;
        folders?: boolean;
    };
    export type PluginSaveDialogInput = {
        title?: string;
        defaultPath?: string;
        filters?: PluginFileFilter[];
    };
    export type PluginProviderInput = {
        id: string;
        name: string;
        baseUrl: string;
        needsKey?: boolean;
        keyUrl?: string;
        models?: PluginProviderModel[];
        suggested?: string[];
    };
    export type PluginAiMessage = {
        role: 'system' | 'user' | 'assistant';
        content: string;
    };
    export type PluginAiRequest = {
        messages: PluginAiMessage[];
        model?: string;
    };
    export type PluginAiResult = {
        text: string;
        model: string;
        tokensIn: number | null;
        tokensOut: number | null;
        cost: number | null;
        costEstimated: boolean;
    };
    export type PluginAiChunk = {
        requestId: string;
        text: string;
    };
    export const AI_ERROR_CODES: readonly ["no-provider", "no-model", "model-not-allowed", "too-large", "busy", "not-running"];
    export type AiErrorCode = (typeof AI_ERROR_CODES)[number];
    export const aiErrorText: (code: AiErrorCode, message: string) => string;
    export function parseAiError(text: string): {
        code: AiErrorCode | null;
        message: string;
    };
    export type PluginToolInput = {
        name: string;
        title?: string;
        description: string;
        inputSchema: Record<string, unknown>;
    };
    export const TOOL_RESULT_CHARS = 100000;
    export type PluginToolCall = {
        callId: string;
        pluginId: string;
        name: string;
        input: unknown;
    };
    export type PluginToolOutcome = {
        callId: string;
    } & ({
        ok: true;
        result: string;
    } | {
        ok: false;
        error: string;
    });
    export type PluginProviderModel = {
        id: string;
        name?: string;
        contextLength?: number;
        priceIn?: number;
        priceOut?: number;
    };
    export type Unsubscribe = () => void;
    export type Api = {
        file: {
            current(): Promise<FileInfo | null>;
            create(): Promise<FileInfo | null>;
            open(): Promise<FileInfo | null>;
            openRecent(path: string): Promise<FileInfo | null>;
            recent(): Promise<string[]>;
            load(): Promise<ReviewSnapshot>;
            saveAs(): Promise<FileInfo | null>;
            importJson(): Promise<FileInfo | null>;
            export(kind: ExportKind): Promise<ExportResult | null>;
            showInFolder(path: string): Promise<void>;
            onChanged(cb: (file: FileInfo | null) => void): Unsubscribe;
            onOpenRequest(cb: () => void): Unsubscribe;
            openRequested(): Promise<FileInfo | null>;
        };
        menu: {
            onCommand(cb: (command: MenuCommand) => void): Unsubscribe;
            get(): Promise<MenuNode[]>;
            onChanged(cb: (menu: MenuNode[]) => void): Unsubscribe;
            click(id: string, label: string): Promise<void>;
            setTitleBarColours(colours: TitleBarColours): Promise<void>;
        };
        markdown: {
            state(): Promise<MarkdownState>;
            chooseFolder(): Promise<string | null>;
            export(input: MarkdownExportInput): Promise<MarkdownExportResult | null>;
        };
        ui: {
            searchBar(): Promise<boolean>;
            setSearchBar(shown: boolean): Promise<void>;
            appInfo(): Promise<AppInfo>;
            openFolder(folder: AppFolder): Promise<void>;
            takeNotices(): Promise<string[]>;
            onNotice(cb: () => void): Unsubscribe;
        };
        spellcheck: {
            languages(): Promise<SpellcheckOption[]>;
        };
        settings: {
            get(): Promise<Settings>;
            update(settings: Settings): Promise<Settings>;
            previewTheme(theme: Theme): Promise<void>;
            previewLanguage(language: UiLanguage): Promise<void>;
        };
        i18n: {
            locale(): Promise<ActiveLocale>;
            onChange(cb: (locale: ActiveLocale) => void): Unsubscribe;
        };
        theme: {
            isDark(): Promise<boolean>;
            onChange(cb: (dark: boolean) => void): Unsubscribe;
        };
        themes: {
            list(): Promise<ThemesState>;
            active(): Promise<ActiveTheme>;
            setActive(id: string | null): Promise<ThemesState>;
            add(): Promise<ThemesState | null>;
            delete(id: string): Promise<ThemesState>;
            chooseVault(): Promise<ThemesState | null>;
            clearVault(): Promise<ThemesState>;
            openFolder(): Promise<void>;
            onActiveChange(cb: (theme: ActiveTheme) => void): Unsubscribe;
        };
        plugins: {
            list(): Promise<PluginsState>;
            setEnabled(folder: string, enabled: boolean): Promise<PluginsState>;
            setCommunity(on: boolean): Promise<PluginsState>;
            endRestricted(): Promise<PluginsState>;
            delete(folder: string): Promise<PluginsState>;
            openFolder(): Promise<void>;
            runnable(): Promise<RunnablePlugin[]>;
            reportError(report: PluginErrorReport): Promise<void>;
            resetAiUsage(id: string): Promise<PluginsState>;
            setDesktopTools(id: string, on: boolean): Promise<PluginsState>;
            onInfoChange(cb: () => void): Unsubscribe;
        };
        columns: {
            create(input: ColumnCreateInput): Promise<Column[]>;
            update(input: ColumnUpdateInput): Promise<Column>;
            delete(id: number): Promise<Column[]>;
            reorder(ids: number[]): Promise<Column[]>;
        };
        rows: {
            create(input?: RowCreateInput): Promise<Row>;
            updateCell(rowId: number, columnId: number, value: CellValue, generation?: number): Promise<Row>;
            setHeight(rowId: number, height: number): Promise<void>;
            setChecked(rowIds: number[], checked: boolean): Promise<void>;
            checkAll(checked: boolean): Promise<void>;
            delete(rowIds: number[]): Promise<RowsDeleteResult>;
            tabUsage(rowIds: number[]): Promise<TabUsage>;
        };
        tabs: {
            create(input: TabCreateInput): Promise<Tab>;
            update(input: TabUpdateInput): Promise<Tab>;
            delete(id: number): Promise<void>;
            reorder(ids: number[]): Promise<Tab[]>;
            addRows(tabId: number, rowIds: number[]): Promise<Tab>;
            removeRows(tabId: number, rowIds: number[]): Promise<Tab>;
            setActive(tabId: number): Promise<void>;
        };
        assistant: {
            status(): Promise<AssistantStatus>;
            recheck(): Promise<AssistantStatus>;
            providers(): Promise<ProviderInfo[]>;
            onProvidersChange(cb: (providers: ProviderInfo[]) => void): Unsubscribe;
            onStatusChange(cb: (status: AssistantStatus) => void): Unsubscribe;
            test(input: ConnectionInput): Promise<TestResult>;
            hasKey(provider: Provider): Promise<boolean>;
            setKey(provider: Provider, key: string | null): Promise<void>;
            fetchModels(input: ConnectionInput): Promise<ModelInfo[]>;
            models(): Promise<ModelInfo[]>;
            messages(tabId: number): Promise<ChatMessage[]>;
            clear(tabId: number): Promise<void>;
            attach(): Promise<AttachedFile[]>;
            detach(id: string): Promise<void>;
            send(input: SendInput): Promise<SendResult>;
            stop(tabId: number): Promise<void>;
            onChunk(cb: (chunk: AssistantChunk) => void): Unsubscribe;
        };
        pluginApi: {
            loadData(id: string): Promise<unknown>;
            saveData(id: string, data: unknown): Promise<void>;
            fileGet(id: string, key: string, generation: number): Promise<unknown>;
            fileSet(id: string, key: string, value: unknown, generation: number): Promise<void>;
            fileDelete(id: string, key: string, generation: number): Promise<void>;
            fileKeys(id: string, generation: number): Promise<string[]>;
            request(id: string, input: PluginRequestInput): Promise<PluginRequestResult>;
            fsRead(id: string, path: string): Promise<Uint8Array>;
            fsWrite(id: string, path: string, data: Uint8Array): Promise<void>;
            fsList(id: string, path: string): Promise<PluginFsEntry[]>;
            fsExists(id: string, path: string): Promise<boolean>;
            fsMkdir(id: string, path: string): Promise<void>;
            openDialog(id: string, input: PluginOpenDialogInput): Promise<string[] | null>;
            saveDialog(id: string, input: PluginSaveDialogInput): Promise<string | null>;
            setProviders(id: string, providers: PluginProviderInput[]): Promise<void>;
            aiComplete(id: string, requestId: string, request: PluginAiRequest, stream: boolean): Promise<PluginAiResult>;
            aiCancel(id: string, requestId: string): Promise<void>;
            onAiChunk(cb: (chunk: PluginAiChunk) => void): Unsubscribe;
            setTools(id: string, tools: PluginToolInput[]): Promise<void>;
            onToolCall(cb: (call: PluginToolCall) => void): Unsubscribe;
            onToolCancel(cb: (callId: string) => void): Unsubscribe;
            toolResult(outcome: PluginToolOutcome): Promise<void>;
        };
        claudeDesktop: {
            status(): Promise<ClaudeDesktopStatus>;
            onStatusChange(cb: (status: ClaudeDesktopStatus) => void): Unsubscribe;
            saveExtension(): Promise<string | null>;
        };
        dev?: {
            seed(count: number): Promise<void>;
        };
    };
}
declare module "shared/pluginApi" {
    import type { AiErrorCode, CellValue, ColumnType, ListStyle, PluginFsEntry, PluginAiMessage, PluginAiResult, PluginOpenDialogInput, PluginProviderInput, PluginProviderModel, PluginRequestInput, PluginToolInput, PluginSaveDialogInput, TabType } from "shared/ipc";
    export type Dispose = () => void;
    export type PluginColumn = {
        readonly id: number;
        readonly label: string;
        readonly type: ColumnType;
        readonly choices?: readonly {
            readonly id: string;
            readonly label: string;
        }[];
        readonly min?: number;
        readonly max?: number;
        readonly listStyle?: ListStyle;
    };
    export type PluginTab = {
        readonly id: number;
        readonly label: string;
        readonly type: TabType;
        readonly rowCount: number;
    };
    export type PluginRow = {
        readonly id: number;
        readonly checked: boolean;
        readonly text: Readonly<Record<string, string>>;
        readonly values: Readonly<Record<string, CellValue>>;
    };
    export type RowScope = 'shown' | 'checked' | 'all';
    export type ReviewReader = {
        isOpen(): boolean;
        fileName(): string | null;
        getColumns(): PluginColumn[];
        getTabs(): PluginTab[];
        getActiveTab(): PluginTab | null;
        getRows(options?: {
            tab?: number;
            scope?: RowScope;
        }): PluginRow[];
        getRowIds(options?: {
            tab?: number;
            scope?: RowScope;
        }): number[];
        getRow(id: number): PluginRow | null;
    };
    export type PluginEvents = {
        fileOpened: {
            name: string;
        };
        fileClosed: Record<string, never>;
        tabChanged: {
            tabId: number;
        };
        tabsChanged: Record<string, never>;
        viewChanged: {
            tabId: number;
        };
        rowsChanged: {
            rowIds: number[];
        };
        columnsChanged: Record<string, never>;
        checksChanged: {
            rowIds: number[];
        };
        themeChanged: {
            dark: boolean;
        };
        languageChanged: {
            language: string;
        };
    };
    export type PluginEventName = keyof PluginEvents;
    export const PLUGIN_EVENTS: readonly PluginEventName[];
    export type PluginCommand = {
        id: string;
        name: string;
        hotkey?: string;
        run(): void | Promise<void>;
    };
    export type RowMenuContext = {
        rowId: number;
        tabId: number;
        checkedRowIds: number[];
    };
    export type RowMenuItem = {
        id: string;
        title: string;
        run(context: RowMenuContext): void | Promise<void>;
    };
    export type PanelSpec = {
        id: string;
        title: string;
        onOpen(el: HTMLElement, tabId: number): void;
        onClose?(el: HTMLElement): void;
    };
    export type PanelHandle = {
        readonly el: HTMLElement;
        open(): void;
        close(): void;
        toggle(): void;
        isOpen(): boolean;
        setTitle(title: string): void;
        dispose: Dispose;
    };
    export type ConfirmOptions = {
        title: string;
        message?: string;
        confirmText?: string;
        cancelText?: string;
    };
    export type { PluginFsEntry, PluginOpenDialogInput, PluginSaveDialogInput };
    export type PluginUi = {
        notice(text: string): void;
        confirm(options: ConfirmOptions): Promise<boolean>;
        addRowMenuItem(item: RowMenuItem): Dispose;
        addStatusBarItem(): {
            el: HTMLElement;
            dispose: Dispose;
        };
        addPanel(panel: PanelSpec): PanelHandle;
        openDialog(options?: PluginOpenDialogInput): Promise<string[] | null>;
        saveDialog(options?: PluginSaveDialogInput): Promise<string | null>;
    };
    export type PluginStorage = {
        load(): Promise<unknown>;
        save(data: unknown): Promise<void>;
    };
    export type PluginFileStorage = {
        get(key: string): Promise<unknown>;
        set(key: string, value: unknown): Promise<void>;
        delete(key: string): Promise<void>;
        keys(): Promise<string[]>;
    };
    export type RequestUrlParam = PluginRequestInput & {
        contentType?: string;
        throw?: boolean;
    };
    export type RequestUrlResponse = {
        readonly status: number;
        readonly headers: Readonly<Record<string, string>>;
        readonly bytes: Uint8Array;
        readonly text: string;
        readonly json: unknown;
    };
    export type PluginFs = {
        readText(path: string): Promise<string>;
        readBytes(path: string): Promise<Uint8Array>;
        writeText(path: string, text: string): Promise<void>;
        writeBytes(path: string, bytes: Uint8Array): Promise<void>;
        list(path: string): Promise<PluginFsEntry[]>;
        exists(path: string): Promise<boolean>;
        mkdir(path: string): Promise<void>;
    };
    export type { AiErrorCode, PluginProviderInput, PluginProviderModel, PluginToolInput };
    export type AiMessage = PluginAiMessage;
    export type AiRequest = {
        messages?: AiMessage[];
        prompt?: string;
        system?: string;
        model?: string;
        signal?: AbortSignal;
    };
    export type AiResult = PluginAiResult;
    export type ToolContext = {
        review: ReviewReader;
        signal: AbortSignal;
    };
    export type PluginTool = PluginToolInput & {
        run(input: unknown, context: ToolContext): unknown;
    };
    export type PluginSkill = {
        id: string;
        name: string;
        description?: string;
        prompt: string;
    };
    export type PluginAi = {
        complete(request: AiRequest): Promise<AiResult>;
        stream(request: AiRequest, onText: (text: string) => void): Promise<AiResult>;
        registerProvider(provider: PluginProviderInput): Dispose;
        registerTool(tool: PluginTool): Dispose;
        registerSkill(skill: PluginSkill): Dispose;
    };
    export type SettingsSection = {
        render(el: HTMLElement): void | (() => void);
    };
    export type PluginApp = {
        readonly apiVersion: number;
        readonly appVersion: string;
        readonly app: {
            language(): string;
            isDark(): boolean;
        };
        readonly review: ReviewReader;
        readonly events: {
            on<K extends PluginEventName>(name: K, listener: (payload: PluginEvents[K]) => void): Dispose;
        };
        readonly commands: {
            register(command: PluginCommand): Dispose;
            setName(id: string, name: string): void;
        };
        readonly ui: PluginUi;
        readonly settings: {
            addSection(section: SettingsSection): Dispose;
        };
        readonly storage: PluginStorage;
        readonly fileStorage: PluginFileStorage;
        requestUrl(request: string | RequestUrlParam): Promise<RequestUrlResponse>;
        readonly fs: PluginFs;
        readonly ai: PluginAi;
    };
    export type PluginManifest = {
        readonly id: string;
        readonly name: string;
        readonly version: string;
    };
    export const CONTRIBUTION_ID: RegExp;
    export const commandKey: (pluginId: string, commandId: string) => string;
}
declare module "renderer/src/plugins/Plugin" {
    import type { Dispose, PluginApp, PluginCommand, PluginManifest } from "shared/pluginApi";
    export type { PluginApp, PluginManifest };
    export class Plugin {
        readonly app: PluginApp;
        readonly manifest: PluginManifest;
        constructor(app: PluginApp, manifest: PluginManifest);
        onload(ra: PluginApp): void | Promise<void>;
        onunload(): void;
        register(cleanup: () => void): void;
        registerDomEvent(target: Window | Document | HTMLElement, type: string, listener: (event: Event) => void, options?: boolean | AddEventListenerOptions): void;
        registerInterval(id: number): number;
        addCommand(command: PluginCommand): Dispose;
        registerEvent(dispose: Dispose): void;
        loadData(): Promise<unknown>;
        saveData(data: unknown): Promise<void>;
    }
    export function runCleanups(plugin: Plugin, onError: (err: unknown) => void): void;
    export const API_VERSION = 1;
}

declare module 'review-assistant' {
  export { Plugin } from 'renderer/src/plugins/Plugin'
  export type * from 'shared/pluginApi'
  export type { CellValue, ColumnType, ListStyle, TabType } from 'shared/ipc'
  export const apiVersion: number
}
