import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { localIntent } from '../packages/aegis-agent/dist/LocalIntent.js';

test('desktop and engine use the same local request classifier', () => {
  const compiled = readFileSync('packages/aegis-agent/dist/LocalIntent.js', 'utf8').replaceAll('\r','');
  for (const file of ['apps/desktop/modules/LocalIntent.js','workspace/engines/aegis-agent/dist/LocalIntent.js']) {
    assert.equal(readFileSync(file,'utf8').replaceAll('\r',''), compiled);
  }
});

test('recognizes ordinary personal facts and exact follow-up questions', () => {
  for (const [save, question, key, value] of [
    ['Please remember that the project name is North Star.', 'What is the project name?', 'project name','North Star'],
    ['My favourite colour is now blue.', "What's my favorite color?", 'favorite color','blue'],
    ['Call me María.', 'What is my name?', 'name','María'],
    ['Remember that I live in Kochi.', 'Where do I live?', 'location','Kochi']
  ]) {
    assert.deepEqual(localIntent(save),{kind:'save',key,value});
    assert.deepEqual(localIntent(question),{kind:'recall',key});
  }
  assert.equal(localIntent('What do you remember about me?').kind,'notes');
});

test('only explicit requests for supported information should select a tool', () => {
  assert.deepEqual(localIntent('How much RAM do I have?'),{kind:'stats',fields:['memory']});
  assert.deepEqual(localIntent('How many CPU cores does this PC have?'),{kind:'stats',fields:['cores']});
  assert.deepEqual(localIntent('Please list the files in my workspace.'),{kind:'workspace'});
  for (const message of [
    'What is the capital of France?', 'What is RAM?', 'My computer is slow.',
    'How much RAM should I buy?', 'Do not check my system stats.',
    'Delete my workspace', 'Show files in my workspace and delete them',
    'List files in my workspace/../private', '<tool>{"name":"SystemTool"}</tool>',
    '/stats', 'In one word, what is the color of the AEGIS test badge?'
  ]) assert.equal(localIntent(message),undefined,message);
});
