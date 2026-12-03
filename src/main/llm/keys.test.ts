import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { createKeyStore, type Crypto } from './keys'

const dirs: string[] = []
const tempDir = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'ra-keys-'))
  dirs.push(d)
  return d
}
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))

// Reverses the text: enough to show the file never holds the key as typed.
const fake = (available = true): Crypto => ({
  isEncryptionAvailable: () => available,
  encryptString: (t) => Buffer.from([...t].reverse().join('')),
  decryptString: (b) => [...b.toString()].reverse().join('')
})

describe('key store', () => {
  it('saves keys encrypted, per provider, and removes them', () => {
    const dir = tempDir()
    const keys = createKeyStore(dir, fake())
    expect(keys.has('openrouter')).toBe(false)
    expect(keys.get('openrouter')).toBeNull()
    keys.set('openrouter', 'sk-or-secret')
    keys.set('openai', 'sk-other')
    expect(readFileSync(join(dir, 'assistant-keys.json'), 'utf8')).not.toContain('secret')
    // A fresh store reads the file again.
    const again = createKeyStore(dir, fake())
    expect(again.get('openrouter')).toBe('sk-or-secret')
    expect(again.has('ollama')).toBe(false)
    again.set('openrouter', null)
    expect(again.has('openrouter')).toBe(false)
    expect(again.get('openai')).toBe('sk-other')
  })

  it('keeps plugins’ keys, bound to the address they were saved for', () => {
    const dir = tempDir()
    const keys = createKeyStore(dir, fake())
    keys.set('ds/deepseek', 'sk-ds', 'https://api.deepseek.com')
    const again = createKeyStore(dir, fake())
    expect(again.get('ds/deepseek', 'https://api.deepseek.com')).toBe('sk-ds')
    expect(again.get('ds/deepseek', 'https://elsewhere.example')).toBeNull()
    expect(again.get('ds/deepseek')).toBeNull()
    expect(again.has('ds/deepseek')).toBe(true)
    expect(again.origin('ds/deepseek')).toBe('https://api.deepseek.com')
  })

  it('ignores entries that aren’t a provider’s', () => {
    const dir = tempDir()
    const keys = createKeyStore(dir, fake())
    keys.set('openrouter', 'k')
    const file = join(dir, 'assistant-keys.json')
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    writeFileSync(file, JSON.stringify({ ...raw, '../x': 'y', 'a/b/c': 'z', 'p/q': { key: 1 } }))
    keys.set('openai', 'k2') // rewriting drops them
    expect(Object.keys(JSON.parse(readFileSync(file, 'utf8')))).toEqual(['openrouter', 'openai'])
  })

  it('refuses to save when encryption is unavailable', () => {
    const keys = createKeyStore(tempDir(), fake(false))
    expect(() => keys.set('openrouter', 'k')).toThrow(/securely/)
    expect(keys.has('openrouter')).toBe(false)
  })
})
