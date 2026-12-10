import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { setImmediate } from 'node:timers/promises';
import { parseArgs } from 'node:util';

// Imported package diagnostics go to stderr so the workload can emit one JSON document.
const log = console.log;
console.log = console.error;
const [{ AegisMessageBus }, { MessageFactory }] = await Promise.all([
  import('../../packages/aegis-runtime/dist/communication/AegisMessageBus.js'),
  import('../../packages/aegis-runtime/dist/communication/MessageFactory.js')
]).finally(() => { console.log = log; });

const { values } = parseArgs({ options: {
  nodes: { type: 'string', default: '1' },
  messages: { type: 'string', default: '10000' },
  bytes: { type: 'string', default: '128' },
  seconds: { type: 'string', default: '0' }
} });
const nodes = Number(values.nodes);
const messages = Number(values.messages);
const bytes = Number(values.bytes);
const seconds = Number(values.seconds);
for (const [value, min, max] of [[nodes, 1, 1000], [messages, 1, 1_000_000], [bytes, 1, 1_048_576], [seconds, 0, 259200]]) {
  assert.ok(Number.isSafeInteger(value) && value >= min && value <= max, 'Invalid workload limit');
}

const payload = 'x'.repeat(bytes);
let delivered = 0;
const peers = Array.from({ length: nodes }, () => {
  const bus = new AegisMessageBus();
  bus.onMessage('ENGINE.audit.load', (body) => {
    assert.equal(body.length, bytes);
    delivered++;
  });
  return { bus, factory: new MessageFactory(`aegis://${randomUUID()}`) };
});
const started = performance.now();
const cpuStart = process.cpuUsage();
const initialRss = process.memoryUsage.rss();
const samples = new Float64Array(8192);
let peakRss = initialRss;
let count = 0;
let min = Infinity;
let max = 0;
let sum = 0;
let sumSquares = 0;
while (seconds ? performance.now() - started < seconds * 1000 : count < messages) {
  const peer = peers[count % nodes];
  const operationStart = performance.now();
  await peer.bus.dispatch(peer.factory.createMessage({ messageType: 'ENGINE.audit.load', payload }));
  const elapsed = performance.now() - operationStart;
  samples[count % samples.length] = elapsed;
  min = Math.min(min, elapsed);
  max = Math.max(max, elapsed);
  sum += elapsed;
  sumSquares += elapsed ** 2;
  count++;
  if (count % 1024 === 0) {
    peakRss = Math.max(peakRss, process.memoryUsage.rss());
    assert.ok(peakRss < 512 * 2 ** 20, 'Aborting workload at RSS limit');
    await setImmediate();
  }
}
assert.equal(delivered, count);
peakRss = Math.max(peakRss, process.memoryUsage.rss());
const elapsedMs = performance.now() - started;
const sorted = samples.subarray(0, Math.min(samples.length, count)).sort();
const percentile = (fraction) => sorted[Math.ceil(sorted.length * fraction) - 1];
const mean = sum / count;
console.log(JSON.stringify({
  testId: 'LOCAL-MESSAGE-LOAD', status: 'pass', mode: 'in-process bus dispatch', nodes, bytes,
  messages: count, delivered, errors: 0, elapsedMs, opsPerSecond: count * 1000 / elapsedMs,
  latencyMs: { min, max, mean, standardDeviation: Math.sqrt(Math.max(0, sumSquares / count - mean ** 2)),
    percentileSampleSize: sorted.length, median: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99) },
  initialRss, peakRss, finalRss: process.memoryUsage.rss(), cpuMicroseconds: process.cpuUsage(cpuStart),
  environment: { node: process.version, os: os.version(), arch: os.arch(), cpu: os.cpus()[0]?.model,
    logicalProcessors: os.availableParallelism(), memoryBytes: os.totalmem() }
}, null, 2));
