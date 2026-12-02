import { Plugin, type PluginApp, type PluginColumn, type RowScope } from 'review-assistant'

// Word count: a side panel that counts the words in the active tab's text and list
// columns, per column and in total, and updates as you type. Built from the plugin
// template; it uses the read API, events, a panel, a command and a settings section.

type Settings = { scope: RowScope }
const DEFAULT_SETTINGS: Settings = { scope: 'shown' }

// The plugin translates its own text, following the app's language.
const TEXT = {
  en: {
    title: 'Word count',
    toggle: 'Show or hide word count',
    noFile: 'No review is open.',
    noColumns: 'This review has no text columns.',
    rows: (n: number) => `${n} ${n === 1 ? 'row' : 'rows'}`,
    total: 'Total',
    perRow: 'Average per row',
    column: 'Column',
    words: 'Words',
    unit: 'words',
    countRows: 'Rows to count',
    shown: 'The rows shown (filters and search)',
    checked: 'Checked rows',
    all: 'All rows of the tab'
  },
  de: {
    title: 'Wortanzahl',
    toggle: 'Wortanzahl ein- oder ausblenden',
    noFile: 'Keine Review ist geöffnet.',
    noColumns: 'Diese Review hat keine Textspalten.',
    rows: (n: number) => `${n} ${n === 1 ? 'Zeile' : 'Zeilen'}`,
    total: 'Gesamt',
    perRow: 'Durchschnitt pro Zeile',
    column: 'Spalte',
    words: 'Wörter',
    unit: 'Wörter',
    countRows: 'Gezählte Zeilen',
    shown: 'Die angezeigten Zeilen (Filter und Suche)',
    checked: 'Markierte Zeilen',
    all: 'Alle Zeilen des Tabs'
  },
  fr: {
    title: 'Nombre de mots',
    toggle: 'Afficher ou masquer le nombre de mots',
    noFile: 'Aucune revue n’est ouverte.',
    noColumns: 'Cette revue n’a pas de colonnes de texte.',
    rows: (n: number) => `${n} ${n <= 1 ? 'ligne' : 'lignes'}`,
    total: 'Total',
    perRow: 'Moyenne par ligne',
    column: 'Colonne',
    words: 'Mots',
    unit: 'mots',
    countRows: 'Lignes comptées',
    shown: 'Les lignes affichées (filtres et recherche)',
    checked: 'Lignes cochées',
    all: 'Toutes les lignes de l’onglet'
  },
  es: {
    title: 'Recuento de palabras',
    toggle: 'Mostrar u ocultar el recuento de palabras',
    noFile: 'No hay ninguna revisión abierta.',
    noColumns: 'Esta revisión no tiene columnas de texto.',
    rows: (n: number) => `${n} ${n === 1 ? 'fila' : 'filas'}`,
    total: 'Total',
    perRow: 'Media por fila',
    column: 'Columna',
    words: 'Palabras',
    unit: 'palabras',
    countRows: 'Filas contadas',
    shown: 'Las filas mostradas (filtros y búsqueda)',
    checked: 'Filas marcadas',
    all: 'Todas las filas de la pestaña'
  }
}
type Text = (typeof TEXT)['en']

// Words as the language rules see them, rather than splitting on spaces: "don't" is one
// word, "meta-analysis" two, and punctuation none.
const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' })
function countWords(text: string): number {
  let n = 0
  for (const s of segmenter.segment(text)) if (s.isWordLike) n++
  return n
}

export default class WordCount extends Plugin {
  settings: Settings = { ...DEFAULT_SETTINGS }
  private visible: HTMLElement | null = null // the panel's element while it's shown
  private pending = false
  // Words per row, one count per counted column (in getColumns order). Typing changes one
  // row at a time, so only that row is counted again; a large review stays smooth.
  private counts = new Map<number, number[]>()

  async onload(ra: PluginApp): Promise<void> {
    const saved = (await this.loadData()) as Partial<Settings> | null
    this.settings = { ...DEFAULT_SETTINGS, ...saved }

    const panel = ra.ui.addPanel({
      id: 'word-count',
      title: this.text().title,
      onOpen: (el) => {
        this.visible = el
        this.render()
      },
      onClose: () => {
        this.visible = null
      }
    })

    this.addCommand({
      id: 'toggle',
      name: this.text().toggle,
      hotkey: 'CmdOrCtrl+Alt+W', // used only if no other hotkey has it
      run: () => panel.toggle()
    })

    // Follow the app's language (renaming in place keeps the command's hotkey).
    ra.events.on('languageChanged', () => {
      ra.commands.setName('toggle', this.text().toggle)
      panel.setTitle(this.text().title)
      this.schedule()
    })

    // What makes the cached counts out of date.
    ra.events.on('rowsChanged', ({ rowIds }) => rowIds.forEach((id) => this.counts.delete(id)))
    for (const event of ['fileOpened', 'fileClosed', 'columnsChanged'] as const)
      ra.events.on(event, () => this.counts.clear())

    // Anything that can change what the panel shows. Edits arrive while typing, so the
    // work is batched to once per frame.
    for (const event of [
      'fileOpened',
      'fileClosed',
      'tabChanged',
      'tabsChanged',
      'viewChanged',
      'rowsChanged',
      'columnsChanged',
      'checksChanged'
    ] as const)
      ra.events.on(event, () => this.schedule())

    ra.settings.addSection({ render: (el) => this.renderSettings(el) })
  }

  private text(): Text {
    const language = this.app.app.language()
    return language in TEXT ? TEXT[language as keyof typeof TEXT] : TEXT.en
  }

  private schedule(): void {
    if (this.pending || !this.visible) return
    this.pending = true
    requestAnimationFrame(() => {
      this.pending = false
      this.render()
    })
  }

  private render(): void {
    const el = this.visible
    if (!el) return
    const t = this.text()
    const review = this.app.review
    el.replaceChildren()
    if (!review.isOpen()) return void el.append(note(t.noFile))
    const columns = review.getColumns().filter((c) => c.type === 'text' || c.type === 'list')
    if (!columns.length) return void el.append(note(t.noColumns))

    const ids = review.getRowIds({ scope: this.settings.scope })
    const counts = columns.map(() => 0)
    for (const id of ids) {
      const row = this.rowCounts(id, columns)
      row.forEach((n, i) => (counts[i] += n))
    }
    const total = counts.reduce((a, b) => a + b, 0)

    const scopeName = { shown: t.shown, checked: t.checked, all: t.all }[this.settings.scope]
    el.append(
      big(total.toLocaleString(), t.unit),
      note(`${t.rows(ids.length)} · ${scopeName}`),
      note(`${t.perRow}: ${ids.length ? Math.round(total / ids.length).toLocaleString() : 0}`),
      table(
        [t.column, t.words],
        columns.map((c, i) => [c.label, counts[i].toLocaleString()]),
        [t.total, total.toLocaleString()]
      )
    )
  }

  // One row's words per column, from the cache or counted now.
  private rowCounts(id: number, columns: PluginColumn[]): number[] {
    let counts = this.counts.get(id)
    if (!counts) {
      const row = this.app.review.getRow(id)
      counts = columns.map((c) => countWords(row?.text[c.label] ?? ''))
      this.counts.set(id, counts)
    }
    return counts
  }

  private renderSettings(el: HTMLElement): void {
    const t = this.text()
    const label = document.createElement('label')
    label.style.cssText = 'display: grid; gap: 4px'
    const select = document.createElement('select')
    select.style.cssText =
      'border: 1px solid var(--border); border-radius: 6px; padding: 4px; background: var(--background); color: inherit'
    for (const scope of ['shown', 'checked', 'all'] as const)
      select.append(new Option(t[scope], scope, false, scope === this.settings.scope))
    select.addEventListener('change', async () => {
      this.settings.scope = select.value as RowScope
      await this.saveData(this.settings)
      this.schedule()
    })
    label.append(t.countRows, select)
    el.append(label)
  }
}

// ---- Small DOM helpers, styled with the app's theme colours

function note(text: string): HTMLElement {
  const p = document.createElement('p')
  p.textContent = text
  p.style.cssText = 'margin: 0 0 4px; color: var(--muted-foreground)'
  return p
}

function big(value: string, unit: string): HTMLElement {
  const div = document.createElement('div')
  div.style.cssText = 'margin-bottom: 4px; font-size: 1.75rem; font-weight: 600'
  const small = document.createElement('span')
  small.textContent = ` ${unit}`
  small.style.cssText = 'font-size: 0.875rem; font-weight: 400; color: var(--muted-foreground)'
  div.append(value, small)
  return div
}

function table(head: string[], body: string[][], foot: string[]): HTMLElement {
  const t = document.createElement('table')
  t.style.cssText = 'width: 100%; margin-top: 8px; border-collapse: collapse'
  const row = (cells: string[], tag: 'th' | 'td', style: string): HTMLTableRowElement => {
    const tr = document.createElement('tr')
    cells.forEach((text, i) => {
      const cell = document.createElement(tag)
      cell.textContent = text
      cell.style.cssText = `${style}; padding: 3px 4px; text-align: ${i ? 'right' : 'left'}`
      tr.append(cell)
    })
    return tr
  }
  const line = 'border-bottom: 1px solid var(--border)'
  t.append(row(head, 'th', `${line}; font-weight: 500; color: var(--muted-foreground)`))
  for (const cells of body) t.append(row(cells, 'td', line))
  t.append(row(foot, 'th', 'font-weight: 600'))
  return t
}
