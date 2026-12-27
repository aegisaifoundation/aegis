import fs from 'node:fs';
import path from 'node:path';
export function toolAllowed(workspace, name) {
    const file = path.join(workspace, '.aegis', 'management', 'permissions.json');
    try {
        const policy = JSON.parse(fs.readFileSync(file, 'utf8'));
        return policy.lockdown === false && Array.isArray(policy.denied) &&
            policy.denied.every((id) => typeof id === 'string' && id.toLowerCase() !== name.toLowerCase());
    }
    catch (e) {
        // Missing policy preserves existing installations. Invalid policy fails closed.
        return e.code === 'ENOENT';
    }
}
export function recordTool(workspace, tool, decision) {
    try {
        const dir = path.join(workspace, '.aegis', 'management');
        if (!fs.existsSync(path.join(dir, 'permissions.json')))
            return;
        const log = path.join(dir, 'tools.jsonl');
        const row = { time: new Date().toISOString(), tool: tool.slice(0, 120), decision };
        fs.appendFileSync(log, JSON.stringify(row) + '\n', { mode: 0o600 });
    }
    catch {
        // A diagnostic write must not disrupt a turn.
    }
}
