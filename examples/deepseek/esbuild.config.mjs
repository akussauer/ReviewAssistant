// Builds main.ts into one main.js that Review Assistant can load.
//
//   npm run dev    rebuilds on every save, straight into the app's Plugins folder
//                  (then turn the plugin off and on in Settings > Plugins to reload it)
//   npm run build  type-checks and writes main.js next to manifest.json, for sharing
//
// Set REVIEW_ASSISTANT_PLUGINS to use another Plugins folder.
import esbuild from 'esbuild'
import { copyFileSync, mkdirSync, readFileSync, watch as watchFile } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const watch = process.argv.includes('--watch')
const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'))

// The app's Plugins folder: <userData>/Plugins.
function pluginsFolder() {
  if (process.env.REVIEW_ASSISTANT_PLUGINS) return process.env.REVIEW_ASSISTANT_PLUGINS
  const appData =
    process.platform === 'win32'
      ? (process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'))
      : process.platform === 'darwin'
        ? join(homedir(), 'Library', 'Application Support')
        : (process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'))
  return join(appData, 'ReviewAssistant', 'Plugins')
}

// A plugin can't import from the app like a normal package: the app hands over what it
// offers as window.ReviewAssistant, and this turns the import into a read of that.
const reviewAssistant = {
  name: 'review-assistant',
  setup(build) {
    build.onResolve({ filter: /^review-assistant$/ }, () => ({ path: 'ra', namespace: 'ra' }))
    build.onLoad({ filter: /.*/, namespace: 'ra' }, () => ({
      contents: 'export const { Plugin, apiVersion } = window.ReviewAssistant',
      loader: 'js'
    }))
  }
}

const outDir = watch ? join(pluginsFolder(), manifest.id) : '.'

// manifest.json goes along with every build (and a change to it starts one, below).
const copyManifest = {
  name: 'copy-manifest',
  setup(build) {
    build.onEnd((result) => {
      if (!watch || result.errors.length) return
      copyFileSync('manifest.json', join(outDir, 'manifest.json'))
      console.log(`[${new Date().toLocaleTimeString()}] built into ${outDir}`)
    })
  }
}

if (watch) mkdirSync(outDir, { recursive: true })

const context = await esbuild.context({
  entryPoints: ['main.ts'],
  outfile: join(outDir, 'main.js'),
  bundle: true,
  format: 'esm', // the app loads main.js as a module and takes its default export
  target: 'es2022',
  sourcemap: watch ? 'inline' : false, // DevTools shows main.ts while developing
  logLevel: 'info',
  plugins: [reviewAssistant, copyManifest]
})

if (watch) {
  await context.watch()
  // esbuild watches only the code it bundles.
  watchFile('manifest.json', () => void context.rebuild().catch(() => {}))
} else {
  await context.rebuild()
  await context.dispose()
}
