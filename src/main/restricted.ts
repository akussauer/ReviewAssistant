import { existsSync, rmSync, writeFileSync } from 'fs'

// Restricted mode's plain parts (spec §15), apart from Electron so they can be tested:
// the "plugins running" marker file, and what to do at startup.

export type Marker = {
  set(on: boolean): void // write it while plugins run; remove it otherwise
  // Whether it was there, removing it either way: a session that runs no plugins (e.g.
  // --plugins-off) must not leave it behind, or the next start would ask again.
  takeFound(): boolean
}

export function createMarker(file: string, onError: (err: unknown) => void): Marker {
  let on = false
  return {
    set(next) {
      if (next === on) return
      on = next
      try {
        if (next) writeFileSync(file, new Date().toISOString(), 'utf8')
        else rmSync(file, { force: true })
      } catch (err) {
        onError(err)
      }
    },
    takeFound() {
      const found = existsSync(file)
      try {
        rmSync(file, { force: true })
      } catch (err) {
        onError(err)
      }
      return found
    }
  }
}

// off: plugins stay off this session (the --plugins-off switch) · ask: the last session
// with plugins ended without quitting, so offer to start with them off · run: as set.
// When plugins wouldn't run anyway, there's nothing to ask.
export function startChoice(o: {
  offSwitch: boolean
  markerFound: boolean
  pluginsWouldRun: boolean
}): 'off' | 'ask' | 'run' {
  if (o.offSwitch) return 'off'
  if (!o.pluginsWouldRun) return 'run'
  return o.markerFound ? 'ask' : 'run'
}
