import { useEffect, useState } from 'react'
import { formatUsd } from '../../../../shared/assistant'
import type { PluginAiUsage, PluginInfo, PluginsState, ThemesState } from '../../../../shared/ipc'
import { syncPlugins, usePluginHost } from '../../plugins'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '../ui/alert-dialog'
import { Button } from '../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '../ui/dialog'
import { Label } from '../ui/label'
import { useT } from '../../lib/i18n'
import { PluginSettingsSections } from '../Plugins/PluginUi'

// Settings > Plugins (spec §12.1, §15): the Obsidian theme, and community plugins. Every
// change applies and is saved at once (plugins load or unload straight away), so there's
// only a Close button. Light/Dark/System stays in Preferences.

const reason = (err: unknown): string =>
  String(err instanceof Error ? err.message : err).replace(/^.*Error: /, '')
const selectClass = 'h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm'
const DEFAULT = '' // the picker's value for Default

type Deleting =
  { kind: 'theme'; id: string; name: string } | { kind: 'plugin'; folder: string; name: string }

export function PluginsDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [themes, setThemes] = useState<ThemesState | null>(null)
  const [plugins, setPluginsState] = useState<PluginsState | null>(null)
  const [warning, setWarning] = useState(false)
  const [deleting, setDeleting] = useState<Deleting | null>(null)
  const [error, setError] = useState<string | null>(null)
  const t = useT()

  // Runs a request; a result replaces the list, null (cancelled) leaves it, and an error
  // is shown under the sections.
  const run = <T,>(request: Promise<T | null>, apply: (value: T) => void): void => {
    setError(null)
    request.then((value) => value !== null && apply(value)).catch((err) => setError(reason(err)))
  }
  // Every plugin change is followed by the page's plugin host catching up.
  const setPlugins = (state: PluginsState): void => {
    setPluginsState(state)
    void syncPlugins()
  }
  const refreshPlugins = (): void => run(window.api.plugins.list(), setPlugins)
  const setCommunity = (on: boolean): void => {
    if (on && !plugins?.warned) setWarning(true)
    else run(window.api.plugins.setCommunity(on), setPlugins)
  }

  useEffect(() => {
    const failed = (err: unknown): void => setError(reason(err))
    window.api.themes.list().then(setThemes).catch(failed)
    window.api.plugins.list().then(setPluginsState).catch(failed)
    // A plugin's AI calls keep adding to its total while the dialog is open, and a plugin
    // that has just started may offer tools.
    return window.api.plugins.onInfoChange(() => {
      window.api.plugins.list().then(setPluginsState).catch(failed)
    })
  }, [])

  const active = themes?.themes.find((x) => x.id === themes.activeId)

  const confirmDelete = (): void => {
    if (!deleting) return
    if (deleting.kind === 'theme') run(window.api.themes.delete(deleting.id), setThemes)
    else run(window.api.plugins.delete(deleting.folder), setPlugins)
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('plugins.title')}</DialogTitle>
          <DialogDescription>{t('plugins.description')}</DialogDescription>
        </DialogHeader>

        <section className="grid gap-3">
          <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {t('preferences.theme')}
          </h3>
          {themes && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Label htmlFor="plugins-theme" className="w-16 shrink-0">
                  {t('preferences.theme')}
                </Label>
                <select
                  id="plugins-theme"
                  className={selectClass}
                  value={themes.activeId ?? DEFAULT}
                  onChange={(e) =>
                    run(window.api.themes.setActive(e.target.value || null), setThemes)
                  }
                >
                  <option value={DEFAULT}>{t('plugins.defaultTheme')}</option>
                  {themes.themes.map((theme) => (
                    <option key={theme.id} value={theme.id}>
                      {theme.source === 'vault'
                        ? t('plugins.fromVault', { name: theme.name })
                        : theme.name}
                      {theme.version ? ` · ${theme.version}` : ''}
                    </option>
                  ))}
                </select>
                <Button variant="outline" onClick={() => run(window.api.themes.add(), setThemes)}>
                  {t('plugins.addTheme')}
                </Button>
                <Button
                  variant="outline"
                  disabled={active?.source !== 'local'}
                  title={active?.source === 'vault' ? t('plugins.vaultReadOnly') : undefined}
                  onClick={() =>
                    active && setDeleting({ kind: 'theme', id: active.id, name: active.name })
                  }
                >
                  {t('common.delete')}
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-16 shrink-0 font-medium">{t('plugins.vault')}</span>
                <span
                  className={`min-w-0 flex-1 truncate ${themes.vault ? '' : 'text-muted-foreground'}`}
                  title={themes.vault ?? undefined}
                >
                  {themes.vault ?? t('plugins.noVault')}
                  {themes.vaultMissing && (
                    <span className="text-destructive"> {t('plugins.vaultMissing')}</span>
                  )}
                </span>
                <Button
                  variant="outline"
                  onClick={() => run(window.api.themes.chooseVault(), setThemes)}
                >
                  {t('markdownExport.choose')}
                </Button>
                <Button
                  variant="ghost"
                  disabled={!themes.vault}
                  onClick={() => run(window.api.themes.clearVault(), setThemes)}
                >
                  {t('plugins.clear')}
                </Button>
              </div>

              <p className="text-xs text-muted-foreground">
                {t('plugins.coloursOnly')}{' '}
                <button
                  className="underline hover:text-foreground"
                  onClick={() => run(window.api.themes.openFolder(), () => {})}
                >
                  {t('plugins.openThemes')}
                </button>
              </p>
            </>
          )}
        </section>

        <section className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {t('plugins.title')}
            </h3>
            <div className="ml-auto flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" onClick={refreshPlugins}>
                {t('assistantSettings.refresh')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => run(window.api.plugins.openFolder(), () => {})}
              >
                {t('plugins.openPlugins')}
              </Button>
            </div>
          </div>
          {plugins && (
            <>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={plugins.community}
                  onChange={(e) => setCommunity(e.target.checked)}
                />
                <span className="font-medium">{t('plugins.community')}</span>
                <span className="text-muted-foreground">{t('plugins.communityHint')}</span>
              </label>
              {plugins.restricted && plugins.community && (
                <div
                  role="status"
                  className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm"
                >
                  <span className="flex-1">{t('plugins.restricted')}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => run(window.api.plugins.endRestricted(), setPlugins)}
                  >
                    {t('plugins.endRestricted')}
                  </Button>
                </div>
              )}
              <PluginTable
                plugins={plugins.plugins}
                active={plugins.community && !plugins.restricted}
                onToggle={(p, enabled) =>
                  run(window.api.plugins.setEnabled(p.folder, enabled), setPlugins)
                }
                onDelete={(p) => setDeleting({ kind: 'plugin', folder: p.folder, name: p.name })}
                onResetAi={(id) => run(window.api.plugins.resetAiUsage(id), setPluginsState)}
                claudeDesktop={plugins.claudeDesktop}
                onDesktopTools={(id, on) =>
                  run(window.api.plugins.setDesktopTools(id, on), setPluginsState)
                }
              />
            </>
          )}
        </section>

        <PluginSettingsSections />

        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button onClick={onClose}>{t('common.close')}</Button>
        </DialogFooter>
      </DialogContent>

      <AlertDialog open={warning} onOpenChange={setWarning}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('plugins.warningTitle')}</AlertDialogTitle>
            <AlertDialogDescription className="grid gap-2">
              <span>{t('plugins.warningAccess')}</span>
              <span>{t('plugins.warningTrust')}</span>
              <span>{t('plugins.warningRestricted')}</span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => run(window.api.plugins.setCommunity(true), setPlugins)}
            >
              {t('plugins.turnOn')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t(deleting?.kind === 'theme' ? 'plugins.deleteTheme' : 'plugins.deletePlugin', {
                name: deleting?.name ?? ''
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('plugins.recycleBin')}
              {deleting?.kind === 'theme' && ` ${t('plugins.backToDefault')}`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete}>{t('common.delete')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  )
}

// What the plugin's ra.ai calls have cost so far (spec §15), with a reset.
function AiUsage(props: { usage: PluginAiUsage; onReset(): void }): React.JSX.Element {
  const t = useT()
  const { cost, estimated, missing, requests } = props.usage
  const parts = {
    cost: formatUsd(cost),
    requests: t('plugins.aiRequests', { count: requests })
  }
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
      <span>
        {cost === 0 && missing
          ? t('plugins.aiUsageUnknown', { requests: parts.requests })
          : t(estimated ? 'plugins.aiUsageEstimated' : 'plugins.aiUsage', parts)}
        {missing && cost > 0 && ` (${t('plugins.aiCostUnknown')})`}
      </span>
      <button type="button" className="underline hover:text-foreground" onClick={props.onReset}>
        {t('plugins.resetAiUsage')}
      </button>
    </span>
  )
}

// "Offer tools to Claude Desktop" (spec §15): shown while the plugin offers assistant
// tools, or while it's on (so it can be turned off with the plugin stopped).
function DesktopTools(props: {
  on: boolean
  connected: boolean
  onChange(on: boolean): void
}): React.JSX.Element {
  const t = useT()
  return (
    <span className="mt-1 block text-xs text-muted-foreground">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={props.on}
          onChange={(e) => props.onChange(e.target.checked)}
        />
        <span>{t('plugins.desktopTools')}</span>
      </label>
      {props.on && (
        <span className="block">
          {t(props.connected ? 'plugins.desktopToolsHint' : 'plugins.desktopToolsOff')}
        </span>
      )}
    </span>
  )
}

function PluginTable(props: {
  plugins: PluginInfo[]
  active: boolean // community plugins on and not restricted: enabled plugins run
  onToggle(plugin: PluginInfo, enabled: boolean): void
  onDelete(plugin: PluginInfo): void
  onResetAi(id: string): void
  claudeDesktop: boolean // Preferences > Connect to Claude Desktop is on
  onDesktopTools(id: string, on: boolean): void
}): React.JSX.Element {
  const t = useT()
  const loaded = usePluginHost((s) => s.loaded)
  const errors = usePluginHost((s) => s.errors)
  if (props.plugins.length === 0) {
    return (
      <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
        {t('plugins.none')}
      </p>
    )
  }
  return (
    <div className="max-h-64 overflow-auto rounded-md border">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">{t('tabs.name')}</th>
            <th className="px-3 py-2 font-medium">{t('about.version')}</th>
            <th className="px-3 py-2 font-medium">{t('plugins.author')}</th>
            <th className="px-3 py-2 font-medium">{t('plugins.descriptionColumn')}</th>
            <th className="px-3 py-2 font-medium">{t('plugins.enabled')}</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {props.plugins.map((p) => (
            <tr key={p.folder} className="border-t align-top">
              <td className="px-3 py-2 font-medium">{p.name}</td>
              <td className="px-3 py-2">{p.version ?? '–'}</td>
              <td className="px-3 py-2">{p.author ?? '–'}</td>
              <td className="px-3 py-2">
                {p.error ? (
                  <span className="text-destructive">{p.error}</span>
                ) : (
                  (p.description ?? '')
                )}
                {p.id && errors[p.id] && (
                  <span className="mt-1 block text-destructive">
                    {t('plugins.failed', { reason: errors[p.id] })}
                  </span>
                )}
                {p.id && p.aiUsage && (
                  <AiUsage usage={p.aiUsage} onReset={() => props.onResetAi(p.id!)} />
                )}
                {p.id && (p.offersTools || p.desktopTools) && (
                  <DesktopTools
                    on={p.desktopTools === true}
                    connected={props.claudeDesktop}
                    onChange={(on) => props.onDesktopTools(p.id!, on)}
                  />
                )}
              </td>
              <td className="px-3 py-2">
                <input
                  type="checkbox"
                  aria-label={t('assistantSettings.enable', { name: p.name })}
                  checked={p.enabled}
                  disabled={p.error !== undefined}
                  onChange={(e) => props.onToggle(p, e.target.checked)}
                />
                {props.active && p.enabled && p.id && loaded.includes(p.id) && (
                  <span className="ml-2 text-xs text-muted-foreground">{t('plugins.running')}</span>
                )}
              </td>
              <td className="px-3 py-2 text-right">
                <Button size="xs" variant="ghost" onClick={() => props.onDelete(p)}>
                  {t('common.delete')}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
