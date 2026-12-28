import fs from 'node:fs';
import { networkAsk } from './lan.js';
import path from 'node:path';
const AGENT_ID = 'aegis-agent';
const API_URL = 'http://127.0.0.1:3005/api';
function sessionPayload(sessionId) {
    if (!/^[\w-]+$/.test(sessionId))
        throw new Error('Use a session ID from aegis agent memory list or memory trash.');
    return { sessionId };
}
async function printChat(response) {
    if (!response.body || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
        throw new Error('The Agent API did not return a chat stream.');
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let wroteOutput = false;
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done)
                throw new Error('The chat stream ended before execution completed.');
            buffer += decoder.decode(value, { stream: true });
            let boundary;
            while ((boundary = buffer.match(/\r?\n\r?\n/)) !== null) {
                const end = boundary.index;
                const lines = buffer.slice(0, end).split(/\r?\n/);
                buffer = buffer.slice(end + boundary[0].length);
                const event = lines.find(line => line.startsWith('event:'))?.slice(6).trim();
                if (event !== 'response_chunk' && event !== 'runtime_error' && event !== 'execution_completed')
                    continue;
                const data = JSON.parse(lines.filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n'));
                if (event === 'response_chunk' && typeof data.chunk === 'string') {
                    process.stdout.write(data.chunk);
                    wroteOutput = true;
                }
                else if (event === 'runtime_error' || data?.status === 'ERROR') {
                    throw new Error(data?.error || 'Agent execution failed.');
                }
                else if (event === 'execution_completed') {
                    if (data?.status === 'INTERRUPTED')
                        throw new Error('Agent execution was interrupted.');
                    return;
                }
            }
        }
    }
    finally {
        if (wroteOutput)
            process.stdout.write('\n');
        await reader.cancel().catch(() => { });
        reader.releaseLock();
    }
}
export function registerAgentCommands(program, control) {
    const agent = program.command('agent').description('Run the Agent and manage its memory, providers, and capabilities');
    async function getRuntime() {
        let status;
        try {
            status = await control.sendIpcCommand('status', {}, 3000);
        }
        catch (error) {
            const code = error.cause;
            if (code?.code === 'ENOENT' || code?.code === 'ECONNREFUSED')
                return undefined;
            throw error;
        }
        if (status.workspacePath !== control.workspacePath())
            throw new Error('Control channel belongs to a different workspace.');
        return status;
    }
    async function requireRuntime() {
        const runtime = await getRuntime();
        if (runtime?.status !== 'ACTIVE')
            throw new Error('Start the AEGIS runtime with aegis runtime start.');
        return runtime;
    }
    async function startAgent(restart = false) {
        if (!await getRuntime())
            await control.launchRuntime();
        const runtime = await requireRuntime();
        const loaded = runtime.engines.find(engine => engine.id === AGENT_ID);
        const payload = { engineId: AGENT_ID };
        if (!loaded || (restart && loaded.started))
            await control.sendIpcCommand('reloadEngine', payload);
        const current = (await requireRuntime()).engines.find(engine => engine.id === AGENT_ID);
        if (!current?.started)
            await control.sendIpcCommand('startEngine', payload);
        if (!(await requireRuntime()).engines.some(engine => engine.id === AGENT_ID && engine.started)) {
            throw new Error('Agent engine did not start. Check aegis engine info aegis-agent and the daemon log.');
        }
    }
    async function startDesktop() {
        const url = await control.desktop.start();
        console.log('AEGIS Agent is running.');
        console.log(`AEGIS Agent dashboard: ${url}`);
    }
    async function request(route, body) {
        const runtime = await requireRuntime();
        const isStarted = (id) => runtime.engines.some(engine => engine.id === id && engine.started);
        if (!isStarted('aegis-api'))
            throw new Error('The aegis-api engine must be running. Check aegis engine status.');
        if ((route === '/chat' || route.startsWith('/providers') || route.startsWith('/capabilities')) && !isStarted(AGENT_ID)) {
            throw new Error('Agent engine is stopped. Run aegis agent start.');
        }
        if ((route === '/chat' || route.startsWith('/sessions') || route.startsWith('/trash')) && !isStarted('aegis-memory')) {
            throw new Error('The aegis-memory engine must be running. Check aegis engine status.');
        }
        const response = await fetch(API_URL + route, {
            method: body ? 'POST' : 'GET',
            headers: {
                ...(body ? { 'Content-Type': 'application/json' } : {}),
                ...(process.env.AEGIS_API_TOKEN ? { Authorization: 'Bearer ' + process.env.AEGIS_API_TOKEN } : {})
            },
            redirect: 'error',
            body: body ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(route === '/chat' ? 600_000 : 30_000)
        }).catch(error => { throw new Error(`Could not reach the Agent API at ${API_URL}.`, { cause: error }); });
        if (!response.ok) {
            const error = await response.json().catch(() => null);
            throw new Error(error?.error || `Agent API returned HTTP ${response.status}.`);
        }
        return response;
    }
    async function printJson(route, body) {
        console.log(JSON.stringify(await (await request(route, body)).json(), null, 2));
    }
    agent.command('start').description('Start the desktop Agent and its runtime engine')
        .option('--engine-only', 'Start the runtime engine without launching the desktop dashboard')
        .action(async ({ engineOnly }) => {
        await startAgent();
        if (engineOnly)
            console.log('AEGIS Agent engine is running.');
        else
            await startDesktop();
    });
    agent.command('restart').description('Restart the desktop Agent and its runtime engine').action(async () => {
        await control.desktop.stop();
        await startAgent(true);
        await startDesktop();
    });
    agent.command('stop').description('Stop the desktop dashboard and the Agent engine').action(async () => {
        await control.desktop.stop();
        const runtime = await getRuntime();
        if (runtime?.engines.some(engine => engine.id === AGENT_ID && engine.started)) {
            await control.sendIpcCommand('stopEngine', { engineId: AGENT_ID });
        }
        console.log('AEGIS Agent is stopped.');
    });
    agent.command('status').description('Show runtime and Agent status').action(async () => {
        const runtime = await getRuntime();
        console.log(`Runtime: ${runtime?.status ?? 'STOPPED'}`);
        console.log(`Agent: ${runtime?.engines.some(engine => engine.id === AGENT_ID && engine.started) ? 'RUNNING' : 'STOPPED'}`);
        const desktop = await control.desktop.status();
        console.log(`Dashboard: ${desktop?.url ?? 'STOPPED'}`);
    });
    agent.command('chat <message...>').alias('ask').description('Send a message and stream the Agent reply').action(async (words) => {
        const message = words.join(' ').trim();
        if (!message)
            throw new Error('Enter a message for the Agent.');
        const network = await networkAsk(control.workspacePath(), message, 'cli');
        if (network !== undefined)
            return console.log(network);
        const state = path.join(control.workspacePath(), '.aegis/management/selection.json');
        const selected = fs.existsSync(state) ? JSON.parse(fs.readFileSync(state, 'utf8')).active : null;
        if (selected && !(await (await request('/providers')).json()).sessionModels) {
            throw new Error('Local models unavailable. Use aegis model use default to clear the override.');
        }
        await printChat(await request('/chat', selected ? { message, sessionModel: selected } : { message }));
    });
    const memory = agent.command('memory').description('Manage Agent sessions and conversation memory');
    memory.command('list').description('List sessions').action(() => printJson('/sessions'));
    memory.command('active').description('Show the active session, state and history').action(() => printJson('/sessions/active'));
    memory.command('new').description('Create and activate a session').action(() => printJson('/sessions', {}));
    memory.command('checkout <sessionId>').description('Switch to a session').action(id => printJson('/sessions/checkout', sessionPayload(id)));
    memory.command('rename <sessionId> <name...>').description('Rename a session').action((id, name) => printJson('/sessions/rename', { ...sessionPayload(id), displayName: name.join(' ') }));
    memory.command('delete <sessionId>').description('Move a session to trash').action(id => printJson('/sessions/delete', sessionPayload(id)));
    memory.command('trash').description('List sessions in trash').action(() => printJson('/trash'));
    memory.command('restore <sessionId>').description('Restore and activate a session from trash').action(id => printJson('/trash/restore', sessionPayload(id)));
    const provider = agent.command('provider').description('Manage the Agent model provider');
    provider.command('list').description('List providers and the active provider').action(() => printJson('/providers'));
    provider.command('use <provider>').description('Switch the active provider').action(name => printJson('/providers/switch', { provider: name }));
    agent.command('models').description('List model directories visible to the API').action(() => printJson('/models'));
    const capability = agent.command('capability').description('Manage shared tools, skills, and plugins');
    capability.command('list').description('List capabilities').action(() => printJson('/capabilities'));
    for (const operation of ['add', 'remove']) {
        capability.command(`${operation} <type> <name>`).description(`${operation === 'add' ? 'Add' : 'Remove'} a shared tool, skill, or plugin`)
            .action((type, name) => {
            if (!['tool', 'skill', 'plugin'].includes(type) || !/^[\w-]+$/.test(name)) {
                throw new Error('Use tool, skill, or plugin and a name from aegis agent capability list.');
            }
            return printJson(`/capabilities/${operation}`, { type, name });
        });
    }
}
