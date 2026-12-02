# DeepSeek

An example Review Assistant plugin, built from [the plugin template](../plugin-template):
it adds **DeepSeek** to Preferences > Assistant as an AI provider, next to the built-in
ones.

It shows `ra.ai.registerProvider`. A plugin only describes a provider: its address,
where to get a key, and its models' context sizes and prices. Review Assistant does the
talking (DeepSeek's API uses the OpenAI format), and the key you save stays with the app;
the plugin never sees it.

To use it:

1. In this folder, run `npm install`, then `npm run dev`. That builds `main.js` straight
   into the app's Plugins folder (`%APPDATA%\ReviewAssistant\Plugins\deepseek` on
   Windows), with `manifest.json`; stop it with Ctrl+C. (Or run `npm run build`, which
   writes `main.js` here, and copy `main.js` and `manifest.json` into that folder
   yourself. Copying this folder as it is doesn't work: `main.ts` is the source, and the
   app only loads the built `main.js`.)
2. Turn the plugin on in Settings > Plugins.
3. Pick **DeepSeek** in Preferences > Assistant, paste a key from DeepSeek, and click
   **Test**.

The prices in `main.ts` come from DeepSeek's pricing page; check them there.
