import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { Provider } from '../../shared/ipc'
import { ProviderSchema } from '../../shared/schemas'
import { log } from '../log'
import { t } from '../i18n'

// API keys, one per provider, encrypted with Electron's safeStorage (Windows: DPAPI, tied
// to the user's Windows account) in <userData>/assistant-keys.json. Only main ever sees a
// key in plain text; the page can only ask whether one is saved.
//
// A plugin's provider declares its own address, so its key is saved with that address's
// origin and only handed out for the same one: if the plugin later points the provider
// somewhere else, the key isn't sent there until the user enters it again.

// The parts of electron's safeStorage used here, so tests can pass a fake.
export type Crypto = {
  isEncryptionAvailable(): boolean
  encryptString(text: string): Buffer
  decryptString(data: Buffer): string
}

export type KeyStore = {
  has(provider: Provider): boolean
  // The key, if saved, and saved for this origin when it was saved with one.
  get(provider: Provider, origin?: string): string | null
  origin(provider: Provider): string | null // the origin it was saved for, if any
  set(provider: Provider, key: string | null, origin?: string): void
}

// One saved key: its encrypted text (base64), and the origin it's bound to, if any.
type Stored = { data: string; origin: string | null }

export function createKeyStore(dir: string, crypto: Crypto): KeyStore {
  const file = join(dir, 'assistant-keys.json')

  const read = (): Record<Provider, Stored> => {
    if (!existsSync(file)) return {}
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
      const out: Record<Provider, Stored> = {}
      // Built-in providers and plugins' ("<plugin>/<provider>"). A plugin's key is kept
      // while the plugin is off, like its other settings.
      for (const [p, v] of Object.entries(raw)) {
        if (!ProviderSchema.safeParse(p).success) continue
        if (typeof v === 'string') out[p] = { data: v, origin: null }
        else if (v && typeof v === 'object') {
          const { key, origin } = v as Record<string, unknown>
          if (typeof key === 'string' && typeof origin === 'string') out[p] = { data: key, origin }
        }
      }
      return out
    } catch (err) {
      log.error(`Could not read the saved API keys: ${String(err)}`)
      return {}
    }
  }

  return {
    has: (provider) => read()[provider] !== undefined,
    origin: (provider) => read()[provider]?.origin ?? null,
    get(provider, origin) {
      const stored = read()[provider]
      if (stored === undefined) return null
      if (stored.origin !== null && stored.origin !== origin) return null
      try {
        return crypto.decryptString(Buffer.from(stored.data, 'base64'))
      } catch (err) {
        // e.g. the file was copied from another Windows account.
        log.error(`Could not decrypt the ${provider} API key: ${String(err)}`)
        return null
      }
    },
    set(provider, key, origin) {
      const all = read()
      if (key === null) delete all[provider]
      else {
        if (!crypto.isEncryptionAvailable()) {
          throw new Error(t('assistantMain.noSafeStorage'))
        }
        all[provider] = {
          data: crypto.encryptString(key).toString('base64'),
          origin: origin ?? null
        }
      }
      // Written as before for keys without an origin, so older versions still read them.
      const out = Object.fromEntries(
        Object.entries(all).map(([p, s]) => [
          p,
          s.origin === null ? s.data : { key: s.data, origin: s.origin }
        ])
      )
      mkdirSync(dir, { recursive: true })
      writeFileSync(`${file}.tmp`, JSON.stringify(out, null, 2), 'utf8')
      renameSync(`${file}.tmp`, file)
    }
  }
}
