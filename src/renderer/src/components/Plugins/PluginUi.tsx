import { XIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Tab } from '../../../../shared/ipc'
import { useT } from '../../lib/i18n'
import { pluginRuntime, usePluginRuntime } from '../../plugins'
import type { RegisteredPanel, RegisteredSection } from '../../plugins/runtime'
import { reviewStore } from '../../store'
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

// Where plugins' own elements appear in the app (spec §15): their panel, status-bar items,
// confirm dialogs and settings sections. A plugin draws into an element it was given; these
// components only place that element on the page.

// Puts a plugin's element inside this div while it's shown.
function ElementSlot({
  el,
  className
}: {
  el: HTMLElement
  className?: string
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const host = ref.current
    host?.appendChild(el)
    return () => {
      if (host && el.parentNode === host) host.removeChild(el)
    }
  }, [el])
  return <div ref={ref} className={className} />
}

const DEFAULT_WIDTH = 300
const MIN_WIDTH = 200
const MIN_TABLE = 320
const clampWidth = (w: number): number =>
  Math.round(Math.max(MIN_WIDTH, Math.min(w, window.innerWidth - MIN_TABLE)))

// The plugin panel open in this tab, if its plugin is running (beside the table, left of
// the assistant). Each tab remembers its panel and width (TabView.pluginPanel).
export function PluginPanel({ tab }: { tab: Tab }): React.JSX.Element | null {
  const key = tab.view.pluginPanel
  const panel = usePluginRuntime((s) => s.panels.find((p) => p.key === key))
  if (!panel) return null
  return <PanelFrame key={panel.key} panel={panel} tab={tab} />
}

function PanelFrame({ panel, tab }: { panel: RegisteredPanel; tab: Tab }): React.JSX.Element {
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const width = dragWidth ?? clampWidth(tab.view.pluginPanelWidth ?? DEFAULT_WIDTH)
  const t = useT()

  // The plugin hears when its panel is shown and hidden (ElementSlot has placed it first).
  // Not when only its title changes (setTitle keeps the same callbacks).
  const { onOpen, onClose } = panel
  useEffect(() => {
    onOpen(tab.id)
    return () => onClose()
  }, [onOpen, onClose, tab.id])

  const startDrag = (e: React.PointerEvent<HTMLDivElement>): void => {
    const handle = e.currentTarget
    handle.setPointerCapture(e.pointerId)
    const startX = e.clientX
    const startW = width
    let w = startW
    const move = (ev: PointerEvent): void => {
      w = clampWidth(startW - (ev.clientX - startX))
      setDragWidth(w)
    }
    const end = (): void => {
      handle.removeEventListener('pointermove', move)
      if (w !== startW) reviewStore.getState().setView(tab.id, { pluginPanelWidth: w })
      setDragWidth(null)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('lostpointercapture', end, { once: true })
  }

  return (
    <aside
      className="relative flex shrink-0 flex-col border-l bg-background"
      style={{ width }}
      aria-label={panel.title}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t('pluginUi.resize')}
        className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize hover:bg-ring/30"
        onPointerDown={startDrag}
      />
      <header className="flex items-center gap-1.5 border-b px-2 py-1.5 text-sm">
        <span className="min-w-0 flex-1 truncate font-medium" title={panel.pluginName}>
          {panel.title}
        </span>
        <button
          aria-label={t('pluginUi.closePanel')}
          className="rounded-sm p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          onClick={() => pluginRuntime.closePanel(tab.id)}
        >
          <XIcon className="size-4" />
        </button>
      </header>
      <ElementSlot el={panel.el} className="min-h-0 flex-1 overflow-auto p-2 text-sm select-text" />
    </aside>
  )
}

export function PluginStatusItems(): React.JSX.Element {
  const items = usePluginRuntime((s) => s.statusItems)
  return (
    <>
      {items.map((item) => (
        <ElementSlot key={item.key} el={item.el} className="flex items-center" />
      ))}
    </>
  )
}

// A plugin's ra.ui.confirm: one at a time, in the order asked.
export function PluginConfirm(): React.JSX.Element | null {
  const request = usePluginRuntime((s) => s.confirms[0])
  const t = useT()
  if (!request) return null
  return (
    <AlertDialog open onOpenChange={(open) => !open && request.resolve(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{request.title}</AlertDialogTitle>
          <AlertDialogDescription className="grid gap-2">
            {request.message && <span className="whitespace-pre-wrap">{request.message}</span>}
            <span className="text-xs">{t('pluginUi.askedBy', { name: request.pluginName })}</span>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => request.resolve(false)}>
            {request.cancelText ?? t('common.cancel')}
          </AlertDialogCancel>
          <AlertDialogAction onClick={() => request.resolve(true)}>
            {request.confirmText ?? t('common.ok')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// Settings > Plugins: each running plugin's own sections, under its name.
export function PluginSettingsSections(): React.JSX.Element | null {
  const sections = usePluginRuntime((s) => s.sections)
  const t = useT()
  if (sections.length === 0) return null
  const byPlugin = new Map<string, RegisteredSection[]>()
  for (const s of sections) byPlugin.set(s.pluginName, [...(byPlugin.get(s.pluginName) ?? []), s])
  return (
    <section className="grid gap-3">
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {t('pluginUi.settings')}
      </h3>
      {[...byPlugin].map(([name, list]) => (
        <div key={name} className="grid gap-2 rounded-md border p-3">
          <h4 className="text-sm font-medium">{name}</h4>
          {list.map((section) => (
            <SectionSlot key={section.key} section={section} />
          ))}
        </div>
      ))}
    </section>
  )
}

// A fresh element each time the dialog shows the section; its clean-up runs on close.
function SectionSlot({ section }: { section: RegisteredSection }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const host = ref.current
    if (!host) return
    const el = document.createElement('div')
    el.className = 'plugin-settings text-sm'
    host.appendChild(el)
    section.render(el)
    return () => {
      section.close(el)
      el.remove()
    }
  }, [section])
  return <div ref={ref} />
}
