"""Offline checks for the one-session training boundary. No model dependencies."""
from pathlib import Path
import sys
import subprocess
import json
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "packages/aegis-training-engine/python"))
import session_training as trainer


class SessionTests(unittest.TestCase):
    def test_isolated_training_launcher(self):
        service = ROOT / "packages/aegis-training-engine/python/training_service.py"
        response = subprocess.check_output([sys.executable, "-I", "-B", str(service), "list"])
        self.assertIn("bases", json.loads(response))

    def test_single_export(self):
        name, pairs = trainer.load_session(ROOT / "tests/badge-session.json", None)
        self.assertEqual(name, "badge-test-01")
        self.assertEqual(len(pairs), 6)
        messages = [{"role": "user", "content": "q"}, {"role": "assistant", "content": "a"}]
        self.assertEqual(trainer.pairs_from_session({"activeSessionId": "one", "history": messages}),
                         ("one", [("q", "a")]))

    def test_reject_collection_and_mixed_ids(self):
        messages = [{"role": "user", "content": "q"}, {"role": "assistant", "content": "a"}]
        for data in ([], {"sessions": [], "messages": messages},
                     {"activeSessionId": "a", "history": {"sessionId": "b", "messages": messages}},
                     {"sessionId": "a", "metadata": {"sessionId": "b"}, "messages": messages},
                     {"sessionId": "a", "messages": [*messages, dict(messages[0], sessionId="b")]}):
            with self.assertRaises(ValueError):
                trainer.pairs_from_session(data)

    def test_invalid_paths_and_tool_only(self):
        with self.assertRaises(ValueError):
            trainer.load_session(None, "../other")
        with self.assertRaises(ValueError):
            trainer.answer("../model.gguf", "test")
        with self.assertRaises(ValueError):
            trainer.pairs_from_session({"messages": [
                {"role": "user", "content": "q"}, {"role": "assistant", "content": "<tool>"}]})


if __name__ == "__main__":
    unittest.main()
