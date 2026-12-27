"""Exercise each registered CLI path with --help, using only a temporary workspace."""
import json
import os
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

root = Path(__file__).resolve().parents[1]
cli = Path(sys.argv[1]) if len(sys.argv) > 1 else root / 'apps/aegis-cli/dist/index.js'
with tempfile.TemporaryDirectory() as folder:
    env = dict(os.environ, AEGIS_WORKSPACE_ROOT=str(Path(folder)/'workspace'))
    def run(*args):
        return subprocess.run(['node', str(cli), *args], capture_output=True,
                              encoding='utf8', errors='replace', env=env, timeout=90)
    inventory = run('commands','--json')
    inventory.check_returncode()
    routes = [row['route'] for row in json.loads(inventory.stdout)]
    assert len(set(routes)) == len(routes) and len(routes) >= 303
    def check(route):
        result = run(*route.split(), '--help')
        if result.returncode or 'usage:' not in result.stdout.lower():
            return (route, result.returncode, result.stderr[:160])
    with ThreadPoolExecutor(max_workers=3) as pool:
        errors = [item for item in pool.map(check, routes) if item]
    print(len(routes), 'help invocations,', len(errors), 'failed')
    for error in errors:
        print(error)
    sys.exit(bool(errors))
