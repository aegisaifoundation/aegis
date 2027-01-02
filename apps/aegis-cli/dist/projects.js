import { setTimeout as sleep } from 'node:timers/promises';
import { ProjectStore, addEntry, importFiles, label, permission } from './projectStore.js';
import { answer, links, report, indexProject, searchProject } from './projectSearch.js';
import { define, runFlow, tick, planProject, analyze, templates } from './projectTasks.js';
import { serviceStatus, serviceProject, configureStartup, launchService, stopService, runService } from './workflowService.js';
import { backup, restore, retention, exportText } from './projectArchive.js';
import { requireAccess } from './access.js';
export async function projectAction(root, call, x) {
    if (['create', 'run', 'tick', 'missed', 'pause', 'resume', 'delete'].includes(x.action))
        requireAccess(root, 'workflows');
    const store = new ProjectStore(root, x.project);
    switch (x.action) {
        case 'retention': return retention(store, x.days, x.apply === true);
        case 'list': {
            const { entries, revision, flows, history } = store.read();
            return { revision, entries: entries.map(({ text, ...e }) => ({ ...e, characters: text.length })), flows, history: history.map(({ output, ...r }) => r) };
        }
        case 'add': return store.update(p => addEntry(p, x.title || 'Note', x.text, x.session || 'manual', x.importance, x.id));
        case 'read': {
            const entry = store.read().entries.find(e => e.id === x.id);
            if (!entry)
                throw Error('Unknown entry.');
            return entry.text;
        }
        case 'forget': return store.update(p => {
            const i = p.entries.findIndex(e => e.id === x.id);
            if (i < 0)
                throw Error('Unknown entry.');
            p.entries.splice(i, 1);
            p.revision++;
            p.history = [];
            return 'Removed entry and cleared derived reports.';
        });
        case 'search': return searchProject(store, x.query);
        case 'index': return indexProject(store);
        case 'ask': return answer(store, x.query);
        case 'graph': return links(store.read().entries);
        case 'plan': return planProject(store);
        case 'analyze':
            if (x.peers?.length && (x.approve !== true || x.revision !== store.read().revision))
                throw Error('Review project list and confirm the current --revision and --approve before sharing.');
            return analyze(store, call, x.peers, x.revision, x.drafts === true);
        case 'create': {
            permission(root, 'Automation');
            const steps = x.steps || templates[x.template || 'brief'];
            return define(store, { name: x.name, steps, minutes: x.minutes, trigger: x.trigger, query: x.query, minDocs: x.minDocs, approval: x.auto !== true });
        }
        case 'run': return runFlow(store, x.name, x.approve === true);
        case 'tick': return tick(store);
        case 'missed': return store.update(p => {
            if (!['once', 'skip'].includes(x.policy))
                throw Error('Choose once or skip.');
            const f = p.flows.find(f => f.name === label(x.name));
            if (!f)
                throw Error('Unknown workflow.');
            f.missed = x.policy;
            return f;
        });
        case 'show': {
            const item = store.read().history.find(r => r.id === x.id);
            if (!item)
                throw Error('Unknown report.');
            return item;
        }
        case 'pause':
        case 'resume':
        case 'delete': return store.update(p => {
            const f = p.flows.find(f => f.name === label(x.name));
            if (!f)
                throw Error('Unknown workflow.');
            if (x.action === 'delete') {
                p.flows.splice(p.flows.indexOf(f), 1);
                return 'Deleted workflow.';
            }
            f.paused = x.action === 'pause';
            if (!f.paused)
                f.failures = 0;
            return f;
        });
        default: throw Error('Unknown project action.');
    }
}
function format(value) {
    return typeof value === 'string' ? value : value?.output ?? JSON.stringify(value, null, 2);
}
export async function projectAsk(root, text, session, call) {
    const q = text.trim().replace(/^please\s+/i, '');
    let m = q.match(/^remember in project ([\w-]+):\s*([\s\S]+)$/i);
    if (m) {
        const result = await projectAction(root, call, { action: 'add', project: m[1], text: m[2], session });
        return (result.duplicate ? 'Already saved in ' : 'Saved in ') + m[1] + '.';
    }
    m = q.match(/^(ask|search) project ([\w-]+)(?:\s+for\s+|:\s*)(.+)$/i);
    if (m)
        return format(await projectAction(root, call, { action: m[1].toLowerCase(), project: m[2], query: m[3] }));
    m = q.match(/^(summarize|compare documents in|analyze|show plan for|show workflows in) project ([\w-]+)[.!?]?$/i);
    if (m) {
        const store = new ProjectStore(root, m[2]);
        switch (m[1].toLowerCase()) {
            case 'analyze': return (await analyze(store, call)).output;
            case 'show plan for': return format(planProject(store));
            case 'show workflows in': return format(store.read().flows);
            default: return report(store.read().entries, /^compare/i.test(q) ? 'compare' : 'summarize');
        }
    }
    m = q.match(/^run workflow ([\w-]+) in project ([\w-]+)[.!?]?$/i);
    if (m)
        return runFlow(new ProjectStore(root, m[2]), m[1])?.output;
}
export function registerProjects(program, root, call) {
    const project = program.command('project').description('Local project memory and approved peer analysis');
    project.command('backup <project> <file>').description('Encrypted portable backup using AEGIS_BACKUP_PASSWORD')
        .action(async (p, file) => console.log(JSON.stringify(await backup(new ProjectStore(root, p), file, process.env.AEGIS_BACKUP_PASSWORD || ''))));
    project.command('restore <project> <file>').description('Restore into an empty project using AEGIS_BACKUP_PASSWORD')
        .action(async (p, file) => console.log(JSON.stringify(await restore(new ProjectStore(root, p), file, process.env.AEGIS_BACKUP_PASSWORD || ''))));
    project.command('export <project> <file>').description('Export plain JSON notes to a new file')
        .action((p, file) => console.log(JSON.stringify(exportText(new ProjectStore(root, p), file))));
    project.command('retention <project>').option('--days <days>', 'Preview entries older than this', Number, 90).option('--apply')
        .action((p, o) => console.log(JSON.stringify(retention(new ProjectStore(root, p), o.days, o.apply))));
    const flow = program.command('workflow').description('Local project automations');
    const service = flow.command('service').description('Background local workflows');
    service.command('status').action(() => console.log(JSON.stringify(serviceStatus(root))));
    service.command('enable <project>').action(p => console.log(JSON.stringify(serviceProject(root, p, true))));
    service.command('disable <project>').action(p => console.log(JSON.stringify(serviceProject(root, p, false))));
    service.command('startup <mode>').action(mode => {
        if (!['on', 'off'].includes(mode))
            throw Error('Choose on or off.');
        console.log(JSON.stringify(configureStartup(root, mode === 'on')));
    });
    service.command('start').action(() => console.log(JSON.stringify(launchService(root))));
    service.command('stop').action(() => console.log(JSON.stringify(stopService(root))));
    service.command('run').action(() => runService(root));
    async function execute(action, project, options = {}) {
        console.log(format(await projectAction(root, call, { ...options, project, action })));
    }
    project.command('add <project> <text>').option('--title <name>').option('--importance <number>', '1 to 5', Number)
        .option('--id <id>', 'Replace an existing entry').action((p, text, o) => execute('add', p, { ...o, text }));
    project.command('import <project> <files...>').action((p, files) => { console.log(format(importFiles(new ProjectStore(root, p), files))); });
    for (const cmd of ['list', 'graph', 'plan', 'index'])
        project.command(cmd + ' <project>').action(p => execute(cmd, p));
    for (const cmd of ['search', 'ask'])
        project.command(cmd + ' <project> <query>').action((p, query) => execute(cmd, p, { query }));
    for (const cmd of ['read', 'forget'])
        project.command(cmd + ' <project> <id>').action((p, id) => execute(cmd, p, { id }));
    project.command('analyze <project>').option('--peers <ids...>', 'Share eligible text with these trusted LAN IDs')
        .option('--drafts', 'Request peer model summaries instead of counts')
        .option('--approve').option('--revision <number>', 'Reviewed project revision', Number).action((p, o) => execute('analyze', p, o));
    flow.command('create <project> <name>').option('--template <name>', 'brief, review or lookup')
        .option('--steps <steps>', 'Comma-separated local steps', s => s.split(',')).option('--query <text>')
        .option('--trigger <trigger>', 'manual, interval or change').option('--minutes <n>', 'Interval', Number)
        .option('--min-docs <n>', 'Minimum entries', Number).option('--auto', 'Allow local execution without approval')
        .action((p, name, o) => execute('create', p, { ...o, name }));
    flow.command('run <project> <name>').option('--approve').action((p, name, o) => execute('run', p, { name, ...o }));
    flow.command('missed <project> <name> <policy>').action((p, name, policy) => execute('missed', p, { name, policy }));
    for (const cmd of ['pause', 'resume', 'delete'])
        flow.command(cmd + ' <project> <name>').action((p, name) => execute(cmd, p, { name }));
    for (const cmd of ['list', 'history'])
        flow.command(cmd + ' <project>').action(p => {
            const data = new ProjectStore(root, p).read();
            console.log(format(cmd === 'list' ? data.flows : data.history.map(({ output, ...r }) => r)));
        });
    flow.command('show <project> <id>').action((p, id) => execute('show', p, { id }));
    flow.command('tick <project>').action(p => execute('tick', p));
    flow.command('watch <project>').description('Check every 15 seconds until Ctrl+C').action(async (p) => {
        const store = new ProjectStore(root, p);
        let last = '';
        while (true) {
            const results = tick(store), message = format(results);
            if (results.length && (message !== last || results.some(r => r.status !== 'awaiting approval')))
                console.log(message);
            last = message;
            await sleep(15000);
        }
    });
}
