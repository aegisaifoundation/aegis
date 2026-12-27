import { providerManager } from '@aegis/providers';
import { messageFormatter } from './MessageFormatter.js';
import { localIntent } from './LocalIntent.js';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
function sessionNotes(messages) {
    const notes = new Map();
    for (const message of messages) {
        if (message.role !== 'user')
            continue;
        const command = /^\/remember ([\w.-]{1,64})=(.{1,256})$/.exec(message.content.trim());
        const forget = /^\/forget ([\w .-]{1,64})$/.exec(message.content.trim());
        if (forget)
            notes.delete(forget[1]);
        else if (command)
            notes.set(command[1], command[2]);
        else {
            const note = localIntent(message.content);
            if (note?.kind === 'save')
                notes.set(note.key, note.value);
        }
    }
    return notes;
}
function systemResponse(output, intent) {
    if (output.startsWith('Error'))
        return output;
    try {
        const stats = JSON.parse(output);
        const fields = {
            platform: 'Platform: ' + stats.platform,
            cpu: 'Processor: ' + stats.cpu,
            cores: 'Logical processors: ' + stats.cores,
            uptime: 'System uptime: ' + stats.uptime,
            memory: 'RAM: ' + stats.memory.total + ' total, ' + stats.memory.free + ' free'
        };
        return (intent.fields.length ? intent.fields.map(key => fields[key]) : Object.values(fields)).join('\n\n');
    }
    catch {
        return 'SystemTool returned incomplete system statistics.';
    }
}
// Run a local model for this turn only. Never pass history via process arguments
// or retry this private request with the configured network provider.
async function localReply(messages, model, signal) {
    const service = fileURLToPath(new URL('../../aegis-training-engine/python/training_service.py', import.meta.resolve('@aegis/runtime')));
    const python = process.env.AEGIS_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const last = messages.at(-1);
    const user = [...messages].reverse().find(m => m.role === 'user')?.content.trim() || '';
    const intent = localIntent(user);
    if (intent?.kind === 'workspace') {
        if (last?.role !== 'tool')
            throw new Error('Workspace listing unavailable');
        if (last.content.startsWith('Error'))
            return last.content;
        const entries = JSON.parse(last.content);
        return entries.map(entry => '- ' + entry.name.replace(/([\\*_\[\]\x60<>])/g, '\\$1')
            + (entry.type === 'folder' ? '/' : '')).join('\n') || 'No visible workspace entries.';
    }
    if (intent?.kind === 'stats') {
        if (last?.role !== 'tool')
            throw new Error('System statistics unavailable');
        return systemResponse(last.content, intent);
    }
    if (intent?.kind === 'save')
        return 'Saved in this session: ' + intent.key + ' = ' + intent.value;
    if (intent?.kind === 'notes') {
        const entries = [...sessionNotes(messages)];
        return entries.length ? entries.map(([key, value]) => key + ': ' + value).join('\n\n') : 'No notes in this session.';
    }
    const forget = /^\/forget ([\w .-]{1,64})$/.exec(user);
    if (forget)
        return 'Note removed from recall. Earlier chat messages remain.';
    const save = /^\/remember ([\w.-]{1,64})=(.{1,256})$/.exec(user);
    if (save)
        return 'Saved in this session: ' + save[1];
    const recall = /^\/recall ([\w.-]{1,64})$/.exec(user);
    if (recall || intent?.kind === 'recall') {
        const key = intent?.kind === 'recall' ? intent.key : recall[1];
        return sessionNotes(messages).get(key) ?? 'No matching note in this session.';
    }
    if (model === 'local-actions')
        throw new Error('Unrecognized local request');
    const history = [];
    // Keep complete exchanges. Raw tool transcripts cause small models to imitate calls.
    for (let i = 0; i < messages.length - 1; i++) {
        const m = messages[i], reply = messages[i + 1];
        if (m.role === 'user' && reply.role === 'assistant' && !m.content.startsWith('/')
            && !reply.content.includes('<tool>')) {
            history.push({ role: 'user', content: m.content }, { role: 'assistant', content: reply.content });
            if (history.length > 10)
                history.splice(0, 2);
        }
    }
    if (last?.role === 'tool' && /^\/stats(?:\s|$)/.test(user)) {
        const question = user.slice(6).trim();
        if (!question || last.content.startsWith('Error'))
            return last.content;
        if (['platform', 'cores', 'cpu', 'uptime'].includes(question)) {
            const stats = JSON.parse(last.content);
            return String(stats[question]);
        }
        history.push({ role: 'user', content: 'SystemTool returned ' + last.content + '\n' + question });
    }
    else {
        history.push({ role: 'user', content: user });
    }
    return new Promise((resolve, reject) => {
        const child = execFile(python, ['-X', 'utf8', '-B', '-u', service, 'chat', '--history', '--model', model], { signal, timeout: 180000, windowsHide: true }, (err, output) => {
            try {
                const result = JSON.parse(output);
                if (err || !result.answer)
                    throw new Error(result.error || 'Empty local response');
                resolve(result.answer);
            }
            catch {
                reject(new Error('Local generation failed. Check the model, Python environment and prompt length.'));
            }
        });
        child.stdin?.on('error', reject);
        child.stdin?.end(JSON.stringify(history));
    });
}
export class Agent {
    supportsSessionModels = true;
    localIntent = localIntent;
    async *streamChat(messages, sessionId, options) {
        if (options?.sessionModel) {
            yield await localReply(messages, options.sessionModel, options.signal);
            return;
        }
        const chatMessages = await messageFormatter.formatMessages(messages, sessionId);
        yield* providerManager.streamChat(chatMessages, options);
    }
    async generate(prompt) {
        return await providerManager.generate(prompt);
    }
}
export const agent = new Agent();
