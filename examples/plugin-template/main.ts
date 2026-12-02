import { Plugin, type PluginApp } from 'review-assistant'

// A small plugin to start from: a Plugins-menu command, a status bar item that follows
// the open review, and a saved setting with its own section in Settings > Plugins.
//
// `ra` (also `this.app`) is everything the app offers plugins; hover over it in your
// editor to explore. Whatever you add through it is removed again when the plugin is
// turned off, so most plugins need no onunload().

type Settings = { showChecked: boolean }
const DEFAULT_SETTINGS: Settings = { showChecked: true }

export default class SamplePlugin extends Plugin {
  settings: Settings = { ...DEFAULT_SETTINGS }

  async onload(ra: PluginApp): Promise<void> {
    // Saved settings (data.json in this plugin's folder); null the first time.
    const saved = (await this.loadData()) as Partial<Settings> | null
    this.settings = { ...DEFAULT_SETTINGS, ...saved }

    // Plugins > Count rows. The user can give it a hotkey in Preferences.
    this.addCommand({
      id: 'count-rows',
      name: 'Count rows in this tab',
      run: () => {
        const tab = ra.review.getActiveTab()
        if (!tab) return ra.ui.notice('No review is open')
        ra.ui.notice(`${tab.label}: ${tab.rowCount} rows`)
      }
    })

    // Text in the status bar, kept up to date by the app's events.
    const status = ra.ui.addStatusBarItem()
    const update = (): void => {
      const checked = ra.review.isOpen() ? ra.review.getRows({ scope: 'checked' }).length : 0
      status.el.textContent = this.settings.showChecked ? `✓ ${checked}` : ''
    }
    for (const event of ['fileOpened', 'fileClosed', 'tabChanged', 'checksChanged'] as const)
      ra.events.on(event, update)
    update()

    // A section of its own in Settings > Plugins.
    ra.settings.addSection({
      render: (el) => {
        const label = document.createElement('label')
        const box = document.createElement('input')
        box.type = 'checkbox'
        box.checked = this.settings.showChecked
        box.addEventListener('change', async () => {
          this.settings.showChecked = box.checked
          await this.saveData(this.settings)
          update()
        })
        label.append(box, ' Show the number of checked rows in the status bar')
        el.append(label)
      }
    })
  }
}
