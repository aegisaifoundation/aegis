import path from 'node:path';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';

const root = path.resolve(path.dirname(process.env.TEST_CLI || 'apps/aegis-cli/dist/index.js'), '../../..');
const load = (rel) => import(pathToFileURL(path.join(root, rel)));
const { Bootloader } = await load('packages/aegis-runtime/dist/index.js');
const dir = path.join(process.env.AEGIS_WORKSPACE_ROOT, 'registry');
fs.mkdirSync(dir, { recursive: true });
const adapter = pathToFileURL(path.join(root, 'workspace/engines/distributed-intelligence/dist/index.js'));
// Avoid competing for the native service port on a single host. Exercise the
// installed adapter, broker, task scheduler and real kernel lifecycle.
fs.writeFileSync(
  path.join(dir, 'adapter.mjs'),
  `
  import {DistributedIntelligenceEngine} from '${adapter}';
  export class Adapter extends DistributedIntelligenceEngine {
    async start() {
      await this.capabilityService.advertiseCapabilities(['sum']);
      this.messagingService.onMessage('sample', (payload, peer)=>{this.last={payload,peer};});
      this.taskManager.getWorkerRuntime().registerTaskHandler('sum',async t=>t.payload.a+t.payload.b);
      this.taskManager.exposeTask('sum');
    }
    async shutdown(){await this.stopNetwork();}
  }
`,
);
fs.writeFileSync(
  path.join(dir, 'sample.mjs'),
  `
  export class Sample {
    metadata={id:'sample',autoStart:true};
    async initialize(ctx) {
      this.channel=ctx.communication;
      this.di=ctx.getService('engineManager').get('distributed-intelligence');
      this.calls=0;
      this.channel.handle('echo',(value,peer,source)=>({value,peer,source,calls:++this.calls}));
    }
    async start(){await this.di.capabilityService.advertiseCapabilities(['echo']);}
    async shutdown(){}
  }
`,
);
const engines = [
  ['distributed-intelligence', 'adapter'],
  ['sample', 'sample'],
].map(([id, name]) => ({
  id,
  entry: path.join(dir, name + '.mjs'),
  manifest: path.join(dir, 'engines.json'),
  enabled: true,
}));
fs.writeFileSync(path.join(dir, 'engines.json'), JSON.stringify({ version: '1.0.0', engines }));
const kernel = await Bootloader.boot();
if (kernel.status !== 'ACTIVE') throw Error('Boot failed');
const manager = kernel.resolve('engineManager');
process.on('message', async ({ op, peer }) => {
  const sample = manager.get('sample');
  const di = manager.get('distributed-intelligence');
  async function execute() {
    switch (op) {
      case 'trusted':
        return di.trustService.verifyPeerTrust(peer);
      case 'peers':
        return di.discoveryService.discoverNodes();
      case 'echo':
        return sample.channel.request(peer, 'sample', 'echo', 'hello');
      case 'legacy':
        return di.messagingService.sendMessage(peer, 'sample', { text: 'test' });
      case 'last':
        return di.last;
      case 'reload':
        return manager.reloadEngine('sample');
      case 'start': return manager.startEngine('sample');
      case 'stop':
        return manager.stopEngine('sample');
      case 'task':
        return (
          await di.taskManager.submitTask(
            di.taskManager.createTask({
              type: 'sum',
              targetNodeId: peer,
              payload: { a: 2, b: 3 },
            }),
          )
        ).result;
      case 'shutdown':
        await kernel.shutdown();
        break;
    }
  }
  try {
    process.send({ value: await execute() });
  } catch (e) {
    process.send({ error: e.message });
  }
});
process.send({ ready: true });
