"""Keep the native source tree out of both Windows payloads."""
from pathlib import Path
import runpy
import unittest


APP = Path(__file__).resolve().parents[1]
ROOT = APP.parents[1]


class InstallerTests(unittest.TestCase):
    def test_payload_boundaries(self):
        for builder in (ROOT / "installer/build_setup.py", APP / "installer/build.py"):
            with self.subTest(builder=builder):
                included = runpy.run_path(str(builder))["included"]
                for name in ("apps/desktop/index.html", "apps/aegis-cli/dist/index.js",
                             "apps/aegis-cli/dist/split.js", "apps/aegis-cli/management/split_inference.py",
                             "packages/aegis-runtime/dist/daemon.js"):
                    self.assertTrue(included(name), name)
                for name in ("apps/aegis-desktop/src/main.rs", "apps/aegis-desktop/ui/index.html",
                             "apps/aegis-desktop/target/release/aegis-desktop.exe",
                             "release/Aegis-Desktop-Setup-x64.exe", "memory/sessions/private.json"):
                    self.assertFalse(included(name), name)


if __name__ == "__main__":
    unittest.main()
