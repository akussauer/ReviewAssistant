import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { exampleDirs, pluginTypes, typesFiles } from '../../scripts/plugin-types.mjs'

// The plugin template and examples (plan M12a step 3) carry their own copy of the API's
// types and build script; these keep the copies in step with the app.

const read = (file: string): string => readFileSync(file, 'utf8').replace(/\r\n/g, '\n')

describe('plugin examples', () => {
  it('have review-assistant.d.ts up to date (run `npm run plugin-types`)', () => {
    const fresh = pluginTypes()
    for (const file of typesFiles) expect(read(file), file).toBe(fresh)
  }, 30_000)

  it('share the template’s build script and settings', () => {
    const [template, ...examples] = exampleDirs
    for (const file of ['esbuild.config.mjs', 'tsconfig.json', '.gitignore'])
      for (const dir of examples)
        expect(read(join(dir, file)), `${dir}/${file}`).toBe(read(join(template, file)))
  })
})
