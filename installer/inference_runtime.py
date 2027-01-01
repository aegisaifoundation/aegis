"""Pinned Windows x64 inference dependencies shared by both setup builders."""
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
from urllib.request import urlopen
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent


def url(name):
    if name == "llama.zip":
        return "https://github.com/ggml-org/llama.cpp/releases/download/b13815/llama-b13815-bin-win-vulkan-x64.zip"
    if name == "llama-LICENSE":
        return "https://raw.githubusercontent.com/ggml-org/llama.cpp/b13815/LICENSE"
    if name.startswith("llama_cpp_python-"):
        return "https://github.com/abetlen/llama-cpp-python/releases/download/v0.3.19/" + name
    package, version = name.split("-")[:2]
    with urlopen(f"https://pypi.org/pypi/{package}/{version}/json", timeout=60) as f:
        return next(item["url"] for item in json.load(f)["urls"] if item["filename"] == name)


def add_runtime(archive):
    cache = Path(os.getenv("AEGIS_RUNTIME_CACHE") or HERE.parent/"scratch"/"inference-cache")
    cache.mkdir(exist_ok=True, parents=True)
    for name, digest in json.loads((HERE/"inference-lock.json").read_text("utf-8-sig")).items():
        path = cache/name
        if not path.exists():
            with urlopen(url(name), timeout=120) as f:
                data = f.read()
            if hashlib.sha256(data).hexdigest() != digest:
                raise ValueError(f"Download checksum mismatch for {name}")
            path.write_bytes(data)
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Cached checksum mismatch for {name}")
        if name == "llama-LICENSE":
            archive.write(path, "bundled/llama/LICENSE")
            continue
        with ZipFile(path) as src:
            for entry in src.infolist():
                p = PurePosixPath(entry.filename)
                if entry.is_dir():
                    continue
                if p.is_absolute() or ".." in p.parts or "\\" in entry.filename or ":" in entry.filename:
                    raise ValueError("Unexpected dependency path")
                if name == "llama.zip":
                    # Keep the implementation for llama-completion, omit unshipped tools.
                    if p.name == "mtmd.dll" or (p.name.endswith("-impl.dll") and p.name != "llama-completion-impl.dll"):
                        continue
                    if not (p.suffix == ".dll" or p.name.startswith("LICENSE") or p.name in
                            ("ggml-rpc-server.exe", "llama-completion.exe", "llama-gguf-split.exe")):
                        continue
                    target = "bundled/llama/" + p.name
                else:
                    if ".data/scripts/" in entry.filename:
                        continue
                    target = "bundled/python/aegis_inference/" + entry.filename
                archive.writestr(target, src.read(entry))
