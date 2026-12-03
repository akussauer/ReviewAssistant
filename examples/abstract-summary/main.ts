import { Plugin, type PluginApp, type PluginColumn } from 'review-assistant'

// Abstract summary: an example plugin, built from the plugin template. It gives the
// assistant a tool that summarises the abstracts of rows it names, each in a sentence or
// two, using the user's own AI model (ra.ai.complete). The assistant decides when to use
// it, e.g. for "Summarise the abstracts of these trials". Tools only read the review.
//
// Which column holds the abstracts is chosen in Settings > Plugins (a column called
// "Abstract" is found by itself).

type Settings = { column: string | null } // the column's label; null = find "Abstract"
const DEFAULT_SETTINGS: Settings = { column: null }

// Per call (the assistant can call again for more), so a call fits the app's 120 s limit
// even with a slow model: three rounds of up to three summaries at once (the app allows a
// plugin four requests at once; one is left spare).
const MAX_ROWS = 8
const AT_ONCE = 3

const TEXT = {
  en: {
    column: 'Column with the abstracts',
    auto: 'Find a column called “Abstract”',
    noColumn: 'No abstract column: choose one in Settings > Plugins > Abstract summary',
    critic: 'Methods critic',
    criticAbout: 'Answers as a critical reviewer of the studies’ methods'
  },
  de: {
    column: 'Spalte mit den Abstracts',
    auto: 'Spalte „Abstract“ suchen',
    noColumn: 'Keine Abstract-Spalte: unter Einstellungen > Plugins > Abstract summary wählen',
    critic: 'Methodenkritik',
    criticAbout: 'Antwortet als kritischer Gutachter der Methoden der Studien'
  },
  fr: {
    column: 'Colonne des résumés',
    auto: 'Chercher une colonne « Abstract »',
    noColumn:
      'Pas de colonne de résumés : choisissez-en une dans Paramètres > Plugins > Abstract summary',
    critic: 'Critique des méthodes',
    criticAbout: 'Répond en relecteur critique des méthodes des études'
  },
  es: {
    column: 'Columna con los resúmenes',
    auto: 'Buscar una columna «Abstract»',
    noColumn:
      'No hay columna de resúmenes: elige una en Configuración > Plugins > Abstract summary',
    critic: 'Crítica de métodos',
    criticAbout: 'Responde como revisor crítico de los métodos de los estudios'
  }
}

export default class AbstractSummary extends Plugin {
  settings: Settings = { ...DEFAULT_SETTINGS }

  async onload(ra: PluginApp): Promise<void> {
    const saved = (await this.loadData()) as Partial<Settings> | null
    this.settings = { ...DEFAULT_SETTINGS, ...saved }

    ra.ai.registerTool({
      name: 'summarize_abstracts',
      title: 'Abstract summary',
      description:
        'Summarises the abstracts of rows in the user’s review, one or two sentences each. ' +
        'Give the row ids (as in <row id="…">). Use it when the user asks to summarise, ' +
        `compare or skim the abstracts of studies. At most ${MAX_ROWS} rows per call.`,
      inputSchema: {
        type: 'object',
        properties: {
          row_ids: {
            type: 'array',
            items: { type: 'integer' },
            description: 'The rows whose abstracts to summarise',
            maxItems: MAX_ROWS
          },
          focus: {
            type: 'string',
            description: 'Optional: what the summaries should pay attention to, e.g. "sample size"'
          }
        },
        required: ['row_ids']
      },
      run: async (input, { review, signal }) => {
        // Models get inputs wrong at times: check before using them.
        const { row_ids, focus } = (input ?? {}) as { row_ids?: unknown; focus?: unknown }
        if (!Array.isArray(row_ids) || !row_ids.every(Number.isInteger))
          throw new Error('row_ids must be a list of row ids')
        const column = this.abstractColumn(review.getColumns())
        if (!column) throw new Error(this.text().noColumn)
        const title = review.getColumns().find((c) => /^title$/i.test(c.label))
        const ids = (row_ids as number[]).slice(0, MAX_ROWS)

        const summarise = async (id: number): Promise<object> => {
          const row = review.getRow(id)
          if (!row) return { row_id: id, error: 'No such row' }
          const abstract = row.text[column.label]?.trim()
          const base = { row_id: id, ...(title ? { title: row.text[title.label] } : {}) }
          if (!abstract) return { ...base, summary: null, note: 'No abstract' }
          const reply = await ra.ai.complete({
            system:
              'Summarise this study abstract in at most two plain sentences: what was ' +
              'studied, how, and the main finding.' +
              (typeof focus === 'string' && focus ? ` Pay particular attention to: ${focus}.` : ''),
            prompt: abstract,
            signal
          })
          return { ...base, summary: reply.text.trim() }
        }

        const results: object[] = []
        for (let i = 0; i < ids.length; i += AT_ONCE)
          results.push(...(await Promise.all(ids.slice(i, i + AT_ONCE).map(summarise))))
        return results // sent to the assistant as JSON
      }
    })

    // A skill: standing instructions the user can choose for a tab's chat in the
    // assistant panel. Registered again when the language changes, so its name follows.
    let skill = (): void => {}
    const addSkill = (): void => {
      skill()
      skill = ra.ai.registerSkill({
        id: 'methods-critic',
        name: this.text().critic,
        description: this.text().criticAbout,
        prompt:
          'Act as a critical peer reviewer of research methods. For each study discussed, ' +
          'look at the design, sample size and selection, blinding, comparison groups, ' +
          'outcome measures and analysis, and name the main risks of bias plainly. Say ' +
          'what the methods allow the authors to conclude and what they do not. Be specific ' +
          'and brief; don’t praise.'
      })
    }
    addSkill()
    ra.events.on('languageChanged', addSkill)

    ra.settings.addSection({ render: (el) => this.renderSettings(el) })
  }

  private text(): (typeof TEXT)['en'] {
    const language = this.app.app.language()
    return language in TEXT ? TEXT[language as keyof typeof TEXT] : TEXT.en
  }

  private abstractColumn(columns: PluginColumn[]): PluginColumn | undefined {
    const text = columns.filter((c) => c.type === 'text')
    return this.settings.column
      ? text.find((c) => c.label === this.settings.column)
      : text.find((c) => /abstract/i.test(c.label))
  }

  private renderSettings(el: HTMLElement): void {
    const t = this.text()
    const label = document.createElement('label')
    label.style.cssText = 'display: grid; gap: 4px'
    const select = document.createElement('select')
    select.style.cssText =
      'border: 1px solid var(--border); border-radius: 6px; padding: 4px; background: var(--background); color: inherit'
    select.append(new Option(t.auto, '', false, this.settings.column === null))
    for (const c of this.app.review.getColumns().filter((c) => c.type === 'text'))
      select.append(new Option(c.label, c.label, false, c.label === this.settings.column))
    select.addEventListener('change', async () => {
      this.settings.column = select.value || null
      await this.saveData(this.settings)
    })
    label.append(t.column, select)
    el.append(label)
  }
}
