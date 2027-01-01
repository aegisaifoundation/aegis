"""Local GGUF library. Separate from the existing chat model override."""
import hashlib
import ctypes
import json
import os
from pathlib import Path
import re
import shutil
import tempfile
import urllib.parse
import urllib.request

from core import command, MODELS


def describe(file):
    import gguf
    reader = gguf.GGUFReader(str(file))
    def field(key, default=None):
        item = reader.get_field(key)
        return item.contents() if item else default
    arch = field("general.architecture")
    if not arch or not reader.tensors or field("general.type", "model") != "model" or field("split.count", 1) > 1:
        raise ValueError("Choose a standalone GGUF model. For shards use GPU inference with the first file.")
    try:
        quant = gguf.LlamaFileType(field("general.file_type")).name.removeprefix("MOSTLY_")
    except ValueError:
        quant = "Unknown"
    return dict(name=str(field("general.name", arch))[:128], architecture=str(arch)[:48],
                quantization=quant, bytes=file.stat().st_size, tensors=len(reader.tensors))


def store(source, label, expected=""):
    MODELS.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256()
    with tempfile.TemporaryDirectory(dir=MODELS) as work:
        target = Path(work) / "incoming.gguf"
        with target.open("xb") as out:
            while chunk := source.read(1024 * 1024):
                if not out.tell() and chunk[:4] != b"GGUF":
                    raise ValueError("Expected a GGUF file")
                if shutil.disk_usage(work).free < 512 * 1024**2 + len(chunk):
                    raise ValueError("Keep at least 512 MiB of free disk space")
                digest.update(chunk)
                out.write(chunk)
        sha = digest.hexdigest()
        if expected and sha != expected.lower():
            raise ValueError("GGUF checksum mismatch")
        meta = describe(target)
        dest = MODELS / ("library-" + sha + ".gguf")
        # Windows rename refuses an existing destination. POSIX link has the same guarantee.
        try:
            if os.name == "nt":
                target.rename(dest)
            else:
                os.link(target, dest)
        except FileExistsError:
            if dest.is_symlink() or not dest.is_file():
                raise ValueError("Unexpected model destination")
            with dest.open("rb") as f:
                if hashlib.file_digest(f, "sha256").hexdigest() != sha:
                    raise ValueError("Existing library file was modified")
        meta.update(file=dest.name, source=label, sha256=sha)
        metadata = Path(work) / "metadata.json"
        metadata.write_text(json.dumps(meta), encoding="utf8")
        metadata.replace(dest.with_suffix(".json"))
        return meta


@command("library import", "Validate and copy a trusted standalone GGUF without changing active chat")
def import_file(file):
    path = Path(file)
    if path.suffix.lower() != ".gguf" or not path.is_file():
        raise ValueError("Select a GGUF file")
    with path.open("rb") as source:
        return store(source, path.name)


@command("library list", "List imported model versions, sizes, architecture and quantization")
def listing():
    items = []
    for file in sorted(MODELS.glob("library-*.gguf")):
        if not re.fullmatch(r"library-[a-f0-9]{64}\.gguf", file.name) or file.is_symlink():
            continue
        meta = file.with_suffix(".json")
        if meta.is_file() and not meta.is_symlink() and meta.stat().st_size < 16384:
            try:
                row = json.loads(meta.read_text(encoding="utf8"))
                if isinstance(row, dict):
                    items.append({**row, "file": file.name, "bytes": file.stat().st_size})
            except (ValueError, OSError):
                continue
    return items


@command("library quantize", "Create a Q4_K_M, Q5_K_M or Q8_0 library version from a floating-point GGUF")
def quantize(file, format="Q4_K_M"):
    import llama_cpp as llama
    if not re.fullmatch(r"library-[0-9a-f]{64}\.gguf", file) or format not in ("Q4_K_M","Q5_K_M","Q8_0"):
        raise ValueError("Choose a library file and supported quantization")
    source = MODELS / file
    if source.is_symlink() or not source.is_file():
        raise ValueError("Missing library file")
    meta = describe(source)
    if meta["quantization"] not in ("ALL_F32","F16","BF16"):
        raise ValueError("Choose an F32, F16 or BF16 original to avoid repeated quantization")
    if shutil.disk_usage(MODELS).free < meta["bytes"] * 2 + 512 * 1024**2:
        raise ValueError("Insufficient space to safely create a new version")
    params = llama.llama_model_quantize_default_params()
    params.ftype = getattr(llama, "LLAMA_FTYPE_MOSTLY_" + format)
    params.nthread = 2
    with tempfile.TemporaryDirectory(dir=MODELS) as folder:
        temp = Path(folder) / "work.gguf"
        if llama.llama_model_quantize(os.fsencode(source), os.fsencode(temp), ctypes.byref(params)):
            raise ValueError("Quantization failed")
        converted = describe(temp)
        if any(converted[k] != meta[k] for k in ("architecture","tensors")) or converted["quantization"] != format:
            raise ValueError("Unexpected quantization output")
        with temp.open("rb") as f:
            return store(f, file)


def trusted(url):
    parts = urllib.parse.urlsplit(url)
    host = parts.hostname or ""
    if parts.scheme != "https" or parts.username or parts.port not in (None,443) or not (
        host == "huggingface.co" or host.endswith((".huggingface.co", ".hf.co"))):
        raise ValueError("Unexpected Hugging Face download host")
    return url


class HubRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return super().redirect_request(req, fp, code, msg, headers, trusted(newurl))


@command("library fetch", "Download a public Hugging Face GGUF and verify its expected SHA-256")
def fetch(repo, filename, sha256):
    if not re.fullmatch(r"[\w-][\w.-]*/[\w-][\w.-]*", repo) or not re.fullmatch(
            r"[\w-][\w. -]*\.gguf",filename,re.I) or not re.fullmatch("[0-9a-fA-F]{64}",sha256):
        raise ValueError("Provide owner/repo, a top-level .gguf filename and its full SHA-256")
    url = "https://huggingface.co/" + repo + "/resolve/main/" + urllib.parse.quote(filename)
    with urllib.request.build_opener(HubRedirect).open(trusted(url),timeout=90) as src:
        return store(src, repo + "/" + filename, sha256)


@command("library pull", "Ask local Ollama to download a model by tag")
def pull(model):
    if not re.fullmatch(r"[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)?(?:\.[A-Za-z0-9_-]+)*(?::[A-Za-z0-9_.-]+)?",model):
        raise ValueError("Invalid Ollama model name")
    request = urllib.request.Request("http://127.0.0.1:11434/api/pull",
        data=json.dumps({"model":model,"stream":False}).encode(), headers={"Content-Type":"application/json"})
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args):
            raise ValueError("Unexpected Ollama redirect")
    with urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect).open(request,timeout=1500) as src:
        if json.load(src).get("status") != "success":
            raise ValueError("Ollama did not finish the download")
    return {"name":model, "status":"Installed"}
