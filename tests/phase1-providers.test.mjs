import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { OpenAICompatibleProvider } from '../providers/api/openai-compatible/index.ts';
import { OllamaProvider } from '../providers/local/ollama/index.ts';
import { GGUFProvider } from '../providers/local/gguf/index.ts';

test('real provider adapters forward options and abort local fixture streams', { timeout: 10000 }, async t => {
  const bodies = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    bodies.push(JSON.parse(body));
    if (req.url === '/api/chat') {
      res.setHeader('Content-Type', 'application/x-ndjson');
      res.write('{"message":{"role":"assistant","content":"ok"},"done":false}\n');
    } else if (req.url === '/chat/completions') {
      res.setHeader('Content-Type', 'text/event-stream');
      res.write('data: {"choices":[{"delta":{"content":"ok"}}]}\n\n');
    } else res.write('ok');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const host = 'http://127.0.0.1:' + server.address().port;
  for (const provider of [new OpenAICompatibleProvider(), new OllamaProvider(), new GGUFProvider()]) {
    await provider.initialize({config: {model: 'mock', apiKey: 'fixture', baseUrl: host, host}});
    if (provider instanceof GGUFProvider) provider.endpoint = host + '/gguf';
    const controller = new AbortController();
    const stream = provider.streamChat([{role: 'user', content: 'hello'}], {
      temperature: 0, maxTokens: 256, signal: controller.signal
    });
    assert.equal((await stream.next()).value, 'ok');
    const body = bodies.at(-1);
    assert.equal((body.options ?? body).temperature, 0);
    assert.equal(body.options?.num_predict ?? body.maxTokens ?? body.max_tokens, 256);
    const pending = stream.next();
    controller.abort();
    await assert.rejects(pending);
  }
});
