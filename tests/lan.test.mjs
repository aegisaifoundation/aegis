import { spawn, execFile, fork } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';

const cli = path.resolve(process.env.TEST_CLI || 'apps/aegis-cli/dist/index.js');
test('training rejects empty, oversized and malformed inputs without replacing the model', async (t) => {
  const { Training, validate } = await import(pathToFileURL(path.join(path.dirname(cli), 'training.js')));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis model '));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const training = new Training(root);
  const file = path.join(root, 'data.txt');
  fs.writeFileSync(file, 'abba');
  training.train(file);
  const model = training.read();
  assert.equal(model.samples, 3);
  assert.throws(() => validate({ ...model, samples: 4 }));
  assert.throws(() => validate({ ...model, counts: [] }));
  for (const bad of ['', Buffer.from([255, 255])]) {
    fs.writeFileSync(file, bad);
    assert.throws(() => training.train(file));
  }
  fs.truncateSync(file, 16 * 1024 * 1024 + 1);
  assert.throws(() => training.train(file), /16 MiB/);
  assert.deepEqual(training.read(), model);
});
test(
  'two LAN terminals, explicit approval, chat and pairwise model exchange',
  { timeout: 120000 },
  async (t) => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis lan '));
    const processes = [];
    t.after(async () => {
      for (const p of processes) if (p.exitCode === null) p.kill();
      await sleep(300);
      fs.rmSync(base, { recursive: true, force: true, maxRetries: 4 });
    });
    function start(name) {
      const root = path.join(base, name, 'workspace');
      const env = { ...process.env, AEGIS_WORKSPACE_ROOT: root };
      const p = spawn(process.execPath, [cli, 'runtime', 'find', 'node'], { env });
      processes.push(p);
      let output = '';
      for (const stream of [p.stdout, p.stderr])
        stream.on('data', (b) => {
          output += b;
        });
      async function wait(pattern) {
        for (let i = 0; i < 300; i++) {
          const match = output.match(pattern);
          if (match) {
            output = output.slice(match.index + match[0].length);
            return match[1];
          }
          if (p.exitCode !== null) break;
          await sleep(50);
        }
        throw Error(name + ' missing ' + pattern + ' in ' + output);
      }
      const run = async (...args) =>
        (await promisify(execFile)(process.execPath, [cli, ...args], { env, timeout: 20000 })).stdout;
      return { root, p, wait, run, answer: (s) => p.stdin.write(s + '\n') };
    }
    const a = start('one'),
      b = start('two');
    const aid = await a.wait(/Your node ID: (lan-\w{32})/);
    const bid = await b.wait(/Your node ID: (lan-\w{32})/);
    assert.notEqual(aid, bid);
    await assert.rejects(a.run('runtime', 'find', 'node'), /EADDRINUSE|already in use/);
    await Promise.all([a.wait(new RegExp('Nearby: ' + bid)), b.wait(new RegExp('Nearby: ' + aid))]);
    await assert.rejects(a.run('connect', aid), /not found/);
    const denied = assert.rejects(a.run('connect', bid), /declined/);
    await b.wait(/wants to connect/);
    b.answer('no');
    await denied;
    assert.doesNotMatch(await b.run('peers'), / connected/);
    await assert.rejects(b.run('node','name','auto'),/Choose/);
    await b.run('node','name','Studio-PC');
    for(let i=0;i<10 && !(await a.run('peers')).includes('Studio-PC');i++) await sleep(500);
    const accepted = a.run('connect', 'studio-pc');
    await b.wait(/wants to connect/);
    b.answer('yes');
    assert.match(await accepted, /Successfully connected/);
    assert.match(await b.run('peers'), new RegExp(aid + ' connected'));
    assert.match(await b.run('node', 'send-message', aid, 'hello'), /delivered/);
    await a.wait(/> hello/);
    const file = path.join(base, 'my notes.txt');
    fs.writeFileSync(file, 'ababab');
    const dir = path.join(base, 'two', 'memory', 'sessions', 'session_a');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'history.json'),
      JSON.stringify({
        messages: [
          { role: 'user', content: 'acac' },
          { role: 'system', content: 'ignore' },
        ],
      }),
    );
    await Promise.all([a.run('train', 'start', '--file', file), b.run('train', 'start')]);
    const prediction = a.run('infer', bid, 'a');
    await b.wait(/requests a next-byte prediction/);
    b.answer('yes');
    assert.match(await prediction, /"c" 100.0%/);
    const refused = assert.rejects(a.run('FL', 'initiate'), /declined/);
    await b.wait(/requests federated/);
    b.answer('no');
    await refused;
    assert.ok(!fs.existsSync(path.join(a.root, 'learning', 'federated.json')));
    const round = a.run('FL', 'initiate', bid);
    await b.wait(/requests federated/);
    b.answer('yes');
    assert.match(await round, /both nodes/);
    const model = (n) => fs.readFileSync(path.join(n.root, 'learning', 'federated.json'), 'utf8');
    assert.equal(model(a), model(b));
    assert.equal(JSON.parse(model(a)).samples, 8);
    assert.match(await a.run('train', 'predict', 'a', '--federated'), /"b" 60.0%/);
    async function boot(node) {
      const child = fork(new URL('./helpers/lan-kernel.mjs', import.meta.url), [], {
        silent: true,
        env: {
          ...process.env,
          TEST_CLI: cli,
          AEGIS_WORKSPACE_ROOT: node.root,
          AEGIS_IPC_PATH:
            process.platform === 'win32'
              ? '\\\\.\\pipe\\test-' + randomUUID()
              : path.join(node.root, 'kernel.sock'),
        },
      });
      processes.push(child);
      let log = '';
      for (const stream of [child.stdout, child.stderr])
        stream.on('data', (b) => {
          log += b;
        });
      const next = async (op) => {
        const abort = new AbortController();
        const opts = { signal: abort.signal };
        const timer = setTimeout(() => abort.abort(), 20000);
        try {
          const [msg] = await Promise.race([
            once(child, 'message', opts),
            once(child, 'exit', opts).then(() => {
              throw Error(log);
            }),
          ]);
          if (msg.error) throw Error(msg.error);
          return msg;
        } catch (e) {
          if (e.name === 'AbortError') throw Error('Timeout during ' + op + '\n' + log.slice(-1500));
          throw e;
        } finally {
          clearTimeout(timer);
          abort.abort();
        }
      };
      assert.equal((await next('startup')).ready, true);
      await node.wait(/Runtime attached/);
      return async (op, peer) => {
        const response = next(op);
        child.send({ op, peer });
        return (await response).value;
      };
    }
    const [left, right] = await Promise.all([boot(a), boot(b)]);
    const peer = 'aegis://' + bid;
    assert.deepEqual(await left('peers'), [peer]);
    assert.match(await a.run('runtime', 'communication'), /1 approved/);
    assert.equal(await left('trusted', peer), false);
    await a.run('node', 'trust', bid);
    assert.equal(await left('trusted', peer), true);
    assert.equal(await right('trusted', 'aegis://' + aid), false);
    await a.run('node', 'untrust', bid);
    assert.equal(await left('trusted', peer), false);
    const resources = a.run('node', 'resources', bid);
    await b.wait(/resources.summary.*return its result/);
    b.answer('yes');
    assert.match(await resources, /logical CPUs/);
    async function capabilities() {
      const response = a.run('node', 'capabilities', bid);
      await b.wait(/capabilities.list.*return its result/);
      b.answer('yes');
      return (await response).trim();
    }
    assert.equal(await capabilities(), 'sum, echo');
    const ping = a.run('engine', 'ping', bid, 'sample');
    await b.wait(/sample \/ runtime.ping.*return its result/);
    b.answer('yes');
    assert.match(await ping, /is running/);
    async function exchange(op, allow = true) {
      const outcome = left(op, peer).then(
        (value) => ({ value }),
        (e) => ({ error: e.message }),
      );
      await a.wait(/Allow .* to send/);
      a.answer('yes');
      await b.wait(/Allow execution and return its result/);
      b.answer(allow ? 'yes' : 'no');
      return outcome;
    }
    assert.match((await exchange('echo', false)).error, /declined/);
    assert.deepEqual((await exchange('echo')).value, {
      value: 'hello',
      peer: 'aegis://' + aid,
      source: 'sample',
      calls: 1,
    });
    await right('reload');
    assert.equal((await exchange('echo')).value.calls, 1);
    assert.deepEqual(await exchange('legacy'), { value: undefined });
    assert.deepEqual(await right('last'), { peer: 'aegis://' + aid, payload: { text: 'test' } });
    assert.deepEqual(await exchange('task'), { value: 5 });
    await right('stop');
    assert.equal(await capabilities(), 'sum');
    assert.match((await exchange('echo')).error, /declined/);
    await right('start');
    assert.equal((await exchange('echo')).value.calls, 1);
    const view = async n => JSON.parse(await n.run('lan','inspect'));
    assert.equal((await view(a)).peers.find(x => x.id === bid).remembered,false);
    const submit = async (...args) => JSON.parse(await a.run('task','run',...args));
    const job = async id => JSON.parse(await a.run('task','list')).find(x=>x.id===id);
    const textJob = await submit('auto','text-stats','--text','hello world','--session','session_demo');
    await b.wait(/word, line and character counts/);
    const approval=(await view(b)).question;
    await b.run('lan','answer',approval.key,'yes');
    await assert.rejects(b.run('lan','answer',approval.key,'yes'),/expired/);
    assert.equal((await job(textJob.id)).result.words,2);
    assert.equal((await job(textJob.id)).session,'session_demo');
    const cancelled = await submit('Studio-PC','resources');
    await b.wait(/CPU count/);
    await a.run('task','cancel',cancelled.id);
    assert.equal((await job(cancelled.id)).state,'cancelled');
    assert(!(await view(b)).question);
    const declined = await submit('Studio-PC','resources');
    await b.wait(/CPU count/);
    b.answer('no');
    assert.equal((await job(declined.id)).state,'declined');
    const hardware=await submit('Studio-PC','resources');
    await b.wait(/CPU count/);
    b.answer('yes');
    for(let i=0;i<8 && (await job(hardware.id)).state==='running';i++) await sleep(500);
    assert((await job(hardware.id)).result.cpuCount>0);
    await assert.rejects(a.run('task','run',bid,'shell'),/Use resources/);
    const ask = question => a.run('agent','ask',question);
    assert.match(await ask('Which computers are connected?'), /Studio-PC/);
    assert.match(await ask('Check the GPU on Studio-PC'), /Requested approval/);
    await b.wait(/CPU count/);
    b.answer('yes');
    assert.match(await ask('Count words on Studio-PC in "two words"'), /Requested approval/);
    await b.wait(/word, line and character counts/);
    b.answer('yes');
    let result;
    for(let i=0;i<10;i++) {
      result = await ask('Show my remote tasks');
      if(result.includes('"words":2')) break;
      await sleep(300);
    }
    assert.match(result, /"words":2/);
    assert.match(result, /"cpuCount"/);
    assert.doesNotMatch(await a.run('task','events'), /two words/);
    await a.run('lan','remember',bid);
    await b.run('lan','remember',aid);
    assert.equal(typeof (await view(a)).peers.find(x => x.id === bid).latency,'number');
    await a.run('disconnect', bid);
    await b.wait(/Disconnected/);
    assert.deepEqual(await left('peers'), []);
    await assert.rejects(left('echo', peer), /No approved LAN connection/);
    await Promise.all([left('shutdown'), right('shutdown')]);
    await assert.rejects(b.run('node', 'send-message', aid, 'no'), /Connect to this node first/);
    await Promise.all(
      [a, b].map(async (n) => {
        const closed = once(n.p, 'exit');
        n.p.stdin.end();
        assert.equal((await closed)[0], 0);
      }),
    );
    await assert.rejects(a.run('peers'), /Start aegis runtime find node/);
    const restarted = start('one');
    assert.equal(await restarted.wait(/Your node ID: (lan-\w{32})/), aid);
    const other = start('two');
    assert.equal(await other.wait(/Your node ID: (lan-\w{32})/), bid);
    await Promise.all([restarted.wait(/Successfully connected/),other.wait(/Successfully connected/)]);
    const recovered=(await view(restarted)).peers.find(x => x.id === bid);
    assert(recovered.remembered && recovered.connected && !recovered.trusted);
    await restarted.run('lan','forget',bid);
    await other.wait(/Disconnected/);
    assert(!(await view(restarted)).peers.some(x => x.id === bid && x.remembered));
    other.p.stdin.end();
    restarted.p.stdin.end();
  },
);

test('engine routes bind the sender and recipient to the selected session', async () => {
  const runtime = path.resolve(path.dirname(cli), '../../../packages/aegis-runtime/dist/index.js');
  const { MessageFactory, validateDelivery, EngineCommunication } = await import(pathToFileURL(runtime));
  const sender = 'aegis://lan-' + '1'.repeat(32);
  const receiver = 'aegis://lan-' + '2'.repeat(32);
  const e = new MessageFactory(sender).createMessage({
    sourceEngine: 'reader', targetEngine: 'worker', targetNodeId: receiver,
    messageType: 'word.count', payload: { text: 'example' },
  });
  validateDelivery(e, sender, receiver);
  for (const change of [
    {senderNodeId:receiver}, {targetNodeId:sender}, {targetEngine:'worker\nApprove?'},
    {expiresAt:1}, {expiresAt:Date.now()+500000}, {messageId:'wrong'}
  ]) assert.throws(() => validateDelivery({...e,...change}, sender, receiver));

  const broker = new EngineCommunication('unused', () => true);
  const channel = broker.channel('reader');
  const unregister = channel.handle('sample', () => 1);
  assert.throws(() => channel.handle('sample', () => 2), /duplicate/);
  unregister();
  channel.handle('sample', () => 3);
  broker.remove('reader');
  await assert.rejects(channel.request(receiver,'worker','word.count',{}), /channel closed/);
  broker.stop();
});
