"""Common CLI services. Management files belong to the selected workspace."""
import argparse
import hashlib
import inspect
import json
import os
import re
import shutil
import sys
import tempfile
import time
import urllib.request
from pathlib import Path
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[3]
WS = Path(os.environ.get("AEGIS_WORKSPACE_ROOT", ROOT / "workspace")).resolve()
HOME = WS / ".aegis" / "management"
CONFIG = Path(os.environ.get("AEGIS_CONFIG_PATH") or (ROOT / "config/runtime.json" if (ROOT / "config/runtime.json").exists()
              else ROOT / "packages/aegis-runtime/src/config/runtime.json"))
MODELS = ROOT / "models"
TRAINER = ROOT / "packages/aegis-training-engine/python"
sys.path.insert(0, str(TRAINER))
COMMANDS = {}


def command(paths, description):
    def register(fn):
        for route in paths.split("|"):
            if route in COMMANDS:
                raise ValueError("Duplicate command " + route)
            COMMANDS[route] = (fn, description)
        return fn
    return register


def parser(route):
    fn, desc = COMMANDS[route]
    ap = argparse.ArgumentParser(prog="aegis " + route, description=desc, allow_abbrev=False)
    for key, param in inspect.signature(fn).parameters.items():
        if key == "route":
            continue
        if param.default is inspect.Parameter.empty:
            ap.add_argument(key)
        else:
            flag = "--" + key.replace("_", "-")
            if param.default is False:
                ap.add_argument(flag, action="store_true")
            else:
                ap.add_argument(flag, default=param.default, type=type(param.default) if param.default is not None else str)
    return ap


def invoke(route, args):
    fn = COMMANDS[route][0]
    kw = vars(parser(route).parse_args(args))
    if "route" in inspect.signature(fn).parameters:
        kw["route"] = route
    return fn(**kw)


def catalog():
    return {route: dict(description=description, usage=" ".join(parser(route).format_usage()
            .replace("usage: aegis " + route, "").replace("[-h]", "").split()))
            for route, (_, description) in sorted(COMMANDS.items())}


def name(value):
    if not re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,119}", value) or value.endswith('.') or Path(value).is_reserved():
        raise ValueError("Expected a simple local name")
    return value


def child(folder, value):
    target = folder / name(value)
    if target.resolve().parent != folder.resolve() or target.is_symlink():
        raise ValueError("Linked paths are not supported")
    return target


def read(path, default=None):
    if default is not None and not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf8', dir=path.parent, delete=False) as handle:
        tmp = Path(handle.name)
        try:
            json.dump(data, handle, ensure_ascii=False, indent=2, allow_nan=False)
        except Exception:
            handle.close()
            tmp.unlink(missing_ok=True)
            raise
    try:
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)


def export_json(path, data):
    with Path(path).open('x', encoding='utf8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    return {"saved": str(path)}


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def confirm(yes):
    if not yes:
        raise ValueError("Review the selection first, then add --yes to apply")


def redact(value):
    if isinstance(value, dict):
        return {k: ("[redacted]" if re.search("secret|token|password|key|credential|authorization|headers|url", k, re.I)
                    else redact(v)) for k, v in value.items()}
    return [redact(x) for x in value] if isinstance(value, list) else value


def api(route, data=None, stream=False):
    token = os.environ.get("AEGIS_API_TOKEN")
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    port = int(os.environ.get("AEGIS_MANAGEMENT_PORT","3005"))
    request = urllib.request.Request(f"http://127.0.0.1:{port}/api/" + route,
                                     None if data is None else json.dumps(data).encode(), headers)
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args):
            return None
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    with opener.open(request, timeout=240 if stream else 12) as response:
        if not stream:
            return json.load(response)
        result = ""
        event = ""
        for raw in response:
            line = raw.decode().strip()
            if line.startswith("event:"):
                event = line[6:].strip()
            if line.startswith("data:"):
                payload = json.loads(line[5:])
                if event == "response_chunk":
                    result += payload["chunk"]
                if event == "runtime_error":
                    raise ValueError(str(payload))
                if event == "execution_completed" and payload["status"] == "COMPLETED":
                    return result
        raise ValueError("Incomplete agent response")


def archive(path, yes):
    confirm(yes)
    if not path.exists() or path.is_symlink():
        raise ValueError("Missing or linked item")
    dest = path.parent / ".trash" / (uuid4().hex[:12] + "-" + path.name)
    dest.parent.mkdir(exist_ok=True)
    path.rename(dest)
    return {"archived": str(dest)}
