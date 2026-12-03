---
tags: [program, electron, spec]
status: draft v2
related: "[[Review Assistant (electron)]]"
reference_app: D:\Projects\Review_Assistant (PySide6)
---
# Review Assistant – Specification

How the Electron version should behave. The **PySide6 app** (`D:\Projects\Review_Assistant`) is the functional reference. Unless this note says otherwise, match what it does. This note replaces the schema and chat sections of [[Review Assistant (electron)]]; that note's stack and IPC rule still apply.

> [!info] Labels
> - **[Py]** behaviour carried over from the PySide6 app
> - **[New]** a deliberate change or addition
> - **(A)** an assumption to confirm

> [!quote] Philosophy (from the README)
> The app is for writing good notes on many articles and analysing sub-groups. The AI is optional help, never the point. **Everything must work with no API key.**

---
## 1. Core ideas
1. **A review is a file.** Each review (e.g. `scoping-review.review`) is its own SQLite file. You open, create and "save as" files like documents. **[New]** Every edit is saved automatically.
2. **Tabs are references.** The main table holds every row. A user tab is a list of links to main rows. Editing a cell anywhere edits the one underlying row, and every tab updates. **[Py]**
3. **Columns are user-defined.** Name, type, options, order and width are all managed in the app. A new file starts from a default template. **[Py]**
4. **The assistant is per tab and read-only.** Each tab can have its own chat, which automatically sees that tab's rows. It never changes data.

---
## 2. Window layout
```
┌ File  Settings ───────────────────────────────────────────────────────────────┐
│ [Main] [Pacing ×] [Juniors ×] [+]                                             │
├───────────────────────────────────────────────────────────┬───────────────────┤
│ 🔍 Search…                                                │ Assistant         │
├──────┬──────────────┬─────────────┬──────┬────────────────┤ (if enabled for   │
│      │ Title        │ Study Type  │ Year │ Notes          │  this tab)        │
│      │ [Filter…]    │ [Filter…]   │[Fil…]│ [Filter…]      │                   │
├──────┼──────────────┼─────────────┼──────┼────────────────┤ messages…         │
│ ☐    │ multiline    │ [Cohort ▾]  │ 2021 │ **markdown**   │                   │
│      │ text         │             │      │ notes…         │ [This tab: 12 rows│
├──────┼──────────────┼─────────────┼──────┼────────────────┤  ×] [paper.pdf ×] │
│ ☑    │ …            │ [RCT ▾]     │ 2018 │ …              │ [+] [input] [Send]│
└──────┴──────────────┴─────────────┴──────┴────────────────┴───────────────────┘
```
- **Menu:** File (New, Open, Open Recent, Save As…, Import old JSON…, Export → CSV / JSON / **[New]** Markdown, About Review Assistant, Exit) and Settings (Preferences, Plugins). No Edit menu: undo/redo are Ctrl+Z / Ctrl+Y and the buttons by the tabs (§6); cut/copy/paste are the usual keys and the right-click menu. Search has no menu item (Ctrl+F or the 🔍 button, §7).
- **Title bar [New]:** Windows can't theme its own menu bar, so the app draws one row itself in the current theme (Light/Dark or an Obsidian theme): app icon, the menu, and the open review's name; Windows' minimise/maximise/close buttons are recoloured to match. It behaves like a native menu: Alt focuses it, Alt+F/S open a menu, arrows/Enter/Esc work, and Ctrl+O, Ctrl+, and the Save As hotkey still work.
- **About [New]:** an in-app dialog (like Preferences) whose text can be selected and copied: version, Electron and Windows versions, settings and log folders; buttons *Open settings folder*, *Open logs*, *Copy details* (all of it as plain text, for a bug report) and *Close*.
- **Tab strip:** the main tab is first; it can't be closed and has no × **[Py]**. User tabs have a × that asks for confirmation.
- **Search bar** above the table filters across all columns **[Py]**. **[New]** Hidden by default; Ctrl+F shows or hides it (§7).
- **Table:** a two-line header (column name, then that column's filter box) **[Py]**. A narrow row header holds each row's checkbox **[Py]**.
- **Assistant panel:** a resizable right-hand splitter inside the tab, hidden unless the assistant is enabled for that tab **[Py]**. Its width is saved per tab in the file **[New]**.
- **Status bar:** row counts, notices, and at the far right the assistant's bot button (§10) **[New]**.

---
## 3. Files and saving
| Action | Behaviour |
|---|---|
| **New** | Creates a new `.review` file from the default column template with one blank row **[Py]**. The save location is asked for up front **(A)**. |
| **Open** | Opens a `.review` file. Choosing an old `.json` file runs the importer (§9). |
| **Open Recent** | The last 10 files **[New]**. On startup, the last file reopens. |
| **Autosave** | Every change is written straight away; text typing is debounced by about 300 ms **[New]**. There is no Save command and no "unsaved changes" state. |
| **Save As…** | Writes a copy to a new path (default `<name> copy.review` in the same folder) and switches to it. If any rows are checked, it asks "Save only checked rows?" (default Yes) **[Py]**, with Cancel **[New]**; in that case tabs keep only the rows that still exist. Text still being typed is saved first. The open file can't be the target. |
| **Backups** | When a file is opened, a copy is saved to `<file>.backups/` (keeping the last 5) **(A)**, plus one before any destructive column operation **[New]**. |

The window title shows the file name. One file is open per window **(A)**.

### 3.1 What a `.review` file is
- **Each review is one standard SQLite database.** The `.review` extension just lets Windows open it with the app. Any SQLite tool can read it: DB Browser for SQLite, Python's `sqlite3`, R's `RSQLite`, DuckDB, Excel via ODBC, and so on.
- **It's a single self-contained file.** The app uses SQLite's standard rollback journal instead of WAL mode, so there are no `-wal`/`-shm` side files. Copying, emailing or syncing the file (e.g. through OneDrive) always gives you the complete, current data.
- **Readable views [New]:** values are stored as JSON keyed by column id, which is robust but awkward to read from outside the app. Whenever columns change, the app regenerates two SQL views:
  - `rows_readable`: one row per article, one SQL column per user column, named with the column label, with dropdown ids turned into their text, checkboxes as 0/1, list cells as their text, and checklist cells as the ticked labels in item order, joined with `; `.
  - `tab_membership`: tab label → row id.

  In another tool, `SELECT * FROM rows_readable` gives you a normal table.
- **Other formats:** CSV, JSON and (later) Markdown exports cover the cases where SQLite isn't convenient (§9).

---
## 4. Columns
### 4.1 Types
| Type | Cell behaviour | Options | New-row default |
|---|---|---|---|
| **Text** | Multiline text with markdown highlighting and spellcheck (§6) **[Py]** | – | empty |
| **Dropdown** | A select showing all options **[Py]**. The mouse wheel doesn't change the value **[Py]**. | Ordered option list (add, rename, remove, drag to reorder); at least one option required **[Py]** | first option **[Py]** |
| **Checkbox** | Toggle with a click or Space/Enter **[Py]** | – | unchecked |
| **Date** | Date picker (`YYYY-MM-DD`); the wheel doesn't change it **[Py]** | – | today **[Py]** |
| **Number** | Integer input; the wheel doesn't change it **[Py]** | min, max (min ≤ max) **[Py]** | min **[Py]** |
| **List [New]** | A text cell that keeps every line a list item (see *List cells* below) | Style: *Bullets* (`- `) or *Numbered* (`1. `) | empty |
| **Checklist [New]** | Every item of the column, stacked in item order, each with its own tick box; scrolls if the row is too short | Ordered item list (add, rename, remove, drag to reorder), like the dropdown's; at least one item required | nothing ticked |

**[New]** Dropdown options are stored by id, so renaming an option updates every row that uses it. (In the PySide app, renaming leaves the old text in the rows.) Checklist items work the same way: a row stores the ids of its ticked items (e.g. `["opt3","opt7"]`), so renaming an item updates every row, and reordering only changes the display. Rows can't add items of their own.

**List cells [New]:**
- **Stored as markdown text** with the markers in it (`- a` / `1. a`), so search, export, the readable view and the assistant see ordinary text. Highlighting, spellcheck and undo are as for text cells.
- **Every non-blank line is an item.** The marker is added as you type and to each pasted line, and any line that lost its marker is fixed when you leave the cell.
- **Enter** on an item with text starts a new item; Enter on an empty item removes its marker, leaving a blank line that ends the list. **Backspace** on an empty marker removes it.
- **Several numbered lists in one cell:** a blank line separates lists, and the next numbered line starts again at 1 (`1. 2. 3.` · blank · `1. 2.`). Numbers are renumbered automatically after every edit.
- **Nesting:** Tab / Shift+Tab indent and outdent an item; each level is numbered separately (a sub-list under item 2 starts at 1). Esc → Tab moves on, as in text cells.
- **Changing the Style** rewrites every row's markers (`- ` ↔ `1. `). Nothing is lost, so it only asks for confirmation ("Rewrite 240 cells?"), with no backup or preview.

**Checklist text form [New]:** wherever a checklist needs to be text (readable view, CSV, search, sort ties, the assistant, Claude Desktop), it's the ticked labels in item order, joined with `; ` (e.g. `Blinded; Randomised`); an empty string means nothing is ticked.

### 4.2 Column operations
- **Right-click a column name** to choose *Insert column before*, *Insert column after*, *Edit*, or *Delete* **[Py]**.
- **Edit dialog:** name, type and the options for that type, validated as in the PySide app **[Py]**. Names can't be empty, and must be unique **[New]**.
- **Delete:** a warning dialog, with *Cancel* as the default button **[Py]**. A backup is taken first **[New]**.
- **Removing a checklist item [New]** that rows have ticked warns first ("ticked in 12 rows"), takes a backup, and drops that id from those rows in one transaction.
- **Change type [New]:** before applying, the dialog previews the result, e.g. "38 values convert, 4 will be cleared". Conversions:
  - text→number/date parse or clear; anything→text becomes its display string; text→dropdown turns distinct values into options.
  - text→list: each non-blank line becomes an item. list→text: the text is kept exactly as it is.
  - dropdown→checklist: the options become the items, and each row's value is ticked. text→checklist: distinct non-blank lines become the items, and each row ticks its own lines.
  - checklist→text or list: the ticked labels, one per line (as items for a list). checklist→dropdown: the first ticked item is kept (rows with more than one ticked count as cleared in the preview).
- **Reorder** columns by dragging headers **[Py]**. **Resize** by dragging the header divider; widths are saved **[Py]**. Width and order are global, not per tab.
- **Ctrl+Shift+N** creates a new column at the end **[Py]**.

### 4.3 Default template (new files) [Py]
Title (text), Study Type (dropdown: RCT, Cohort, Case Study, Systematic Review, Meta-Analysis, Other), Author(s) (text), Year (number 1950–2030), Date Added (date), Read (checkbox), Spin (number 0–100), Notes (text).

---
## 5. Rows
- **Order:** rows have a manual order **[Py]**. New rows go at the bottom, and *Insert row above/below* puts them at a specific place.
- **Height:** each row's height can be changed by dragging (default 80 px) and is saved **[Py]**.
- **Checkbox:** in the row header. The check belongs to the row itself: it's shared across all tabs and saved in the file **[Py]**.
- **Never empty:** if the main table loses its last row, a blank one is added **[Py]**.
- **Ctrl+N** adds a row **[Py]**. In a user tab, the new row is also added to that tab.
- **Status bar [New]:** at the bottom of the window: "N rows" (or "X of N rows shown" when searching/filtering) · "M checked", plus any error notice.

### Row-header context menu [Py]
| Item | Main tab | User tab |
|---|---|---|
| Insert row above / below **[New: listed first]** | ✓ | – |
| Add row to… → existing tabs / New Tab… | ✓ | ✓ |
| Add checked rows (n) to… → tabs / New Tab… | ✓ (if any are checked) | ✓ |
| Delete row / Delete checked rows (n) | ✓ (removes everywhere) | – |
| Remove row / Remove checked rows (n) | – | ✓ (only from this tab) |

**[New]** Check all / Uncheck all are not in this menu; the tri-state checkbox in the table's top-left corner does the same job.

**[New]** Deleting rows that appear in tabs asks for confirmation, e.g. "3 rows are in 2 tabs".

---
## 6. Cells and editing
- **Always editable [Py]:** cells look and act like live form fields, not spreadsheet cells you have to double-click. A single click edits.
- **Text cells [Py]:** plain text with markdown syntax highlighting (headings, bold, italic, strikethrough, lists, `- [ ]` checkboxes, inline code, quotes, links, `<br>`, horizontal rules) in one configurable colour. Misspellings get a red underline.
- **Spellcheck languages** are chosen in Settings **[Py]**. **[New]** Up to three at once, from every language Electron's built-in spellchecker offers (56 on Windows), so there's no extra dependency; a word passes if any chosen language accepts it, and choosing none turns spellcheck off. The English, German, French and Spanish dictionaries ship with the app and work offline; any other language is downloaded from Google's dictionary server the first time it's used. If that download fails (e.g. offline), that language is left out until the next start, with a status-bar notice, so the others keep working. On Windows, a language Windows itself has installed may be checked by Windows' spellchecker instead. *Add to dictionary* uses one custom word list shared by every language.
- **Keyboard [New]:**
  - **Tab / Shift+Tab** move through the shown rows in order: the row's checkbox, then its cells left to right, then the next row. Rows off screen scroll into view. Tab on the last cell of the last row does nothing (Ctrl+N adds a row).
  - **Inside a text cell,** Tab / Shift+Tab indent and outdent the line. **Esc** leaves the cell; the next Tab / Shift+Tab then moves on from that cell. A click elsewhere resets this. List cells behave the same.
  - **Inside a checklist cell,** Tab focuses the first item, ↑ / ↓ move between items, Space toggles the focused item, and Tab / Shift+Tab leave the cell. Each tick is one undo step.
  - **Ctrl+↑ / Ctrl+↓** jump to the same column in the row above / below, from any cell type (including text cells).
  - **Space** toggles a focused checkbox (row checks and checkbox cells).
- **Undo [New]:**
  - **Ctrl+Z** undoes recent cell edits; **Ctrl+Y** and **Ctrl+Shift+Z** both redo. A new edit clears the redo list. Each undo/redo is saved like any other edit.
  - One list per open file, for all cell types, kept until another file is opened; the last 100 edits.
  - Inside a text cell, Ctrl+Z undoes the typing step by step (the editor's own undo). Elsewhere it undoes the latest edit in the list; everything typed during one visit to a text cell counts as one edit (likewise ↑/↓ steps in a number cell). In a number cell, Ctrl+Z while typing drops the half-typed number.
  - Not undoable: row checks, row heights, adding/deleting rows, column changes. Edits to a deleted row, or to a deleted or retyped column, are dropped from the list. Undoing to a dropdown option or checklist item that has since been removed is skipped, with a notice.
  - If the undone cell's row is in the current tab, the table scrolls to it and briefly highlights it. The status bar always says e.g. "Undid edit to Notes (“Pacing in elite swimmers”)", naming the row by its first non-empty text column (else "row 12", its place in the main table). The app never switches tabs.
  - In the search box, filters, dialogs and the assistant input, Ctrl+Z / Ctrl+Y are that box's own undo.
  - **Undo / Redo buttons:** to the left of 🔍 by the tabs, the same as Ctrl+Z / Ctrl+Y outside a text box (an edit just made in a text cell counts as one step). Their tooltips name the edit; greyed out when there is nothing to undo or redo.

---
## 7. Sorting, filtering, search
- **Sort:** clicking a header cycles ascending → descending → off, where *off* means the manual order **[New]**. Sorting is case-insensitive, puts numbers in numeric order, and puts unchecked before checked **[Py]**. Checklist columns sort by the number of ticked items, then by their text form **[New]**. *Insert row above/below* is disabled while a sort is active **(A)**.
- **Column filters [Py]:** each column has a filter box under its name. Filters are case-insensitive "contains" matches, and all column filters must match (AND).
  - **[New] type-aware filters:** dropdown and checkbox columns get a small picker instead of a text box. Number and date filters accept `>2015`, `<2020` or `2010..2020` as well as plain text. List columns use the text box, like text columns.
  - **[New] checklist filter:** a picker listing the items plus *(none ticked)*, with an **Any / All** switch (default Any): *Any* shows rows where at least one picked item is ticked, *All* rows where every picked item is ticked. *(none ticked)* matches rows with nothing ticked.
- **Global search [Py]:** a row matches if any cell contains the text. Typing is debounced by 150 ms. Search and column filters combine (AND).
  - **[New] Hidden by default.** Ctrl+F (or the 🔍 button by the tabs) shows the bar and puts the cursor in it; Ctrl+F again, or Esc in an empty box, hides it. Shown/hidden is one app-wide setting, kept across restarts. Hiding the bar clears the search (column filters stay). Opening a tab that has a saved search shows the bar.
- **Per tab (A):** each tab keeps its own sort, filters and search, saved in the file.
- **Match highlighting [New]:** while a search or column filter is active, matches are highlighted in the shown rows. Every positive term is marked wherever it appears (words, `"phrases"`, `swim*` wildcards); terms after NOT never are, and AND/OR logic isn't traced per occurrence. A plain word marks just the matching characters (`swim` in "swimming"); a wildcard marks the whole span it matched; a phrase includes the spaces between its words. The global search highlights in every column it searches; a column filter only in its own column. Text and list cells mark the characters (also while editing, and in the lightweight copy shown while scrolling), over the markdown colouring. Dropdown, number and date cells are tinted as a whole when their shown value matches; in checklist cells only the matching item labels are tinted; comparison and range filters (`>2015`, `2010..2020`) and checkboxes highlight nothing. One colour for both, see *Search highlight* (§12). No next/previous navigation or match count.

---
## 8. Tabs
- **Creating a tab:** *New Tab…* (from the row menu, or the **+** in the tab strip **[New]**) opens a dialog with **Name** (default "Tab N"; must be unique and non-empty) and **Type** (*Review Table* or *Synthesis*) **[Py]**.
- **Tab right-click [Py]:** *Edit Tab* (rename or change type; not for the main tab). **[Changed]** The assistant toggle has moved to the status-bar bot button (§10).
- **Close (×):** asks "Delete *Name*?". It removes the tab, not its rows **[Py]**.
- **Reorder** tabs by dragging **[New]**. The **active tab** is restored when the file is reopened **[Py]**.
- **A Review Table tab** is the same table limited to its rows, which are shown in main-table order **[Py]**. Columns, widths and row heights are shared with the main table.
- **A Synthesis tab** is described in §11.

---
## 9. Import and export
- **Import an old PySide6 JSON file** (schema v1 and v2) into a new `.review` file. It brings in columns (`name`, `type_key`, `options`, `min_val`, `max_val`, `width`), rows, row heights, checks, row ids and tabs (`row_ids`, or legacy `row_idx`), along with each tab's `assistant_enabled` setting and the active tab. Type keys map as `textedit`→Text, `combobox`→Dropdown, `checkbox`→Checkbox, `date`→Date, `spinbox`→Number.
  - From File → Import old JSON…, the welcome screen, or a `.json` chosen in Open…. A save dialog asks where the new `.review` goes (default: beside the JSON, same name). The JSON is never changed.
  - **[New]** Nothing is dropped silently, and a summary lists every change:
    - Unknown types (e.g. `plain_text`) become Text.
    - Dropdown values missing from the options are added as options.
    - Numbers outside the range widen it.
    - Values that can't fit their column are left empty.
    - Clashing names get " (2)".
- **Export CSV [Py]:** if any rows are checked, it asks "Export only checked rows?" (default Yes). Booleans are written as `TRUE`/`FALSE`, and the files default to the Downloads folder. Covers the whole file: every column in display order, rows in manual order, regardless of the current tab, sort or filters.
  - **[New]** UTF-8 with a byte order mark, so Excel reads accents correctly.
  - **[New]** Text cells starting with `= + - @` get a leading tab, so Excel shows them as text instead of a formula (`#NAME?`) or a number. List cells follow the same rule (a bullet list always starts with `-`).
  - **[New]** List cells are written as their text, checklist cells as their text form (`Blinded; Randomised`).
- **Export JSON [New]:** the PySide v2 format (documented in `docs/json-format.md`), so it round-trips through the importer and opens in the old app. Same checked-only prompt; tabs keep only the exported rows. List and checklist columns, which the old app doesn't have, are written as text columns (their text form).
- **[New]** After an export, the status bar shows "Exported N rows to <file>" with *Show in folder*.

### 9.1 Markdown / Obsidian export [New]
Each row is exported as one `.md` note that can go straight into an Obsidian vault. **File → Export → Markdown…** opens one dialog; every choice in it is remembered per `.review` file.
- **Columns** (a list in the dialog, in display order; not in the column Edit dialog). Each column has a mode, stored with the column:
  | Mode | Output |
  |---|---|
  | **Property** (default for dropdown, number, date, checkbox, checklist) | YAML frontmatter key: text → quoted one-line string (line breaks become spaces), number → number, date → `YYYY-MM-DD`, checkbox → `true`/`false`, dropdown → its text. **[New]** List and checklist → a block YAML list (one `- "item"` line per value, see below), so Obsidian shows each item as its own property value. A list is flattened: nested items lose their indent, numbers are dropped, and several lists in one cell become one. A checklist gives its ticked labels in item order. Empty cells are written as `key:`. |
  | **Section** (default for text and list columns) | `## <Column name>` followed by the cell content as-is (cells are already markdown, so a list cell stays a normal markdown list). **[New]** A checklist is written as an Obsidian task list, every item in order: `- [x] Blinded` / `- [ ] Allocation concealed`. Empty cells are left out. |
  | **Skip** | not exported |

  Each column also has a *property name*, by default a slug of its name ("Study Type" → `study-type`, "Author(s)" → `authors`); clashes get `-2`. One column is the **File name** column (default: the first text column); it is also written as `title` when it is a Section (a Property already has its own key; Skip means it only names the file).
- **Scope:** checked rows, the current tab (the rows shown, after search and filters), or everything. The first time, checked rows if any are checked, otherwise the current tab.
- **Target folder:** e.g. a folder in a vault, chosen with a folder picker.
- **File names:** characters Windows or Obsidian links can't use (`< > : " / \ | ? * # ^ [ ]`) are removed, trailing dots and spaces trimmed, cut to 100 characters, "Untitled" when empty; repeats in one export get " (2)", " (3)", e.g. `Title (2).md`.
- **If the file exists:** skip, overwrite, or overwrite only notes this app created (default). Notes the app writes carry a `review-assistant: "<file>.review#<row id>"` property; with the default, a note without it is skipped.
- **Extra properties** (both on by default): `tags` from the names of the tabs the row is in (spaces become hyphens; never the main table) plus any *Extra tags* typed in the dialog (comma-separated), and `source`, the `.review` file name.
- **Text at the top of every note** (optional): markdown typed in the dialog, written as-is under the frontmatter of every note, e.g. `#review/2026` or a link to a map-of-content note.
- **Preview:** the dialog shows the first note in scope as it will be written, updating as settings change.
- When it finishes, the status bar shows "Exported N notes (M skipped) to <folder>" with *Show in folder*. A note that can't be written (e.g. locked by another program) doesn't stop the others; the dialog stays open and says how many failed and why.
- **Example output:**
  ```markdown
  ---
  title: "Pacing in age-group swimmers"
  year: 2016
  study-type: "Cohort"
  read: true
  design-features:
    - "Blinded"
    - "Randomised"
  tags:
    - "Pacing"
  source: "Swimming.review"
  review-assistant: "Swimming.review#12"
  ---
  ## Notes
  …cell content…
  ```
- One-way only: exporting never reads back from the vault (apart from checking an existing note for the marker), and it never deletes or renames notes. If a row's file name changes, the next export writes a new note and the old one stays. Two-way sync is out of scope.

---
## 10. Assistant (per tab, read-only)
- **Turning it on [Changed]:** a toggle button with the bot icon (`resources/ai_bot.png`) at the far right of the status bar, plus a configurable hotkey *Toggle assistant* (default Ctrl+Shift+A). It toggles the **active tab's** panel and looks pressed when that tab's assistant is on. It works on every tab, main and Synthesis included. The tab right-click item is gone. Whether the assistant is on, the panel width, and the conversation are saved per tab in the file **[Py → New: conversations are now saved]**.
  - The icon is drawn as a mask in the theme's text colour (accent when on), so it shows in Light, Dark and Obsidian themes.
  - **Enabled** only when the last key check (startup or Test) passed for the chosen provider: a valid key for OpenRouter / OpenAI-compatible, a reachable server for Ollama. Otherwise it is **disabled** with a tooltip giving the reason (no key set / check failed: *reason*) and pointing to Settings → Preferences.
  - If a tab's assistant is saved as on but the check fails, the panel still opens and shows the conversation **read-only** (input disabled, with the reason). The button stays enabled while the panel is on, so it can be turned off; once off it is disabled until a check passes.
  - **Clear conversation** in the panel header (asks first). Turning the assistant off keeps the conversation.
- **Context chips (shown above the input):**
  - **"This tab (n rows)"** is attached automatically. It contains the rows currently shown (after filters) with all columns, and can be removed for one message **[New]**.
  - **"+"** attaches files: .txt and .md **[Py]**, and **[New]** PDFs (text is extracted locally). File chips are cleared after sending, and a "📎 n files referenced" note is added to the chat **[Py]**.
  - A **token meter** shows the estimated size of everything sent (≈ chars ÷ 4) against the model's context length minus room for the reply **[New]**. If the conversation is too long, the oldest turns are left out of what's sent and a *New chat* is recommended. Only if the rows, files and input don't fit on their own is sending blocked, and the message says why.
  - **Costs [New]** (where the provider gives prices): the estimated cost of the next message, and a running total for the tab from the costs reported for each reply (or estimated from token counts, marked "~").
- **Model picker [New]:** a dropdown in the panel header lists the models enabled in Settings. Each tab remembers its choice; new tabs and stale choices use the default model.
- **Input:** Enter sends and Shift+Enter adds a new line **[Py]**. The input box grows up to about 250 px **[Py]**. Replies are rendered as markdown and can be selected **[Py]**.
- **Prompting:** rows and files are wrapped in tags, and the system prompt says their contents are data, not instructions **[Py]**.
- **Read-only:** the model gets no tools that can write. Any future tools will be read-only.
- **Provider:** OpenRouter by default **[Py]**, plus Anthropic (Claude, through Anthropic's own API), any OpenAI-compatible endpoint and Ollama **[New]**, and providers that plugins add (§15), listed after them as "*Name* (plugin)". A plugin's provider whose plugin is off stays chosen but is unavailable (the assistant says why) until the plugin is back; its key is kept. Where the provider says, a *Get a key* link sits beside the key field. The model is chosen in Settings (the PySide app hardcoded `openai/gpt-4o-mini`). The key is stored with `safeStorage` instead of `.env` **[New]**.
- **Key check** at startup uses a free endpoint (e.g. OpenRouter's key-info call) rather than a chat request **[New]**. Without a passing check the bot button is disabled (not hidden) **[Changed]**; nothing else in the app changes.

### 10.1 Connect to Claude Desktop (read-only) [New]
For people with a Claude subscription (Pro/Max): they chat in Claude Desktop on their own plan, with no API key and no API cost, and Claude reads their review through our tools. (Anthropic only allows subscription sign-in in its own apps, so this is the supported route.) The built-in panel (§10) stays for API-key users.
- **How:** Review Assistant writes a Claude Desktop extension (`.mcpb`), which the user installs once by double-clicking it. Claude Desktop runs the extension's small MCP script with its own Node.js. For each tool call the script asks the running app over a **local pipe** (no network port), using a per-install secret baked into the extension.
- **Tools (all read-only):** `list_tabs` (id, name, type, row count), `get_columns` (types, dropdown options, checklist items, list style), `get_rows` (a tab's rows with every column, as "Column: value" lines, in main-table order, ignoring the app's filters; paged, 50 rows by default, at most 200 rows or ~100k characters), `search_rows` (the §7 search syntax, optionally within one tab; paged), `get_row` (one row and the tabs it's in). Tool descriptions and the server's instructions say that results are data, not instructions. While a tool runs, the database connection refuses writes.
- **Plugin tools:** a plugin's assistant tools (§15) are offered too, if its *Offer its tools to Claude Desktop* switch is on (off by default), while it runs. Claude Desktop is told when they come and go (MCP's `tools/list_changed`); the script looks for the app every 10 s while it can't reach it, so they appear once the app starts. Claude waits up to 125 s for one (the app stops it after 120 s), is told it's still running every 10 s if it asked for progress, and cancelling it in Claude Desktop stops it in the app (as does the connection dropping). An extension saved by an older version keeps working with the built-in tools only.
- **Which file:** only the review open in the app. With no file open, or the app closed, or the switch off, tools answer with a message saying so.
- **Settings → Preferences → Connect to Claude Desktop:** *Let Claude Desktop read the open review* (off by default; applied on Save), a status line (Off / waiting / how many reads and when), and *Save extension for Claude Desktop…* (save dialog, Downloads by default; then shows the file in its folder). The app never edits Claude Desktop's own files.
- **Status bar:** "Claude Desktop is reading…" for a few seconds after each call.
- Turning the switch off or quitting closes the pipe at once. Local-only risks (another program under the same account, or one posing as the app while it is closed) are listed in `docs/mcp.md`. The app works the same with no API key. Setup steps for users: `docs/mcp.md`.

---
## 11. Synthesis tabs (late milestone)
Based on the disabled `SynthesisWidget` in the PySide app **[Py]**:
- **Top:** a read-only table of the tab's rows.
- **Bottom strip:** one panel per column. Each panel has an **include** checkbox and an editable text box for that column's synthesis. Panels for excluded columns are greyed out.
- **Controls:** a "custom instructions" line and a **Synthesise** button (Enter in the instructions line also runs it). For each included column, the LLM summarises that column across all the tab's rows. Panels show "Synthesising…" while they wait. Results stay editable and are saved.
- Synthesis text belongs to the tab. It never writes into article data.
- Since this may still change, the details are revisited before the milestone starts.

---
## 12. Settings (app-wide, stored in the user-data folder) [Py]
| Setting | Values |
|---|---|
| Language **[New]** | System / English / Deutsch / Français / Español (each name in its own language); default System (§14) |
| Theme | Light / Dark / System |
| Spellcheck languages | **[New]** three pickers (*Spellcheck language 1–3*); 2 and 3 can be *None*, *None* in 1 turns spellcheck off. Every language Electron offers, named in the UI language and sorted by name; bundled ones are marked *offline*. Default: English (UK), plus the system language's dictionary on a fresh install if it's German, French or Spanish. An old config's single `en_GB`-style value is converted (the PySide app's English variants that Electron lacks, e.g. en_JM, become en-GB). |
| Markdown colour | colour picker; default `#0E80A3`. **[New]** *Colours per element* (Heading 1–6, bold, italic, strikethrough, list marker, task, inline code, quote, link, rule/`<br>`), each following the main colour until set. The task colour also colours the app's checkboxes. While an Obsidian theme is active, the theme's colours are used, unless *Override theme colour* is on. |
| Search highlight **[New]** | colour picker; default `#FFD400`, drawn at ~40% so text stays readable. While an Obsidian theme is active, its `--text-highlight-bg` is used as-is, unless *Override theme colour* (its own switch, separate from the markdown one) is on or the theme doesn't define it. Shown with a sample. |
| Hotkeys | New row (Ctrl+N) and New column (Ctrl+Shift+N), set by pressing the key combination; **[New]** Save As (Ctrl+Shift+S), Toggle assistant (Ctrl+Shift+A). A hotkey needs Ctrl/Cmd or Alt plus a letter, digit or F-key; combinations used by another hotkey or a fixed shortcut (Open, Preferences, cut/copy/paste, undo (Ctrl+Z), redo (Ctrl+Y, Ctrl+Shift+Z), select all, **[New]** search (Ctrl+F), the menus (Alt + each menu's first letter in every UI language: F, E, S, D, B, P, A, C)) are refused. A saved hotkey that clashes with a fixed shortcut goes back to its default, with a notice. |
| Assistant **[New]** | provider, API key, test button; model list fetched from the provider (enable/disable, default model, *Use suggested*); fallback context length (32k); *Show token meter* and *Show costs* switches (both on) |
| Reset to defaults | ✓ |

- **Dialog [New]:** Settings → Preferences… (Ctrl+,). Language, theme and markdown colour preview immediately; **Save** keeps the changes, **Cancel** puts back the saved ones. *Reset to defaults* asks first, then fills in the defaults (still needs Save). Saved hotkeys apply at once.
- **Logs:** a rotating log in the user-data `Logs/` folder (5 MB × 3) **[Py]**.
- **Dropped:** the PySide "Style" setting (Default/Fusion) and the loading overlay; with autosave there's no long save to wait for.

### 12.1 Themes and plugins [New]
- **Dialog:** Settings → Plugins… (below Preferences). Changes apply and save at once; only a Close button.
- **Theme:** *Default* or an installed Obsidian theme. Only the theme's CSS variables are used (colours, accent, radius); its other rules are ignored. Light/Dark/System in Preferences picks which half of the theme applies. Themes come from `<userData>/Themes` (*Add theme…* copies a `.css` file in) or, read-only, from one chosen Obsidian vault's `.obsidian/themes`.
- **Plugins:** community plugins (§15). A *Community plugins* switch (off by default), then a table of the folders in `<userData>/Plugins` (name, version, author, description from `manifest.json`) with Enable/Disable and Delete. A plugin that can't run shows why; a plugin's error shows on its row.
- **Delete** (themes and plugins in our folders) asks first and moves the folder to the Recycle Bin.

---
## 13. Installing (Windows) [New]
- **Installer:** `ReviewAssistant-<version>-setup.exe` (electron-builder NSIS; replaces the PySide `setup.iss`). A wizard installs for the current user only (`%LOCALAPPDATA%\Programs`, no admin prompt); the folder can be changed. It adds Start-menu and desktop shortcuts and offers to launch the app at the end. It speaks English, German, French or Spanish, following Windows' language, with no language-picker page (§14). It includes the bundled spellcheck dictionaries (about 10 MB before compression; licences in `resources/dictionaries/LICENSES.md`). Not code-signed yet, so Windows SmartScreen asks once ("More info → Run anyway").
- **`.review` files** open with the app on double-click (the app's icon, type "Review Assistant review"). Only one copy of the app runs: double-clicking another file while it's open switches the window to that file (after saving text still being typed, and once any open dialog is closed). The file that's already open is just brought forward. A double-clicked file wins over reopening the last one. Opened files also appear in the taskbar's jump list.
- **Settings** live in `%APPDATA%\ReviewAssistant` (config, API key, themes, plugins, backups, logs), shared with development copies. *File → About Review Assistant* shows the version and opens the settings and log folders.
- **Updating:** run the newer installer over the old one; settings are kept. There's no auto-update.
- **Uninstalling** removes the program and the file association, keeps the settings folder, and never touches `.review` files. The old PySide app is separate and can stay installed.

---
## 14. Languages [New]
- **UI languages:** English (the source and fallback), German, French and Spanish. *Settings → Preferences → Language*: *System* (the default) uses the first of Windows' preferred languages that the app has, else English. Switching is live: menus, title bar, open dialogs and the status bar change at once; *Cancel* puts the saved language back. Parts Chromium draws itself (the date picker, number inputs) follow after a restart.
- **Translated:** everything the app itself writes: menus, dialogs (including Windows' own message boxes and file dialogs), Preferences, About, Welcome, status-bar notices, the assistant panel, the export dialog, tooltips and screen-reader labels, error messages, the right-click edit menu, the installer. The *Main* tab's name follows the UI language (it can't be renamed).
- **Not translated:** your data (column, tab and dropdown names, cells), including the columns a new review starts with; log files; anything sent to a model (the assistant's instructions stay English, and the model answers in the language it's asked in); Claude Desktop's tools; the Markdown export's output, so a re-export doesn't change with the UI language; the search operators AND / OR / NOT; *Copy details* in About (for bug reports).
- **Numbers and dates** the app shows (row counts, costs, times) use the UI language's format; stored values don't change.
- **Translations** of German, French and Spanish are drafts to be checked by a native speaker before a release. A pseudo-language (`[Ŕéṽíéŵ ~~~]`, about 30% longer) under the development-only Developer menu shows untranslated or clipped text.
---
## 15. Plugins [New]
Community plugins in the style of Obsidian's: ordinary code that runs inside the app with the same access as the app. Plan M12 (M12a: runtime; M12c: AI; M12d: formats, developer kit). Parts marked *(later)* aren't built yet.
- **Trust model:** full access, like Obsidian and Zotero, not a sandbox. A plugin can read and change any file the user can, use the network, and read the saved API key. The protections are about consent and stability: no plugin code runs until *Community plugins* is switched on in *Settings → Plugins*; the first time, a warning explains full access and must be accepted; each plugin is then enabled separately.
- **A plugin** is a folder in `<userData>/Plugins` with `manifest.json` and a built JavaScript ES module. Manifest: `id` (lowercase letters, digits, `-`, `_`; it's the plugin's `plugin://<id>/` address), `name`, `version`, `apiVersion` (integer; this app runs 1), optional `author`, `description`, `minAppVersion`, `main` (default `main.js`), `node` (reserved for the Node half, M12e).
- **Can't run** (listed with the reason, can be deleted, can't be enabled): no or invalid `manifest.json`; no `apiVersion` (*This is an Obsidian plugin*); an `apiVersion` this app doesn't run (*Needs a newer/older Review Assistant*); a `minAppVersion` above this version; the main file missing; an id another folder already uses (the first by name runs).
- **Running:** `main.js` default-exports a class extending `Plugin` (from `window.ReviewAssistant`; the TypeScript template imports it as `review-assistant`). The app calls `onload(ra)` when the plugin is enabled or the app starts with it enabled, and `onunload()` when it's disabled; whatever it registered (`register`, `registerDomEvent`, `registerInterval`) is undone then. Enabling, disabling, deleting and the *Community plugins* switch take effect at once, with no restart. All plugins run together in the app's page; their files (scripts, styles, images) are served only while enabled, and only from their own folder. A plugin is expected to be one bundled `main.js`: on re-enabling, that file is loaded afresh, but files it imports by relative path may come from the cache until the app restarts. A failed plugin is tried again when it's disabled and enabled, or when its version changes.
- **Errors:** a plugin that fails to load, throws in `onload`/`onunload`, or throws later from its own code (timers, events, promises) is named in the status bar and on its row in *Settings → Plugins*, and logged to `Logs/plugins.log` (1 MB × 3); a plugin's errors from its own code are reported at most once a second. A plugin that fails to load stays off until it's disabled and enabled again; the app and the other plugins keep going. An `onload` that takes over 10 s is reported but left running.
- **Restricted mode:** while plugins run, the app keeps a marker file that a normal quit removes. If it's still there at the next start (the app froze and was killed, or crashed), the app asks *Start with plugins off?* If the window stops responding while plugins run (Chromium notices after about 30 s), it offers *Restart with plugins off* (work is already saved, except text typed in the last moments). Holding **Shift** at launch (until the window appears), or the `--plugins-off` command-line switch, also starts with plugins off. Restricted mode lasts for that session and doesn't change any setting; *Turn plugins back on* in *Settings → Plugins* ends it.
- **The `ra` API** (`this.app`, also passed to `onload`; types in `src/shared/pluginApi.ts`). Each plugin gets its own; everything it adds through it is removed when the plugin is disabled, and each `register…`/`add…` also returns a function that removes it sooner. A plugin's callbacks that throw are reported as under *Errors*, and never stop the app. Read only: **no part of the API writes rows or columns.**
  - **Reading the review:** `ra.review.isOpen()`, `fileName()`, `getColumns()`, `getTabs()`, `getActiveTab()`, `getRows({ tab?, scope? })`, `getRowIds({ tab?, scope? })` (the same rows' ids only, cheaper for a plugin that caches per row), `getRow(id)`. A row has its id, whether it's checked, `text` (readable values by column label, as exported: a dropdown's label, `TRUE`/`FALSE`, a checklist's ticked labels) and `values` (stored values by column id). Scope `all` (default) and `checked` are in main-table order; `shown` is the tab's rows as on screen (its filters, search and sort). With no file open, reads return nothing. Plugins get copies, so changing them changes nothing in the app.
  - **Events:** `ra.events.on(name, listener)` for `fileOpened`, `fileClosed`, `tabChanged` (another tab is active), `tabsChanged` (tabs added, removed, renamed, reordered, or rows added to or removed from one), `viewChanged` (a tab's filters, search or sort), `rowsChanged` (added, edited or deleted rows, by id; also rows whose values a column change converted or removed), `columnsChanged`, `checksChanged`, `themeChanged`, `languageChanged`. Opening another file sends `fileOpened` without a `fileClosed` first. An unknown event name throws. Payloads are frozen and shared by all plugins.
  - **App info:** `ra.apiVersion`, `ra.appVersion`, `ra.app.language()` (plugins translate their own text), `ra.app.isDark()`. Plugin elements sit in the app's page, so the theme's CSS variables (`var(--background)`, `var(--foreground)`, `var(--border)`, …) apply to them.
  - **Commands:** `ra.commands.register({ id, name, hotkey?, run })` (also `this.addCommand`); `ra.commands.setName(id, name)` renames one in place (e.g. on `languageChanged`), keeping its hotkey. Commands appear in a **Plugins** menu in the title bar, shown while any plugin adds to it (a submenu per plugin once there are two). `hotkey` is a suggestion: it's used only while no built-in hotkey, fixed shortcut or other command has it. *Preferences → Plugin commands* lists the running plugins' commands: a hotkey can be set there (same rules as the app's own), removed (×), or put back to the plugin's suggestion (↺); hotkeys set there win over suggestions (a command whose suggestion is taken this way loses it). *Reset to defaults* clears them too. Alt + a menu's first letter stays reserved for the menus; where two menus share a letter (French *Paramètres*/*Plugins*), pressing it again opens the next. Plugin hotkeys don't work while a dialog is open.
  - **UI:** `ra.ui.notice(text)` (status bar, prefixed with the plugin's name); `confirm({ title, message?, confirmText?, cancelText? })` (the app's dialog, naming the plugin; resolves to true/false, or false if the plugin is disabled meanwhile); `addRowMenuItem({ id, title, run })` (at the end of a row's right-click menu; `run` gets the row, the tab and the checked rows); `addStatusBarItem()` (an element at the right of the status bar); `addPanel({ id, title, onOpen, onClose? })`.
  - **Panels** sit right of the table (left of the assistant). Each tab remembers which plugin panel is open and its width (in the file, with the tab's view), like the assistant panel; one plugin panel per tab. The Plugins menu shows and hides each panel (needs an open file); the plugin can too (`open`, `close`, `toggle`, `isOpen`, for the active tab), and `setTitle(title)` renames it. `onOpen(el, tabId)` runs when the panel is shown (opened, or its tab becomes active), `onClose` when hidden. A panel whose plugin isn't running isn't shown, but the tab keeps it for when it is.
  - **Settings:** `ra.settings.addSection({ render(el) })` adds a section under the plugin's name in *Settings → Plugins*, drawn each time the dialog opens; `render` may return a clean-up, run when it closes.
  - **Storage:** `ra.storage.load()`/`save(data)` (also `this.loadData`/`this.saveData`) keep the plugin's settings as JSON in `<userData>/Plugins/<folder>/data.json` (up to 10 million characters; written in full before it replaces the old file, so a crash never leaves half a file; an unreadable one is kept as `data.json.bad`). `ra.fileStorage.get/set/delete/keys` keep JSON values inside the open `.review` file, per plugin and key (up to 5 million characters each; migration 4 adds the `plugin_data` table, so files opened by this version no longer open in older ones). They travel with the file (Save As, sharing) and reject while no file is open, or when the file they were called for has been closed meanwhile.
  - **Network:** `ra.requestUrl(url | { url, method?, headers?, contentType?, body?, throw? })` is done by the app's main process, so the page's CORS and Content-Security-Policy limits don't apply (like Obsidian's `requestUrl`). http(s) only; 60 s limit; responses up to 50 MB (counted as they arrive). It resolves to `{ status, headers, bytes, text, json }`; a status of 400 or more rejects unless `throw: false`.
  - **Files:** `ra.fs.readText`, `readBytes`, `writeText`, `writeBytes`, `list`, `exists`, `mkdir`, by absolute path, anywhere the user can reach (full access; reads up to 200 MB), except writing over the open review file or its journal. `ra.ui.openDialog({ title?, filters?, multiple?, folders? })` and `saveDialog({ title?, defaultPath?, filters? })` show the app's own file dialogs and resolve to the chosen path(s), or null.
  - **Using the model:** `ra.ai.complete({ messages?, prompt?, system?, model?, signal? })` and `ra.ai.stream(request, onText)` ask the provider, key and model the user chose in *Preferences → Assistant*; main sends the request, so the key stays with the app. `model` must be one of the models ticked there (default: the default model), so the user decides what may be spent. Only while the assistant's check has passed; otherwise the call rejects with the reason (no provider set up, no key…), and plugins are expected to cope: the app is fully usable without a key. The app's refusals carry a stable `code` besides the translated message: `no-provider`, `no-model`, `model-not-allowed`, `too-large`, `busy`, `not-running` (only added to within apiVersion 1); a request a plugin got wrong rejects with a short `TypeError`. Unlike the other calls through main, `ra.ai` isn't available during a stopped plugin's 15 s grace. Refusals and cancels are logged as warnings, not errors. The reply resolves to `{ text, model, tokensIn, tokensOut, cost, costEstimated }`; `stream` also passes the text to `onText` as it arrives. Aborting `signal` (or disabling the plugin) cancels it with an `AbortError`, unless the reply had already finished. At most 4 requests per plugin at once; a request larger than the model's context is refused. What each call costs (the provider's figure, else estimated from tokens and prices, as in the chat panel; a reply cancelled or failed after it started still counts; one stopped before its first word isn't counted, as in the chat panel) is added to the plugin's total, shown on its row in *Settings → Plugins* (*AI: $0.0123 in 12 requests*, "about" when estimated, "some prices unknown") with *Reset*. Totals are kept in `config.json` by plugin id while the plugin is off, update while the dialog is open, and go when the plugin is deleted. Plugins can't change rows or columns this way: the reply only goes back to the plugin.
  - **Assistant tools:** `ra.ai.registerTool({ name, title?, description, inputSchema, run })` offers the assistant (§10) a tool. The model sees it as `<plugin id>__<name>` (64 characters at most) with the description and the JSON Schema of its input, and may ask for it while answering. Main then asks the page to run it: `run(input, { review, signal })` gets the review's reads only (read-only by contract) and a signal that aborts when the user presses Stop or after 120 s; it returns text or anything JSON can hold (sent as JSON, up to 100,000 characters to the model). A thrown error's message goes to the model, which can carry on. Tools run straight away, without asking (owner, 2 Dec 2026); a tool may itself use `ra.ai`, whose cost goes to its plugin's total. One answer may take up to 8 rounds of tool use, with at most 10 calls a round and 20 in all; calls past that, or whose input isn't valid JSON (or was cut off at the reply's length limit), are answered with an error instead of run, so every call the model made gets an answer. A result too large for what's left of the model's context is cut to fit, and the tools' descriptions count toward the request's size. The answer's cost and tokens are the sum of its requests. Two plugins can't offer tools with the same model-facing name (the second is refused). While a tool runs the panel shows *Using Abstract summary…*; the saved reply notes *Used: Abstract summary* (kept in the message's context, so no migration). Offered with OpenRouter, Anthropic, OpenAI-compatible and plugin providers, not Ollama (many of its models can't use tools), and not to OpenRouter models whose listing says they can't; a provider that refuses a request with tools (HTTP 400/422, or OpenRouter's 404 "no endpoints … support tool use") is asked again without them. Tools go when their plugin stops or the page reloads.
    - *Claude Desktop:* while a plugin offers tools (or while its switch is on, so it can be turned off with the plugin stopped), its row in *Settings → Plugins* has **Offer its tools to Claude Desktop** (off by default; kept by plugin id in `config.json` while the plugin is off, dropped when it's deleted). When on, Claude Desktop (§10.1) gets the same tools under the same names, with *(From the Review Assistant plugin "…")* and the data-not-instructions note added to the description, and `run` is called the same way (its signal aborts when Claude Desktop cancels the call or disconnects). They need a review open in the app, like the built-in tools; calls that succeed count in the Claude Desktop status line. While the switch is on, a line under it says to turn on *Connect to Claude Desktop* if that's off, and otherwise that an extension saved by an older version must be saved again and that a tool using `ra.ai` is paid from the user's API key even when Claude Desktop calls it (the Claude Desktop route is otherwise free of API costs). The script answers a tool name the app wouldn't accept, or an input too large for the pipe, itself, so one bad call doesn't cut the connection. A plugin tool's reads come from the page's copy of the review, not from main's database connection, so `query_only` doesn't apply to them; there is no write method to call.
    - *Worth knowing:* because tools run without asking, text the model reads (an abstract, an attached PDF) can steer it into calling a tool with inputs of its choosing. The app's own code never writes, but a plugin's tool is trusted code and could do more than read (`ra.fs`, `ra.requestUrl`, its own `ra.ai` spending); plugin authors are to treat a tool's input as untrusted and keep tools free of side effects (to go in `docs/plugins/`, M12d). A tool can also read rows outside what the "This tab" chip sent, and its result goes to the provider.
  - **Skills:** `ra.ai.registerSkill({ id, name, description?, prompt })` offers standing instructions for the assistant (e.g. *Methods critic*). The assistant panel shows a *✦ Skill…* button beside the chips when plugins offer any; it opens a list (each skill's name, description and plugin; arrow keys and Enter work), and choosing one makes it the tab's skill, with focus on its chip's × (one per tab; choosing another replaces it), shown as a chip whose tooltip names the plugin and description, and removed with ×. While chosen, every message of that tab is sent with it added to the system prompt as instructions the user's own messages can override (owner, 2 Dec 2026); the token meter counts it, and the sent message notes *✦ Skill: Methods critic*. The choice is saved with the tab's view (`TabView.skill`, `<plugin id>/<skill id>`, and `skillName`; no migration). While its plugin is off the chip reads *Methods critic (plugin off)* and nothing is sent; it applies again when the plugin is back. Prompts are up to 20,000 characters; a `</skill>` inside one can't end the instructions early. Saved messages mark skills and tools as `/skill:…` and `/tool:…` context entries (a file name can't contain `/`). Plugin names in manifests are at most 100 characters.
  - **AI providers:** `ra.ai.registerProvider({ id, name, baseUrl, needsKey?, keyUrl?, models?, suggested? })` adds a provider to *Preferences → Assistant* (§10). It's a description of an OpenAI-compatible API only: the app talks to it with its own code, so the key the user saves for it (`safeStorage`, like the built-in ones) isn't handed to the plugin by any `ra` call. It's saved with the origin of the provider's address and only sent there: if a plugin update moves the provider elsewhere, the assistant says the address has changed and the key must be entered again. (Plugins have full access, so this guards against mistakes and lookalike updates, not against a hostile plugin.) Its id in the settings is `<plugin id>/<provider id>`; its address is fixed. `models` gives what the provider's model list can't (names, context sizes, prices in USD per million tokens), and those models are offered even if its list leaves them out; `suggested` are offered while no model is ticked. Main takes providers only from running plugins and drops them when the plugin stops or the page reloads (its plugins then register again). The model list is cached as the provider gives it; the plugin's details are added when it's read, so an updated plugin's prices apply at once. Functions for providers that don't speak the OpenAI format may come later (owner, 2 Dec 2026).
  - These calls go through main, which refuses any plugin that isn't running (so they're closed while community plugins are off or in Restricted mode). Main stops a plugin as soon as it's disabled or deleted, or community plugins are turned off; for 15 s after that the plugin can still make these calls, so its `onunload` can save. Errors reject with just the reason.
- **For plugin authors:** `examples/plugin-template/` is a TypeScript starter laid out like Obsidian's sample plugin: `manifest.json`, `main.ts`, `review-assistant.d.ts` (the API's types, generated from the app's source by `npm run plugin-types`; a test fails while a copy is stale) and an esbuild script. `npm run dev` there rebuilds into `<userData>/Plugins/<id>` on every save (`REVIEW_ASSISTANT_PLUGINS` picks another folder; the plugin is reloaded by turning it off and on until Developer mode's *Reload*, M12d); `npm run build` type-checks and writes `main.js` beside the manifest. `examples/word-count/` is an example built from it: a per-tab panel counting words in text and list columns (shown, checked or all rows, chosen in its settings section), in the app's four languages. `examples/deepseek/`, also built from it, adds DeepSeek as an AI provider, and `examples/abstract-summary/` gives the assistant a tool that summarises rows' abstracts with `ra.ai.complete`, plus a *Methods critic* skill (the abstracts' column is chosen in its settings section; one called "Abstract" is found by itself). The app's `npm run typecheck` checks all of them against the current API.
