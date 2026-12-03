import { SUGGESTED_MODELS } from '../../shared/assistant'
import {
  BUILTIN_PROVIDERS,
  type BuiltinProvider,
  type ModelInfo,
  type PluginProviderInput,
  type Provider,
  type ProviderInfo
} from '../../shared/ipc'

// Every AI provider the assistant can use (spec §10, §15): the built-in ones, and those
// plugins add. A plugin's provider is only a description: the app talks to it with the
// same code as its built-in OpenAI-compatible one, so its key never leaves main.

// How the app talks to a provider: its own format for each built-in kind; plugin
// providers are always 'openai' (the OpenAI chat-completions format).
export type ProviderKind = BuiltinProvider

export type ProviderSpec = ProviderInfo & {
  kind: ProviderKind
  models: ModelInfo[] // what the provider's own list can't tell (plugin providers)
}

const BUILTIN: Record<BuiltinProvider, Omit<ProviderSpec, 'id' | 'kind' | 'name' | 'suggested'>> = {
  openrouter: {
    needsKey: true,
    addressEditable: false,
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/keys',
    plugin: null,
    models: []
  },
  anthropic: {
    needsKey: true,
    addressEditable: false,
    defaultBaseUrl: 'https://api.anthropic.com',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    plugin: null,
    models: []
  },
  openai: {
    needsKey: true,
    addressEditable: true,
    defaultBaseUrl: 'https://api.openai.com/v1',
    keyUrl: null,
    plugin: null,
    models: []
  },
  ollama: {
    needsKey: false,
    addressEditable: true,
    defaultBaseUrl: 'http://localhost:11434',
    keyUrl: null,
    plugin: null,
    models: []
  }
}

const builtins: ProviderSpec[] = BUILTIN_PROVIDERS.map((id) => ({
  ...BUILTIN[id],
  id,
  kind: id,
  name: id, // the page shows its translated name
  suggested: SUGGESTED_MODELS[id]
}))

// The plugin's id -> its providers, in the order it registered them.
const fromPlugins = new Map<string, ProviderSpec[]>()
const listeners = new Set<() => void>()

const all = (): ProviderSpec[] => [...builtins, ...[...fromPlugins.values()].flat()]

export const providerSpec = (id: Provider): ProviderSpec | undefined =>
  all().find((p) => p.id === id)

// Without the model details, which only main needs.
export const listProviders = (): ProviderInfo[] =>
  all().map(({ kind, models, ...info }) => (void kind, void models, info))

export function onProvidersChanged(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

const perToken = (perMillion: number | undefined): number | null =>
  perMillion === undefined ? null : perMillion / 1_000_000

// A plugin's providers, replacing what it registered before ([] removes them all).
export function setPluginProviders(
  plugin: { id: string; name: string },
  list: PluginProviderInput[]
): void {
  const before = JSON.stringify(fromPlugins.get(plugin.id) ?? [])
  const specs = list.map((p): ProviderSpec => ({
    id: `${plugin.id}/${p.id}`,
    name: p.name,
    kind: 'openai',
    needsKey: p.needsKey ?? true,
    addressEditable: false,
    defaultBaseUrl: p.baseUrl,
    keyUrl: p.keyUrl ?? null,
    suggested: p.suggested ?? [],
    plugin: { ...plugin },
    models: (p.models ?? []).map((m) => ({
      id: m.id,
      name: m.name ?? m.id,
      contextLength: m.contextLength ?? null,
      priceIn: perToken(m.priceIn),
      priceOut: perToken(m.priceOut)
    }))
  }))
  if (specs.length) fromPlugins.set(plugin.id, specs)
  else fromPlugins.delete(plugin.id)
  if (JSON.stringify(specs) !== before) listeners.forEach((cb) => cb())
}

// Every plugin's providers go, e.g. when the page reloads: its plugins start afresh and
// register again, and one that no longer does shouldn't keep a provider (and its key).
export function clearPluginProviders(): void {
  if (!fromPlugins.size) return
  fromPlugins.clear()
  listeners.forEach((cb) => cb())
}

// The provider's model list with what its plugin says about them: the plugin's names,
// context sizes and prices win, and its models are offered even if the list leaves them out.
export function withDeclaredModels(spec: ProviderSpec, fetched: ModelInfo[]): ModelInfo[] {
  if (!spec.models.length) return fetched
  const declared = new Map(spec.models.map((m) => [m.id, m]))
  const merged = fetched.map((m) => {
    const d = declared.get(m.id)
    if (!d) return m
    declared.delete(m.id)
    return {
      id: m.id,
      name: d.name !== d.id ? d.name : m.name,
      contextLength: d.contextLength ?? m.contextLength,
      priceIn: d.priceIn ?? m.priceIn,
      priceOut: d.priceOut ?? m.priceOut
    }
  })
  return [...merged, ...declared.values()]
}
