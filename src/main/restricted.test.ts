import { existsSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { createMarker, startChoice } from './restricted'

// Restricted mode (spec §15): the "plugins running" marker and the startup choice.

const dirs: string[] = []
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))
const markerIn = (): {
  file: string
  errors: unknown[]
  marker: ReturnType<typeof createMarker>
} => {
  const dir = mkdtempSync(join(tmpdir(), 'ra-marker-'))
  dirs.push(dir)
  const file = join(dir, 'plugins-running')
  const errors: unknown[] = []
  return { file, errors, marker: createMarker(file, (e) => errors.push(e)) }
}

describe('the plugins-running marker', () => {
  it('exists only while plugins run', () => {
    const { file, marker } = markerIn()
    marker.set(true)
    expect(existsSync(file)).toBe(true)
    marker.set(false)
    expect(existsSync(file)).toBe(false)
  })

  it('is found once after a session that didn’t quit, and removed then', () => {
    const { file, marker } = markerIn()
    marker.set(true) // the app is killed here: nothing removes it
    const next = createMarker(file, () => {})
    expect(next.takeFound()).toBe(true)
    expect(existsSync(file)).toBe(false)
    expect(next.takeFound()).toBe(false)
  })

  it('reports a marker it can’t write instead of throwing', () => {
    const { errors } = markerIn()
    const bad = createMarker(join(tmpdir(), 'no-such-folder-ra', 'x', 'plugins-running'), (e) =>
      errors.push(e)
    )
    expect(() => bad.set(true)).not.toThrow()
    expect(errors).toHaveLength(1)
  })
})

describe('startChoice', () => {
  const base = { offSwitch: false, markerFound: false, pluginsWouldRun: true }
  it('asks only when plugins would run and the last session didn’t quit', () => {
    expect(startChoice(base)).toBe('run')
    expect(startChoice({ ...base, markerFound: true })).toBe('ask')
    expect(startChoice({ ...base, markerFound: true, pluginsWouldRun: false })).toBe('run')
  })
  it('keeps plugins off with --plugins-off, without asking', () => {
    expect(startChoice({ ...base, offSwitch: true, markerFound: true })).toBe('off')
  })
})
