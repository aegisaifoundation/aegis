import { OpenAICompatibleProvider } from '../providers/api/openai-compatible/index.ts';
import { OllamaProvider } from '../providers/local/ollama/index.ts';
import assert from 'node:assert/strict';
import test from 'node:test';

for (const [name, provider, config] of [
  ['nvidia', new OpenAICompatibleProvider(), {baseUrl:'https://integrate.api.nvidia.com/v1', model:process.env.AEGIS_TEST_NVIDIA_MODEL}],
  ['ollama', new OllamaProvider(), {host:process.env.AEGIS_TEST_OLLAMA || 'http://127.0.0.1:11434', model:'qwen2.5:0.5b'}]
]) {
  test(name + ' live streaming', {skip:process.env.AEGIS_LIVE_PROVIDERS !== '1', timeout:63000}, async () => {
    await provider.initialize({config});
    try {
      let answer = '';
      for await (const token of provider.streamChat([{role:'user',content:'What is 2 + 3? Answer with only the digit.'}],
          {temperature:0, maxTokens:256, signal:AbortSignal.timeout(60000)})) answer += token;
      assert.match(answer.trim(), /\b5\b/);
    } finally {
      await provider.shutdown();
    }
  });
}
