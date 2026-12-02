import { Plugin, type PluginApp } from 'review-assistant'

// DeepSeek as an AI provider: an example plugin, built from the plugin template.
//
// DeepSeek's API speaks the OpenAI format, so it already works through Preferences >
// Assistant > "OpenAI-compatible". What this plugin adds is a ready-made entry: the right
// address, a link to get a key, and the models' context sizes and prices (DeepSeek's own
// model list has only their ids), so the chat panel can show costs.
//
// The plugin only describes the provider. Review Assistant does the talking, and the key
// you save in Preferences stays with the app: this plugin never sees it.

export default class DeepSeek extends Plugin {
  onload(ra: PluginApp): void {
    ra.ai.registerProvider({
      id: 'deepseek',
      name: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1',
      keyUrl: 'https://platform.deepseek.com/api_keys',
      // Prices in US dollars per million tokens (input without cache hits, and output),
      // from https://api-docs.deepseek.com/quick_start/pricing. Check them there: a
      // plugin update is needed when they change.
      models: [
        {
          id: 'deepseek-chat',
          name: 'DeepSeek Chat',
          contextLength: 128_000,
          priceIn: 0.28,
          priceOut: 0.42
        },
        {
          id: 'deepseek-reasoner',
          name: 'DeepSeek Reasoner (thinks first)',
          contextLength: 128_000,
          priceIn: 0.28,
          priceOut: 0.42
        }
      ],
      suggested: ['deepseek-chat', 'deepseek-reasoner']
    })
  }
}
