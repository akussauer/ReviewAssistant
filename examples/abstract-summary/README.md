# Abstract summary

An example Review Assistant plugin, built from [the plugin template](../plugin-template):
it gives the assistant a **tool** that summarises the abstracts of the rows it names, one
or two sentences each, using your own AI model.

It shows `ra.ai.registerTool` (the assistant decides when to use it, and the reply shows
"Used: Abstract summary") and `ra.ai.complete` (the tool asks the model for each summary;
what that costs is added to this plugin's total in Settings > Plugins). Tools only read
the review.

To use it:

1. In this folder, run `npm install`, then `npm run dev`. That builds `main.js` straight
   into the app's Plugins folder, with `manifest.json`; stop it with Ctrl+C.
2. Turn the plugin on in Settings > Plugins. If your abstracts aren't in a column called
   "Abstract", choose the column in its section there.
3. In the assistant panel, ask e.g. "Summarise the abstracts of these studies".

Tools work with OpenRouter, Anthropic and OpenAI-compatible providers, not with Ollama.
