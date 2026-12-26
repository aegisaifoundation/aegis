import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

test('desktop settings, tool cards, error states and per-session GGUF context', async () => {
  const stored = new Map();
  const nodes = [];
  const bubble = {};
  const body = { appendChild(node) { nodes.push(node); } };
  const row = { querySelector(selector) { return selector === '.msg-body' ? body : bubble; } };
  const window = {
    AegisTools: {
      createToolActivityCard(name) { return { name }; },
      updateToolActivityCard(card, output, failed) { Object.assign(card, { output, failed }); }
    },
    AegisMarkdown: { renderMarkdown: value => value },
    addEventListener() {}
  };
  const ui = vm.createContext({
    window, row, console, TextDecoder, AbortController, setInterval, clearInterval,
    document: {
      addEventListener() {}, createElement() { return {}; },
      getElementById() { return null; }, querySelector() { return null; }
    },
    localStorage: { getItem: key => stored.get(key) ?? null }
  });
  const run = source => vm.runInContext(source, ui);
  run(readFileSync('apps/desktop/app.js', 'utf8'));
  assert.equal(JSON.stringify(ui.generationSettings()), '{}');
  stored.set('setting_ai_temp', '0');
  stored.set('setting_ai_tokens', '512');
  assert.equal(JSON.stringify(ui.generationSettings()), '{"temperature":0,"maxTokens":512}');
  run('currentBotBubble = row');
  ui.handleEvent('tool_started', {name: 'files', input: {}});
  ui.handleEvent('tool_finished', {name: 'files', output: 'ok'});
  ui.handleEvent('response_chunk', {chunk: 'reply'});
  ui.handleEvent('execution_completed', {status: 'COMPLETED'});
  assert.deepEqual(nodes[0], {name: 'files', output: 'ok', failed: false});
  assert.equal(bubble.innerHTML, 'reply');
  run(readFileSync('apps/desktop/modules/activity.js', 'utf8'));
  const activity = window.AegisActivity;
  activity.startExecution('request');
  run('currentBotBubble = row');
  ui.handleEvent('tool_started', {tool: 'legacy'});
  ui.handleEvent('tool_finished', {tool: 'legacy', output: 'Error: failed'});
  assert.equal(nodes[1].failed, true);
  ui.handleEvent('runtime_error', {error: 'offline'});
  ui.handleEvent('execution_completed', {status: 'ERROR'});
  assert.equal(bubble.innerHTML, 'Request failed.');
  assert.equal(nodes[2].textContent, 'offline');
  assert.equal(activity.steps[2].status, 'failed');
  assert.equal(activity.steps.at(-1).detail, 'Request failed');
  activity.startExecution('second');
  run("ggufTurns.set('a', [{role:'user',content:'hi'}, {role:'assistant',content:'hello'}])");
  assert.equal(ui.ggufMessages('a', 'again').length, 3);
  assert.equal(ui.ggufMessages('b', 'again').length, 1);
  assert.equal(ui.ggufMessages('a', 'x'.repeat(4000)).length, 1);
  run('currentBotBubble = row; abortController = new AbortController()');
  ui.stopGeneration();
  assert.equal(run('abortController.signal.aborted'), true);
  ui.finishGeneration();
  assert.match(bubble.innerHTML, /Stopped/);
  assert.equal(activity.steps.at(-1).detail, 'Stop requested');
});
