# Review Assistant plugin template

A starting point for a Review Assistant plugin, written in TypeScript. It's laid out like
Obsidian's sample plugin: `manifest.json`, `main.ts`, and an esbuild script that bundles
them into the one `main.js` the app loads.

## Getting started

1. Copy this folder somewhere of your own and rename it.
2. In `manifest.json`, give the plugin its own `id` (lower-case letters, digits, `-` and `_`),
   `name` and `description`. Keep `apiVersion` at 1.
3. Install [Node.js](https://nodejs.org), then in the folder run `npm install`.
4. Run `npm run dev`. It builds the plugin into Review Assistant's Plugins folder and
   rebuilds on every save:
   - Windows: `%APPDATA%\ReviewAssistant\Plugins\<id>`
   - macOS: `~/Library/Application Support/ReviewAssistant/Plugins/<id>`
   - Linux: `~/.config/ReviewAssistant/Plugins/<id>`

   Set the `REVIEW_ASSISTANT_PLUGINS` environment variable to use another folder.

5. In Review Assistant, open **Settings > Plugins**, turn on **Community plugins**, and
   turn on your plugin. After a rebuild, turn it off and on again to load the new code.

`npm run build` type-checks and writes `main.js` here, next to `manifest.json`. Those two
files are the finished plugin: put them in a folder in the Plugins folder to install it.

## What a plugin can do

`main.ts` exports a class that extends `Plugin`. Its `onload(ra)` gets `ra`, everything the
app offers plugins (also `this.app`):

- `ra.review`: read the open review: columns, tabs, rows (read only).
- `ra.events.on(…)`: hear when the file, tabs, rows, checks, theme or language change.
- `ra.commands.register(…)` / `this.addCommand(…)`: items in the **Plugins** menu.
- `ra.ui`: notices, confirm dialogs, row menu items, status bar items, side panels, file dialogs.
- `ra.settings.addSection(…)`: the plugin's own part of Settings > Plugins.
- `this.loadData()` / `this.saveData(…)`: the plugin's settings.
- `ra.fileStorage`: data kept inside the open `.review` file.
- `ra.requestUrl(…)`: web requests (a plain `fetch` from a plugin is blocked).
- `ra.fs`: files on disk, by absolute path.

`review-assistant.d.ts` describes all of it; your editor shows it as you type. Import
only from `'review-assistant'`: the file also lists some of the app's own modules
(`shared/…`, `renderer/…`), which type-check but can't be built into a plugin. Everything
a plugin adds through `ra` is removed when it's turned off.

Plugins run with the same access as the app itself, so only install plugins you trust.

## Tips

- Open DevTools in the app with Ctrl+Shift+I (only under the app's own `npm run dev`) to
  see your plugin's `console.log` output; errors also appear in the status bar and in
  `Logs/plugins.log`.
- The app's UI language is `ra.app.language()`; a plugin translates its own text.
- Use the app's CSS variables (e.g. `var(--muted-foreground)`, `var(--border)`) so your
  panels match the theme in light and dark.
- An optional `minAppVersion` in `manifest.json` names the oldest app version the plugin
  works with.
