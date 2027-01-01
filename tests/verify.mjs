import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import ts from 'typescript';

const start = performance.now();
const root = resolve(import.meta.dirname, '..');
process.chdir(root);
let failures = 0;

function check(file) {
  const temp = mkdtempSync(join(tmpdir(), 'aegis-check-'));
  try {
    const python = file.endsWith('.py');
    const result = spawnSync(python ? 'python' : process.execPath,
      python ? ['-B', file] : ['--import', 'tsx', file], {
        env: { ...process.env, AEGIS_API_TOKEN: '', AEGIS_WORKSPACE_ROOT: join(temp, 'workspace') },
        timeout: 60000, encoding: 'utf8', windowsHide: true
      });
    if (result.status !== 0) {
      failures++;
      console.error(file, result.error ?? '', result.stdout, result.stderr);
    } else {
      console.log('PASS', file);
      if (file === 'tests/phase1-runtime.test.mjs') console.log(result.stdout.split('\n').find(line => line.includes('Mock chat')));
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (!process.argv.includes('--types')) {
  check('tests/test_conversational_ui.js');
  for (const file of readdirSync('tests/unit').filter(f => f.endsWith('.test.ts'))) check('tests/unit/' + file);
  for (const file of ['integration/ApiLifecycle', 'integration/DaemonLifecycle', 'integration/SessionSwitching', 'recovery/RecoveryTests']) {
    check('tests/' + file + '.test.ts');
  }
  for (const file of readdirSync('tests').filter(f => /^phase[12].*\.test\.(mjs|py)$/.test(f))) check('tests/' + file);
  console.log('Regression checks in', Math.round(performance.now() - start), 'ms');
}

const adapters = ts.createProgram(['local/ollama', 'local/gguf', 'api/openai-compatible'].map(
  name => 'providers/' + name + '/index.ts'
), { module: ts.ModuleKind.NodeNext, target: ts.ScriptTarget.ES2022, noEmit: true, strict: true, skipLibCheck: true });
const adapterErrors = ts.getPreEmitDiagnostics(adapters);
if (adapterErrors.length) {
  failures++;
  console.error(ts.formatDiagnostics(adapterErrors, { ...ts.sys, getCanonicalFileName: x => x }));
} else console.log('PASS standalone provider types');
let projects = 0;
for (const base of ['apps', 'packages']) {
  for (const folder of readdirSync(base)) {
    const config = resolve(base, folder, 'tsconfig.json');
    if (!existsSync(config)) continue;
    const parsed = ts.getParsedCommandLineOfConfigFile(config, { noEmit: true }, {
      ...ts.sys, onUnRecoverableConfigFileDiagnostic(e) { throw Error(String(e.messageText)); }
    });
    const program = ts.createProgram(parsed.fileNames, parsed.options);
    const errors = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)].filter(d => d.category === ts.DiagnosticCategory.Error);
    if (errors.length) {
      failures++;
      console.error(ts.formatDiagnostics(errors, { ...ts.sys, getCanonicalFileName: x => x }));
    }
    projects++;
  }
}
console.log(projects, 'projects checked,', failures, 'failed checks in', Math.round(performance.now() - start), 'ms');
process.exitCode = failures ? 1 : 0;
