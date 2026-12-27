import { Command } from 'commander';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';

export function registerManagement(program: Command, root: string, workspace: string) {
  const dir = path.join(root, 'apps', 'aegis-cli', 'management');
  const catalog: Record<string, {description: string; usage: string}> =
    JSON.parse(fs.readFileSync(path.join(dir, 'catalog.json'), 'utf8'));

  program.command('version').description('Print the CLI version').action(() => { console.log(program.version()); });
  program.command('commands').description('List this installation’s command paths and usage')
    .option('--json', 'Return the inventory as JSON')
    .action(({ json }) => {
      const rows: {route: string; usage: string; description: string; aliases: string[]}[] = [];
      const trainer: Record<string,string> = {
        train: '(--file FILE | --session SESSION) [--base NAME] [--epochs N] [--lr RATE] [--batch N] [--rank N] [--alpha N] [--threshold LOSS]',
        list: '', chat: '[--model NAME] [--prompt TEXT] [--history]', export: 'JOB [--scale FACTOR]'
      };
      function visit(parent: Command, prefix: string) {
        for (const cmd of parent.commands) {
          const route = prefix + cmd.name();
          if (cmd.commands.length) { visit(cmd, route + ' '); continue; }
          const args = cmd.registeredArguments.map(a => {
            const value = a.name() + (a.variadic ? '...' : '');
            return a.required ? '<' + value + '>' : '[' + value + ']';
          });
          const standard = [...args, ...cmd.options.map(o => '[' + o.flags.split(', ').pop() + ']')].join(' ');
          const usage = catalog[route]?.usage ?? (prefix === 'training ' ? trainer[cmd.name()] : undefined) ?? standard;
          rows.push({route, usage, description:cmd.description(), aliases:cmd.aliases()});
        }
      }
      visit(program, '');
      rows.sort((a,b) => a.route.localeCompare(b.route));
      console.log(json ? JSON.stringify(rows) : rows.map(r => 'aegis ' + r.route + ' ' + r.usage).join('\n'));
    });

  for (const [route, spec] of Object.entries(catalog)) {
    const parts = route.split(' ');
    const name = parts.pop()!;
    let group = program;
    for (const segment of parts) {
      group = group.commands.find(c => c.name() === segment) ?? group.command(segment);
    }
    group.command(name).description(spec.description).usage(spec.usage || '[--help]')
      .helpOption(false).allowUnknownOption().argument('[args...]')
      .action(async (_args: string[], _opts, cmd: Command) => {
        const python = process.env.AEGIS_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
        const child = spawn(python, ['-X', 'utf8', '-B', '-u', path.join(dir, 'main.py'), route, ...cmd.args],
          { stdio: 'inherit', windowsHide: true, env: {...process.env, AEGIS_WORKSPACE_ROOT: workspace} });
        const [code] = await once(child, 'close');
        process.exitCode = code ?? 1;
      });
  }
}
