// A stand-in AI provider for trying the assistant and plugins' ra.ai without spending
// anything (developer tool, not part of the app). It speaks the OpenAI format the app's
// "OpenAI-compatible" provider uses:
//
//   node scripts/fake-ai-server.mjs          (Ctrl+C to stop)
//
// Then in Preferences > Assistant: provider "OpenAI-compatible", address
// http://127.0.0.1:8787/v1, any key (e.g. "sk-fake"), Test, Load models, tick "fake-model".
//
// It lists one model, "fake-model", and streams back "You said: <your last message>" a
// word at a time, reporting a cost of $0.0015 per reply (as OpenRouter does), so costs
// show up too. Each request is printed here.
import { createServer } from 'node:http'

const PORT = 8787

createServer((req, res) => {
  if (req.url === '/v1/models') {
    res.writeHead(200, { 'content-type': 'application/json' })
    return res.end(JSON.stringify({ data: [{ id: 'fake-model' }] }))
  }
  if (req.url === '/v1/chat/completions' && req.method === 'POST') {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', async () => {
      const { messages } = JSON.parse(body)
      console.log('request:', JSON.stringify(messages))
      const last = messages.filter((m) => m.role === 'user').at(-1)?.content ?? ''
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      for (const word of `You said: ${last}`.split(' ')) {
        if (res.destroyed) return // the app cancelled
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: word + ' ' } }] })}\n\n`)
        await new Promise((r) => setTimeout(r, 150))
      }
      const usage = { prompt_tokens: 1000, completion_tokens: 500, cost: 0.0015 }
      res.write(`data: ${JSON.stringify({ choices: [], usage })}\n\n`)
      res.end('data: [DONE]\n\n')
    })
    return
  }
  res.writeHead(404).end()
}).listen(PORT, '127.0.0.1', () =>
  console.log(`Fake AI provider on http://127.0.0.1:${PORT}/v1 (Ctrl+C to stop)`)
)
