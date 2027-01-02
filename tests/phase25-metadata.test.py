from pathlib import Path
import hashlib
import json
import runpy
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
MODULE = runpy.run_path(str(ROOT / "installer/build_metadata.py"))


class BuildMetadataTests(unittest.TestCase):
    def test_identity_and_sidecars(self):
        info = MODULE["build_info"](ROOT, "desktop")
        self.assertEqual(set(info), {"version", "revision", "channel", "product", "built"})
        self.assertEqual(len(info["revision"]), 40)
        with tempfile.TemporaryDirectory() as temp:
            exe = Path(temp) / "setup.exe"
            exe.write_bytes(b"MZfixture")
            MODULE["publish_info"](exe, info)
            manifest = json.loads(Path(str(exe) + ".json").read_text())
            self.assertEqual(manifest["sha256"], hashlib.sha256(exe.read_bytes()).hexdigest())
            self.assertEqual(manifest["product"], "desktop")
            self.assertTrue(Path(str(exe) + ".sha256").read_text().startswith(manifest["sha256"]))


if __name__ == "__main__":
    unittest.main()
