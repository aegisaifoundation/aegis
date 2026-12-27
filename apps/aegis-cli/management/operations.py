"""Recovery, diagnostics and Windows user-scoped secrets."""
import getpass
import subprocess
import time
from core import (HOME, ROOT, WS, CONFIG, api, child, command, confirm, json, name, os,
                  read, sys, write)
from agents import manage
from capabilities import audit, lockdown
from system_ops import backup, config, recover, setting, status, update, validate
import models


@command("recovery repair|runtime restore|runtime recover", "Restore a verified settings snapshot with --yes and an undo backup")
def repair(id,yes=False):
    return recover("backup restore",id,yes)


@command("runtime checkpoint", "Snapshot configuration, management settings and dashboard assets")
def checkpoint():
    return backup(True)


@command("recovery safe-mode", "Enable tool lockdown and pause new API chats. Resume and unlock explicitly")
def safe(yes=False):
    confirm(yes)
    saved=backup()
    lockdown("security lockdown",True)
    (HOME/"paused").touch()
    return {**saved,"paused":True,"lockdown":True}


@command("runtime config", "Show redacted runtime configuration")
def runtime_config():
    return config("config list")


@command("config reset", "Reset provider and safety flags, leaving secrets and engine registrations alone")
def reset(yes=False,dry_run=False):
    return update({"defaultProvider":"local/ollama","allowProviderFallback":False,"requireSignature":True},dry_run,yes)


@command("config edit", "Apply one configuration setting, identical to config set")
def edit(key,value,yes=False,dry_run=False):
    return setting(key,value,dry_run,yes)


@command("troubleshoot|system check", "Combine system, capability and ML dependency checks")
def troubleshoot():
    return {"system":status(),"capabilities":audit(),"ml":models.hardware()}


@command("runtime monitor|runtime metrics|runtime processes", "Show executor state and local AEGIS processes")
def processes():
    import psutil
    entries=[]
    for process in psutil.process_iter(["pid","name","cmdline","memory_info"],ad_value=None):
        info=process.info
        cmd=" ".join(info["cmdline"] or []).lower().replace("\\","/")
        if ROOT.as_posix().lower()+"/" in cmd and info['memory_info']:
            entries.append(dict(pid=info["pid"],name=info["name"],rss=info["memory_info"].rss))
    return {"executor":manage('status'),"processes":entries}


@command("agent reset", "Open a fresh conversation without erasing previous sessions")
def reset_chat(yes=False):
    confirm(yes)
    manage('status')
    return api("sessions",{})


@command("provider list|provider active|provider health", "Read configured provider names and active selection from the running agent")
def providers(route):
    manage("status")
    data=api("providers")
    return data["active"] if route.endswith("active") else data


@command("provider use", "Switch the runtime provider using the existing agent API")
def use(provider):
    data=providers("provider list")
    if provider not in data["list"]:
        raise ValueError("Unknown provider")
    return api("providers/switch",{"provider":provider})


@command("provider fallback", "Change provider fallback using true or false with --yes")
def fallback(value,yes=False):
    return setting('allowProviderFallback',value,False,yes)


@command("gpu monitor", "Sample NVIDIA GPU metrics for a bounded interval")
def monitor(samples=5,seconds=2):
    if not 1<=samples<=120 or not 1<=seconds<=60:
        raise ValueError("Use 1–120 samples and 1–60 seconds")
    for i in range(samples):
        if i:
            time.sleep(seconds)
        print(json.dumps(models.hardware()['gpu']),flush=True)


@command("gpu select", "Select a GPU index, cpu, or auto for future local SmolLM2 PyTorch runs")
def device(device):
    if device not in ('cpu','auto') and device not in [gpu['index'] for gpu in models.hardware()['gpu']]:
        raise ValueError("Expected cpu, auto or a listed GPU index")
    write(HOME/"device.json",{"device":device})
    return {"device":device}


@command("hardware benchmark|gpu benchmark", "Time 50 float32 matrix multiplies of size 1024 using PyTorch")
def benchmark(route):
    import torch
    gpu=route.startswith('gpu')
    selected='cuda' if gpu else 'cpu'
    a=torch.randn(1024,1024,device=selected)
    a@a
    if gpu:
        torch.cuda.synchronize()
    t=time.perf_counter()
    for _ in range(50):
        a@a
    if gpu:
        torch.cuda.synchronize()
    return {"device":selected,"seconds":time.perf_counter()-t}


@command("security sandbox", "Show local tool boundaries and current workspace")
def sandbox():
    return {"workspace":str(WS),"automaticTools":["WorkspaceList","SystemTool"],
            "policy":audit()["policy"],"scope":"Agent tool dispatcher only"}


@command("secret list", "List saved DPAPI secret labels only")
def secrets():
    return sorted(p.stem for p in (HOME/"secrets").glob("*.dpapi"))


@command("secret set|secret rotate|secret remove", "Manage Windows user-encrypted values. Read a hidden prompt or --stdin. Rotate and remove require --yes")
def secret(route,key,yes=False,stdin=False):
    if os.name!='nt':
        raise ValueError("This vault requires Windows and pywin32")
    import win32crypt
    path=child(HOME/'secrets',name(key)+'.dpapi')
    if route.endswith('set'):
        if path.exists():
            raise ValueError("Use secret rotate for an existing key")
    else:
        confirm(yes)
        if not path.is_file():
            raise ValueError("Unknown secret")
    if route.endswith('remove'):
        path.unlink()
        return {"removed":key}
    if not stdin and not sys.stdin.isatty():
        raise ValueError("Use an interactive terminal or --stdin")
    value=sys.stdin.readline().rstrip('\r\n') if stdin else getpass.getpass('Secret: ')
    if not value:
        raise ValueError("Empty secret")
    blob=win32crypt.CryptProtectData(value.encode(),key,None,None,None,1)
    if win32crypt.CryptUnprotectData(blob,None,None,None,1)[1] != value.encode():
        raise ValueError("Secret verification failed")
    path.parent.mkdir(parents=True,exist_ok=True)
    temp=path.with_suffix('.tmp')
    with temp.open("xb") as target:
        target.write(blob)
    temp.replace(path)
    return {"stored":key}



@command("runtime events", "Read recent local runtime and tool-dispatch events as JSON")
def events(limit=30):
    import collections
    if not 1<=limit<=500:
        raise ValueError("Use a limit from 1 to 500")
    result={}
    for path in (WS.parent/"runtime/boot-trace.jsonl", HOME/"tools.jsonl"):
        if path.is_file():
            with path.open(encoding='utf8') as stream:
                result[path.name]=[json.loads(row) for row in collections.deque(stream,maxlen=limit) if row.strip()]
    return result


@command("provider models", "Show configured provider model names and local weights without contacting external APIs")
def provider_models():
    configured=read(CONFIG).get('providers',{})
    return {"configured":{key:v.get("model") for key,v in configured.items() if isinstance(v,dict)},
            "local":models.listing('model list')}


@command("provider test|provider latency", "Send a test to the active provider in the active chat with --yes, potentially using the network")
def probe(prompt="Reply with OK",yes=False):
    confirm(yes)
    provider=providers('provider active')
    start=time.monotonic()
    reply=api('chat',{'message':prompt},True)
    return {"requestedProvider":provider,"seconds":round(time.monotonic()-start,3),"reply":reply}
