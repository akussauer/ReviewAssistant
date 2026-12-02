// Writes the plugin API's type definitions (spec §15) into the starter template and the
// example plugins, as one `review-assistant.d.ts` each, from the app's own source:
// src/shared/pluginApi.ts (the `ra` object) and src/renderer/src/plugins/Plugin.ts (the
// base class). Run with `npm run plugin-types` after changing either; a test fails while a
// copy is out of date. (M12d turns this into the @review-assistant/plugin-api package.)
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
// Each example is a copy of the template, so each has its own.
export const exampleDirs = ['plugin-template', 'word-count', 'deepseek', 'abstract-summary'].map(
  (d) => join(root, 'examples', d)
)
export const typesFiles = exampleDirs.map((d) => join(d, 'review-assistant.d.ts'))

// The apiVersion these types describe, as the app's source has it.
const apiVersion = () =>
  readFileSync(join(root, 'src/shared/ipc.ts'), 'utf8').match(
    /export const PLUGIN_API_VERSION = (\d+)/
  )[1]

const header =
  () => `// The Review Assistant plugin API (apiVersion ${apiVersion()}), for TypeScript and editor hints.
// Generated from the app's source by scripts/plugin-types.mjs: don't edit by hand.
`

// What \`import … from 'review-assistant'\` gives a plugin. At run time esbuild.config.mjs
// turns it into a read of window.ReviewAssistant, which has exactly Plugin and apiVersion.
const MODULE = `
declare module 'review-assistant' {
  export { Plugin } from 'renderer/src/plugins/Plugin'
  export type * from 'shared/pluginApi'
  export type { CellValue, ColumnType, ListStyle, TabType } from 'shared/ipc'
  export const apiVersion: number
}
`

// The declarations as text. With `outFile`, TypeScript writes every module into one file
// as `declare module "shared/ipc" { … }`, named by its path under src/.
export function pluginTypes() {
  const out = mkdtempSync(join(tmpdir(), 'ra-plugin-types-'))
  try {
    const outFile = join(out, 'all.d.ts')
    const program = ts.createProgram(
      [join(root, 'src/shared/pluginApi.ts'), join(root, 'src/renderer/src/plugins/Plugin.ts')],
      {
        declaration: true,
        emitDeclarationOnly: true,
        outFile,
        module: ts.ModuleKind.AMD,
        rootDir: join(root, 'src'),
        target: ts.ScriptTarget.ES2022,
        lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
        strict: true,
        skipLibCheck: true,
        types: []
      }
    )
    const result = program.emit()
    const errors = ts
      .getPreEmitDiagnostics(program)
      .concat(result.diagnostics)
      .filter((d) => d.category === ts.DiagnosticCategory.Error)
    if (errors.length)
      throw new Error(ts.formatDiagnostics(errors, ts.createCompilerHost({})).trim())
    const body = readFileSync(outFile, 'utf8').replace(/\r\n/g, '\n')
    return header() + body + MODULE
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const text = pluginTypes()
  for (const file of typesFiles) {
    writeFileSync(file, text, 'utf8')
    console.log(`Wrote ${file}`)
  }
}
