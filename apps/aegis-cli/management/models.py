"""Local model selection, validation and inference. No background downloads."""
import ctypes
import importlib.util
import subprocess
import tempfile
import urllib.request
from contextlib import closing
from core import (HOME, MODELS, WS, Path, archive, child, command, digest, json, name, os,
                  read, re, shutil, sys, time, uuid4, write)
import session_training as st

SELECTION = HOME / "selection.json"
HASHES = read(Path(__file__).with_name("smol.json"))
REVISION = "12fd25f77366fa6b3b4b768ec3050bf629380bac"


def model_files(base):
    if base == st.BASE:
        return HASHES, "HuggingFaceTB/" + st.BASE, REVISION
    if base == st.GPT2:
        return read(Path(__file__).with_name("gpt2.json")), "sshleifer/tiny-gpt2", "5f91d94bd9cd7190a9f3216ff93cd1dd95f2c7be"
    raise ValueError("Choose SmolLM2-135M-Instruct or tiny-gpt2")


def check_base(folder):
    hashes, _, revision = model_files(folder.name)
    for part, expected in hashes.items():
        if digest(child(folder, part)) != expected:
            raise ValueError("Unexpected model file: " + part)
    return {"model":folder.name, "revision":revision, "verified":True}


@command("model search", "Search the supported local model catalog")
def search(query=""):
    return [x for x in [st.BASE, st.GPT2] if query.lower() in x.lower()]


@command("model download|training download", "Fetch or verify the pinned SmolLM2 or tiny-gpt2 training base")
def download(base=st.BASE):
    hashes, repo, revision = model_files(base)
    dest = child(MODELS, base)
    if dest.exists():
        return check_base(dest)
    MODELS.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=MODELS) as tmp:
        folder = Path(tmp) / base
        folder.mkdir()
        for part in hashes:
            ref = "d1856183d08a67c27a8e4ca1492d1d32b96c7c1a" if base == st.GPT2 and part == "model.safetensors" else revision
            url = f"https://huggingface.co/{repo}/resolve/{ref}/{part}"
            with urllib.request.urlopen(url, timeout=120) as src, (folder / part).open("xb") as out:
                shutil.copyfileobj(src, out)
        result = check_base(folder)
        folder.rename(dest)
        return result


def model_path(model):
    file = child(MODELS, model)
    if model in (st.BASE, st.GPT2) and (file / "model.safetensors").is_file():
        return file
    if re.fullmatch(r"smol-[a-f0-9]{12}\.gguf", model) and file.is_file():
        return file
    raise ValueError("Expected an installed session model. See aegis model list")


@command("model list|gguf list", "List local model files")
def listing(route):
    return sorted(p.name for p in MODELS.glob("*") if not p.is_symlink() and
                  (p.suffix == ".gguf" or (route == "model list" and p.name in (st.BASE, st.GPT2))))


def gguf_info(file):
    from gguf import GGUFReader
    reader = GGUFReader(str(file))
    def field(key):
        part = reader.get_field(key)
        return part.parts[part.data[0]].tobytes().decode() if part else None
    return {"architecture":field("general.architecture"), "type":field("general.type"),
            "tensors":len(reader.tensors), "bytes":file.stat().st_size}


@command("model info|gguf inspect", "Read model metadata without running inference")
def info(model):
    path = child(MODELS, model)
    if path.suffix == ".gguf":
        return gguf_info(path)
    cfg = read(model_path(model) / "config.json")
    return {k:cfg.get(k) for k in ("model_type","vocab_size","hidden_size","num_hidden_layers","max_position_embeddings")}


@command("model verify|gguf validate", "Check base file hashes or load GGUF and report its SHA-256")
def verify(model):
    if model in (st.BASE, st.GPT2):
        return check_base(model_path(model))
    from llama_cpp import Llama
    file = child(MODELS, model)
    if file.suffix != ".gguf":
        raise ValueError("Expected GGUF")
    metadata = gguf_info(file)
    if metadata["type"] == "adapter":
        raise ValueError("Expected a standalone GGUF")
    with closing(Llama(model_path=str(file), n_ctx=128, verbose=False)) as llm:
        return {**metadata, "sha256":digest(file), "vocab":llm.n_vocab()}


def generated():
    MODELS.mkdir(parents=True, exist_ok=True)
    return MODELS / ("smol-" + uuid4().hex[:12] + ".gguf")


@command("model import", "Copy a trusted compatible SmolLM2 GGUF under a fresh model ID")
def import_model(file):
    source = Path(file)
    meta = gguf_info(source)
    if meta['architecture'] != 'llama' or meta['type'] == 'adapter':
        raise ValueError("Expected a standalone SmolLM2 GGUF")
    dest = generated()
    from llama_cpp import Llama
    with closing(Llama(model_path=str(source), n_ctx=128, verbose=False)) as llm:
        if llm.n_vocab() != 49152 or llm.n_embd() != 576:
            raise ValueError("Incompatible model dimensions")
    with source.open("rb") as data, dest.open("xb") as out:
        shutil.copyfileobj(data, out)
    return {"model":dest.name}


@command("model active", "Show the local model override for aegis agent chat")
def active():
    return read(SELECTION, {"active":None, "previous":None})


@command("model use|gguf activate|training activate", "Select the CLI agent model without switching the global provider")
def select(model):
    if model == st.GPT2:
        raise ValueError("Use training chat --model tiny-gpt2 for this test base")
    if model != "default":
        model_path(model)
    current = active()
    value = None if model == "default" else model
    if current["active"] != value:
        write(SELECTION, {"active":value,"previous":current["active"]})
    return active()


@command("model rollback|training rollback", "Restore the previous CLI model choice")
def rollback():
    return select(active()["previous"] or "default")


@command("model remove", "Archive an inactive local GGUF with --yes")
def remove(model, yes=False):
    if model in active().values() or model in (st.BASE, st.GPT2):
        raise ValueError("Protected base or selected model")
    return archive(model_path(model), yes)


@command("model test|model benchmark|gguf benchmark", "Generate a short answer and measure elapsed seconds including load")
def test(model, prompt="What is the capital of France?"):
    model_path(model)
    start = time.monotonic()
    reply = st.answer(model,prompt)
    return {"model":model, "answer":reply, "seconds":round(time.monotonic()-start,3)}


@command("model compare|training compare", "Ask two local models the same prompt")
def compare(first, second, prompt="What is the capital of France?"):
    return [test(model, prompt) for model in (first,second)]


@command("model quantize|gguf quantize|training quantize", "Create a separate validated Q4_K_M, Q5_K_M or Q8_0 GGUF")
def quantize(model, format="Q4_K_M"):
    import llama_cpp as llama
    if format not in ("Q4_K_M","Q5_K_M","Q8_0") or model in (st.BASE, st.GPT2):
        raise ValueError("Specify a source GGUF and supported format")
    source = model_path(model)
    params = llama.llama_model_quantize_default_params()
    params.ftype = getattr(llama,"LLAMA_FTYPE_MOSTLY_"+format)
    params.nthread = min(os.cpu_count() or 1,6)
    dest = generated()
    with tempfile.TemporaryDirectory(dir=MODELS) as folder:
        temp = Path(folder) / dest.name
        if llama.llama_model_quantize(os.fsencode(source), os.fsencode(temp), ctypes.byref(params)):
            raise ValueError("Quantization failed")
        with closing(llama.Llama(model_path=str(temp), n_ctx=128, verbose=False)) as check:
            if check.n_vocab() != 49152:
                raise ValueError("Quantized vocabulary mismatch")
        temp.rename(dest)
    return {"model":dest.name,"format":format,"bytes":dest.stat().st_size}


@command("lora list|training history", "List saved session adapters and training metrics")
def adapters():
    return [read(p) for p in sorted(st.RUNS.glob("smol-*/metrics.json"))]


@command("lora info", "Inspect a saved LoRA adapter")
def adapter(job):
    path = child(st.RUNS, job)
    return {"metrics":read(path/"metrics.json"),"bytes":(path/"adapter_model.safetensors").stat().st_size}


@command("lora attach|lora detach", "Control a legacy desktop GGUF adapter, attach with --file NAME")
def legacy(route, file=None):
    action = route.split()[1]
    if action == "attach":
        if not file or not name(file).endswith('.gguf') or gguf_info(child(MODELS,file))["type"] != "adapter":
            raise ValueError("Expected --file naming a GGUF adapter")
    req = urllib.request.Request("http://127.0.0.1:5001/api/gguf/lora/config",
          json.dumps(dict(action=action,path=file)).encode(), {"Content-Type":"application/json"})
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req, timeout=120) as response:
        return json.load(response)


@command("hardware info|hardware compatibility|hardware recommend|gpu list|gpu status|gpu memory|gpu diagnose|training doctor", "Probe CPU, NVIDIA GPUs and optional ML dependencies")
def hardware():
    gpu = []
    if shutil.which("nvidia-smi"):
        result = subprocess.run(["nvidia-smi","--query-gpu=index,name,memory.total,memory.free,utilization.gpu",
             "--format=csv,noheader,nounits"], capture_output=True,text=True, timeout=12)
        gpu = [dict(zip(["index","name","totalMiB","freeMiB","usePercent"],row.split(", "))) for row in result.stdout.splitlines()]
    return dict(cpu=os.cpu_count(),gpu=gpu,python=sys.executable,
                libraries={n:importlib.util.find_spec(n) is not None for n in
                ["torch","peft","transformers","gguf","llama_cpp","safetensors"]},
                candidate=st.BASE, baseInstalled=(MODELS/st.BASE/"model.safetensors").exists())


@command("model update", "Verify the supported base revision. Repair damaged files with --yes and keep the old directory")
def update_base(yes=False):
    dest=child(MODELS,st.BASE)
    if not dest.exists():
        return download()
    try:
        return check_base(dest)
    except (ValueError,FileNotFoundError):
        saved=archive(dest,yes)
        try:
            return {**download(),**saved}
        except Exception:
            if not dest.exists():
                Path(saved["archived"]).rename(dest)
            raise
