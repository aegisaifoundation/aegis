"""Rebuild and verify the command tables from source and optional installed CLI inventory."""
from pathlib import Path
import json
import subprocess
import sys
import re

root = Path(__file__).resolve().parents[1]
guide = root / 'docs/AEGIS-COMMANDS.md'
inventory = json.loads(subprocess.check_output(['node','apps/aegis-cli/dist/index.js','commands','--json'],cwd=root))
management = set(json.loads((root/'apps/aegis-cli/management/catalog.json').read_text()))
new = management | {'commands','version','runtime restart','runtime reload'}
source_only = set()
new.update({'node name','task events','lan ask','lan inspect','lan answer','lan remember','lan forget','task run','task list','task cancel'})
names = {r['route'] for r in inventory}
assert len(names) == len(inventory) and new <= names and source_only <= names
if '--installed' in sys.argv:
    live = json.loads(Path(sys.argv[sys.argv.index('--installed')+1]).read_text(encoding='utf-8-sig'))
    assert len(live) == len(inventory)
    assert sorted(live, key=lambda r:r['route']) == sorted(inventory, key=lambda r:r['route'])
labels = {'disconnect':'Disconnect a LAN peer', 'train start':'Fit the CPU byte-pair model from a file or agent history',
          'train status':'Show byte-pair model status', 'train predict':'Predict the next byte from a prefix'}
tables = {}
for row in inventory:
    route=row['route']
    group=route.split()[0] if ' ' in route else 'core'
    kind='Source' if route in source_only else 'New' if route in new else 'Existing'
    usage=row['usage'].replace('|',r'\|')
    if route in management:
        usage=' '.join(re.sub(r'(?<!\S)([a-z_]+)(?!\S)',r'<\1>',usage).split())
    invocation=('aegis '+route+' '+usage).strip()
    detail=row['description'] or labels[route]
    if row['aliases']:
        detail+=' · alias '+', '.join(row['aliases'])
    if route == 'fl initiate':
        detail+=' · also accepts FL initiate'
    tables.setdefault(group,[]).append(f'| `{invocation}` | {kind} | {detail} |')
intro=guide.read_text(encoding='utf8').split('## Command index')[0]
groups=['core']+sorted(set(tables)-{'core'})
intro=re.sub(r'\*\*\d+ command paths\*\*',f'**{len(names)-len(source_only)} command paths**',intro)
intro=re.sub(r'\*\*\d+ paths\*\*',f'**{len(names)} paths**',intro)
lines=[intro+'## Command index','', ' · '.join(f'[{g}](#{g})' for g in groups)]
for group in groups:
    lines.extend(['','### '+group,'','| Command | Availability | Purpose |','|---|---|---|',*tables[group]])
lines.extend(['','## Local agent chat shortcuts','',
    'Use these inside Local agent chat. Natural language is also supported. These are separate from terminal commands.','',
    '- \x60/remember gem=Jade\x60 saves a note in this session.',
    '- \x60/recall gem\x60 retrieves it. \x60/forget gem\x60 suppresses it in note recall and keeps older transcript messages.',
    '- \x60/stats\x60 displays system statistics. Append \x60platform\x60, \x60cpu\x60, \x60cores\x60 or \x60uptime\x60 for exact fields.',
    '- \x60/stats Which platform am I using?\x60 asks the selected model to interpret the result.',
    '', '## Legacy runtime slash-command manifests','',
    'The repository also ships the following command manifests. These require a compatible runtime command shell. They are not registered as terminal subcommands or verified in desktop chat. Check the shell’s /help first. Some historical modules reference the previous core layout.','',
    '| Manifest or declared usage | Purpose |','|---|---|'])
for path in sorted((root/'commands').rglob('command.json')):
    command=json.loads(path.read_text(encoding='utf-8-sig'))
    source='\n'.join(p.read_text(encoding='utf8') for p in path.parent.glob('*.ts'))
    usage=re.search(r"Usage: (/[^\x27\x60\n]+)",source)
    label=usage.group(1) if usage else '/'+command['name']
    label=label.split('. Example')[0].strip().rstrip('"') if '. Example' in label else label.strip()
    lines.append('| \x60'+label.replace('|',r'\|')+'\x60 | '+command['description'].replace('|',r'\|')+' |')
content='\n'.join(lines)+'\n'
if '--write' in sys.argv:
    guide.write_text(content,encoding='utf8',newline='\n')
assert content==guide.read_text(encoding='utf8'), 'Regenerate with python tests/command-reference.py --write'
print(len(names),'commands,',len(new),'new,',len(source_only),'source only')
