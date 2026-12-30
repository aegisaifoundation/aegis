import os
from pathlib import Path
import sys
import io
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"apps/aegis-cli/management"))
import library


class LibraryTests(unittest.TestCase):
    def test_download_guards(self):
        for url in ["http://huggingface.co/models","https://hf.co.example.com/path","https://127.0.0.1/file"]:
            with self.assertRaises(ValueError):
                library.trusted(url)
        with self.assertRaises(ValueError):
            library.fetch("owner/repo","../danger.gguf","a"*64)
        with self.assertRaises(ValueError):
            library.pull("http://example.com")
        with patch("urllib.request.build_opener") as build:
            build.return_value.open.return_value = io.BytesIO(b'{"status":"success"}')
            self.assertEqual(library.pull("qwen2.5:0.5b")["status"],"Installed")
            self.assertEqual(build.return_value.open.call_args.args[0].full_url,"http://127.0.0.1:11434/api/pull")

    def test_bad_input(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(library,"MODELS",Path(folder)):
            with self.assertRaises(ValueError):
                library.store(io.BytesIO(b"GGUFtest"),"file","0"*64)
            with self.assertRaises(ValueError):
                library.store(io.BytesIO(b"html"),"file")
            self.assertFalse(list(Path(folder).iterdir()))

    @unittest.skipUnless(os.getenv("TEST_MODEL"),"optional local model")
    def test_import_and_deduplication(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(library,"MODELS",Path(folder)):
            model=os.environ["TEST_MODEL"]
            info=library.import_file(model)
            self.assertEqual(info["file"],library.import_file(model)["file"])
            self.assertEqual(len(library.listing()),1)
            print(info["architecture"],info["quantization"],info["bytes"])
            self.assertEqual(info["bytes"],Path(model).stat().st_size)
            self.assertGreater(info["tensors"],0)


if __name__=="__main__":
    unittest.main()
