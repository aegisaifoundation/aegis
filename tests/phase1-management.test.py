import sys
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path
import json
import os

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps/aegis-cli/management"))
tmp = tempfile.TemporaryDirectory()
base = Path(tmp.name).resolve()
os.environ.update(AEGIS_WORKSPACE_ROOT=str(base/"workspace"), AEGIS_CONFIG_PATH=str(base/"config.json"))
import main
from core import invoke, read, write, CONFIG, HOME


class Checks(unittest.TestCase):
    @unittest.skipUnless(os.name == 'nt', 'Windows Task Scheduler')
    def test_backup_schedule(self):
        ops = main.system_ops
        with patch.object(ops, 'ROOT', base), patch.object(ops.subprocess, 'run') as run:
            preview = invoke('backup schedule', ['--at', '08:30'])
            self.assertFalse(preview['applied'])
            self.assertIn('08:30', preview['command'])
            with self.assertRaises(ValueError):
                invoke('backup schedule', ['--at', '25:15', '--yes'])
            with self.assertRaises(ValueError):
                invoke('backup schedule', ['--status', '--remove', '--yes'])
            run.assert_not_called()
            run.return_value.returncode = 0
            run.return_value.stdout = '{"registered":false}'
            self.assertTrue(invoke('backup schedule', ['--yes'])['applied'])
            self.assertIn('/Create', run.call_args.args[0])
            run.reset_mock()
            action = {'Execute': ops.shutil.which('node'), 'Arguments': 'unrelated'}
            run.return_value.stdout = json.dumps({'registered':True, 'actions':[action]})
            for args in [['--yes'], ['--remove', '--yes']]:
                with self.assertRaises(ValueError):
                    invoke('backup schedule', args)
            self.assertEqual(run.call_count, 2)
            action['Arguments'] = ops.subprocess.list2cmdline([
                str(base/'apps/aegis-cli/dist/index.js'), 'backup', 'create', '--desktop'])
            run.return_value.stdout = json.dumps({'registered':True, 'actions':[action]})
            self.assertTrue(invoke('backup schedule', ['--status'])['matchesInstallation'])
            invoke('backup schedule', ['--remove', '--yes'])
            self.assertIn('/Delete', run.call_args.args[0])
            run.return_value.returncode = 1
            with self.assertRaises(ValueError):
                invoke('backup schedule', ['--remove', '--yes'])

    def test_desktop_backup(self):
        write(CONFIG, {'defaultProvider':'mock'})
        result = invoke('backup create', ['--desktop'])
        self.assertIn('desktop/index.html', result['files'])
        invoke('backup verify', [result['backup']])

    def test_catalog(self):
        self.assertEqual(main.catalog(), read(main.HERE / 'catalog.json'))
        for route in main.catalog():
            self.assertTrue(route.strip())

    def test_configuration(self):
        seed = {'defaultProvider':'original', 'apiKey':'private', 'allowProviderFallback':False}
        write(CONFIG, seed)
        self.assertNotIn('private', str(invoke('config list', [])))
        invoke('config set',['defaultProvider','mock','--dry-run'])
        self.assertEqual(seed,read(CONFIG))
        with self.assertRaises(ValueError):
            invoke('config set',['requireSignature','42','--yes'])
        result = invoke('config set',['defaultProvider','mock','--yes'])
        self.assertEqual('mock',read(CONFIG)['defaultProvider'])
        invoke('backup restore',[result['backup'],'--yes'])
        self.assertEqual(seed,read(CONFIG))
        (HOME/'backups'/result['backup']/'0').write_bytes(b'invalid')
        with self.assertRaises(ValueError):
            invoke('backup restore',[result['backup'],'--yes'])
        self.assertEqual(seed,read(CONFIG))
        with self.assertRaises(ValueError):
            invoke('backup delete',['../invalid','--yes'])

    def test_selection(self):
        import models
        from unittest.mock import patch
        folder=base/'models'
        folder.mkdir(exist_ok=True)
        model='smol-123456789abc.gguf'
        (folder/model).touch()
        with patch.object(models,'MODELS',folder):
            self.assertEqual(invoke('model use',[model])['active'],model)
            with self.assertRaises(ValueError):
                invoke('model remove',[model,'--yes'])
            self.assertIsNone(invoke('model rollback',[])['active'])
            with self.assertRaises(ValueError):
                invoke('model use',['../'+model])
            self.assertEqual(invoke('gguf list',[]),[model])

    def test_datasets(self):
        file=str(ROOT/'tests/badge-session.json')
        saved=invoke('dataset import',[file,'one'])['saved']
        self.assertEqual(invoke('dataset stats',[saved])['pairs'],6)
        self.assertIn('warning',invoke('dataset stats',[saved]))
        with self.assertRaises(FileExistsError):
            invoke('dataset import',[file,'one'])
        files=[str(base/'train.json'),str(base/'evaluation.json')]
        invoke('dataset split',[file,*files])
        a,b=[read(Path(f))['messages'] for f in files]
        self.assertEqual(len(a)+len(b),12)
        self.assertFalse({m['content'] for m in a[::2]} & {m['content'] for m in b[::2]})
        self.assertIn('one.json',invoke('training datasets',[]))
        for action in ['export','clean','deduplicate','anonymize']:
            output = base / ('dataset-' + action + '.json')
            invoke('dataset '+action,[saved,str(output)])
            self.assertEqual(len(read(output)['messages']),12)
        invoke('dataset delete',['one.json','--yes'])
        self.assertNotIn('one.json', invoke('dataset list',[]))

    def test_config_round_trip(self):
        write(CONFIG, {'defaultProvider':'mock','allowProviderFallback':False})
        out = str(base/'export.json')
        invoke('config export',[out])
        save = invoke('config backup',[])['backup']
        invoke('config set',['allowProviderFallback','true','--yes'])
        invoke('config diff',[out])
        self.assertTrue(invoke('config get',['allowProviderFallback'])['allowProviderFallback'])
        invoke('config import',[out,'--yes'])
        self.assertFalse(read(CONFIG)['allowProviderFallback'])
        for op in ['config restore','recovery restore','recovery repair','runtime restore','runtime recover']:
            self.assertTrue(invoke(op,[save,'--yes'])['restored'])
        self.assertIn(save,invoke('recovery status',[]))
        invoke('backup delete',[save,'--yes'])
        self.assertNotIn(save,invoke('backup list',[]))

    @unittest.skipUnless(os.environ.get('AEGIS_TEST_DPAPI') == '1','Opt-in Windows DPAPI check')
    def test_secret_lifecycle(self):
        import io
        for action in ['set','rotate']:
            with patch.object(sys,'stdin',io.StringIO('synthetic-'+action)):
                invoke('secret '+action,['fixture','--stdin','--yes'])
            self.assertIn('fixture',invoke('secret list',[]))
            self.assertNotIn(b'synthetic-',(HOME/'secrets/fixture.dpapi').read_bytes())
        invoke('secret remove',['fixture','--yes'])
        self.assertNotIn('fixture',invoke('secret list',[]))

    def test_jobs(self):
        import session_training as st
        job='smol-000000000000'
        write(st.RUNS/job/'status.json',{'state':'running'})
        invoke('training pause',[job])
        self.assertEqual((st.RUNS/job/'request').read_text(),'pause')
        with self.assertRaises(ValueError):
            invoke('training delete',[job,'--yes'])

    def test_session_files(self):
        import agents
        payload={'messages':[{'role':'user','content':'hi'},{'role':'tool','content':'result'}]}
        self.assertEqual(len(agents.messages(payload)),1)
        with self.assertRaises(ValueError):
            agents.messages({'sessions':[payload,payload]})
        self.assertFalse(agents.messages({'messages':[None]},True))
        self.assertEqual(agents.add('sample','s1','default')['sessionId'],'s1')
        with self.assertRaises(ValueError):
            agents.add('sample','s2','default')
        self.assertEqual(invoke('agent info',['sample'])['sessionId'],'s1')
        with self.assertRaises(ValueError):
            invoke('agent configure',['sample','tiny-gpt2'])

    def test_capabilities(self):
        import capabilities
        from unittest.mock import patch
        with patch.object(capabilities,'ROOT',base):
            for kind in ['tool','plugin','skill']:
                (base/(kind+'s')/'shared').mkdir(parents=True,exist_ok=True)
                source=str(base/(kind+'-source'))
                invoke(kind+' create',['demo',source])
                invoke(kind+' install',[source,'--yes'])
                self.assertEqual(invoke(kind+' test',['demo'])['syntax'],'valid')
            invoke('permission revoke',['demo','--yes'])
            self.assertTrue(invoke('permission inspect',['demo'])['denied'])
            invoke('permission grant',['demo','--yes'])
            self.assertFalse(invoke('permission inspect',['demo'])['denied'])
            invoke('security lockdown',['--yes'])
            self.assertTrue(invoke('permission inspect',['demo'])['denied'])
            invoke('security unlock',['--yes'])
            self.assertFalse(invoke('security audit',[])['manifestErrors'])


if __name__ == '__main__':
    unittest.main()
