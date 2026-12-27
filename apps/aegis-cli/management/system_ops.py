import platform
import socket
import subprocess
from core import (CONFIG, HOME, ROOT, WS, Path, api, archive, child, command, confirm,
                  digest, export_json, json, os, read, redact, shutil, sys, time, uuid4, write)

BACKUPS = HOME / "backups"
UI = ROOT / "apps/desktop"
ASSETS = ("app.js", "index.html", "workspace.css", "modules/workspace.js",
          "style.css", "modules/charts.js", "modules/components.js", "modules/markdown.js", "modules/tools.js",
          "modules/activity.js", "modules/LocalIntent.js", "aegis-foundation.jpeg")
SETTINGS = {"defaultProvider": str, "allowProviderFallback": bool, "requireSignature": bool,
            "autoloadTools": list, "autoloadPlugins": list, "autoloadSkills": list, "autoloadEngines": list}


def validate(data):
    if not isinstance(data, dict):
        raise ValueError("Expected a JSON object")
    for key, kind in SETTINGS.items():
        if key in data and not isinstance(data[key], kind):
            raise ValueError("Invalid setting " + key)
    if not data.get("defaultProvider", "default").strip():
        raise ValueError("Empty provider")
    return data


def snapshot(sources):
    id = time.strftime("%Y%m%d-%H%M%S-") + uuid4().hex[:8]
    folder = BACKUPS / id
    folder.mkdir(parents=True)
    entries = {}
    for key, source in sources.items():
        if source.is_symlink() or not source.is_file():
            raise ValueError("Missing or linked file " + key)
        saved = folder / str(len(entries))
        shutil.copy2(source, saved)
        entries[key] = digest(saved)
    write(folder / "manifest.json", entries)
    return id


def targets():
    return {"config": CONFIG, **{"desktop/" + a: UI / a for a in ASSETS},
            "profiles": HOME / "profiles.json", "selection": HOME / "selection.json",
            "device": HOME / "device.json", "permissions": HOME / "permissions.json"}


@command("backup create", "Snapshot config and CLI settings, optionally including dashboard assets")
def backup(desktop=False):
    paths = {k: v for k, v in targets().items() if v.exists() and (desktop or not k.startswith("desktop/"))}
    if not paths:
        raise ValueError("No configuration to back up")
    return {"backup": snapshot(paths), "files": list(paths)}


@command("backup list|recovery status", "List local recovery snapshots")
def backups():
    return sorted([p.parent.name for p in BACKUPS.glob("*/manifest.json")], reverse=True)


@command("backup inspect|backup verify|backup restore|config restore|recovery restore", "Validate snapshot hashes, restore only with --yes")
def recover(route, id, yes=False):
    folder = child(BACKUPS, id)
    entries = read(folder / "manifest.json")
    dest = targets()
    files = {}
    for i, (key, expected) in enumerate(entries.items()):
        source = child(folder, str(i))
        if key not in dest or digest(source) != expected:
            raise ValueError("Invalid snapshot entry " + key)
        if key == "config":
            validate(read(source))
        if route != "config restore" or key == "config":
            files[key] = source
    if not files:
        raise ValueError("No matching files")
    out = {"verified": id, "files": list(files)}
    if route.endswith("restore"):
        confirm(yes)
        out["undo"] = replace_files(files)
        out["restored"] = True
    return out


def replace_files(files):
    dest = targets()
    originals = {k: dest[k] for k in files if dest[k].exists()}
    undo = snapshot(originals)
    applied = []
    try:
        for key, src in files.items():
            target = dest[key]
            target.parent.mkdir(parents=True, exist_ok=True)
            tmp = target.with_name(target.name + "." + uuid4().hex)
            shutil.copy2(src, tmp)
            tmp.replace(target)
            applied.append(key)
    except Exception:
        for key in reversed(applied):
            if key in originals:
                shutil.copy2(BACKUPS / undo / str(list(originals).index(key)), dest[key])
            else:
                dest[key].unlink(missing_ok=True)
        raise
    return undo


@command("backup delete", "Move a selected snapshot to local trash")
def trash(id, yes=False):
    return archive(child(BACKUPS, id), yes)


@command("config list|config validate|config backup", "Inspect redacted settings, validate or create a configuration snapshot")
def config(route):
    data = validate(read(CONFIG))
    if route.endswith("backup"):
        return {"backup": snapshot({"config": CONFIG})}
    return redact(data) if route.endswith("list") else {"valid": True, "path": str(CONFIG)}


@command("config get", "Read a redacted top-level configuration value")
def get(key):
    return {key: redact(read(CONFIG))[key]}


@command("config export", "Export a redacted JSON copy to a new file")
def export(file):
    return export_json(file, config("config list"))


def update(patch, dry_run, yes):
    original = read(CONFIG)
    data = validate({**original, **patch})
    changes = {key: value for key, value in patch.items() if value != original.get(key)}
    if not changes or dry_run:
        return {"preview": redact(changes)}
    confirm(yes)
    id = snapshot({"config": CONFIG})
    write(CONFIG, data)
    return {"changed": list(changes), "backup": id, "restartRequired": True}


@command("config set", "Change provider or boolean settings with automatic backup")
def setting(key, value, dry_run=False, yes=False):
    if SETTINGS.get(key) not in (str, bool):
        raise ValueError("Use defaultProvider, allowProviderFallback or requireSignature")
    return update({key: value if SETTINGS[key] is str else json.loads(value)}, dry_run, yes)


@command("config diff|config import", "Compare or apply supported scalar settings from a JSON file")
def import_settings(route, file, yes=False):
    data = validate(read(Path(file)))
    return update({k:v for k,v in data.items() if SETTINGS.get(k) in (str, bool)}, route.endswith("diff"), yes)


@command("dashboard verify|dashboard sync", "Compare frontend assets to a trusted checkout, sync with --source PATH --yes")
def dashboard(route, source=None, yes=False):
    src = Path(source).resolve() / "apps/desktop" if source else UI
    diff = {}
    for item in ASSETS:
        if not (src/item).is_file() or (src/item).is_symlink():
            raise ValueError("Missing dashboard file " + item)
        if not (UI/item).exists() or digest(UI/item) != digest(src/item):
            diff["desktop/"+item] = src/item
    result = {"source": str(src), "different": list(diff)}
    if route.endswith("sync"):
        if not source:
            raise ValueError("Supply --source with the trusted repository root")
        if diff and yes:
            result["undo"] = replace_files(diff)
    return result


@command("status|health|runtime health|system info|system resources|system dependencies|diagnostics|recovery diagnose|dashboard status", "Report installation paths, resource usage and service availability")
def status():
    try:
        health = api("health")
    except OSError:
        health = "unreachable"
    return dict(root=str(ROOT), workspace=str(WS), config=str(CONFIG), configExists=CONFIG.is_file(),
                python=sys.version.split()[0], node=shutil.which("node"), platform=platform.platform(),
                cores=os.cpu_count(), freeGB=round(shutil.disk_usage(ROOT).free/2**30,2),
                api=health, dashboard=read(WS / "runtime/desktop-agent.json", {}).get("url"))


@command("runtime logs|agent logs", "Read the tail of the most recent local runtime log")
def logs(lines=40):
    files = [p for root in (WS / "logs", WS.parent / "logs", WS / "runtime", WS.parent / "runtime")
             for p in root.glob("*") if p.suffix in (".log",".jsonl") and p.is_file()]
    if not files or not 1 <= lines <= 500:
        raise ValueError("No logs found or invalid line count (1–500)")
    file = max(files, key=lambda f:f.stat().st_mtime)
    with file.open("rb") as stream:
        stream.seek(max(0, file.stat().st_size-256000))
        return {"file":file.name,"lines":stream.read().decode(errors="replace").splitlines()[-lines:]}


def schedule_status(key, node, arguments):
    # Read structured fields so the result works across Windows display languages.
    script = r"""
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$task = Get-ScheduledTask -TaskPath '\' | Where-Object TaskName -eq $env:AEGIS_BACKUP_TASK
if (!$task) { '{"registered":false}'; exit 0 }
$info = $task | Get-ScheduledTaskInfo
$next = if ($info.NextRunTime) { $info.NextRunTime.ToString('s') }
ConvertTo-Json -Compress -Depth 4 -InputObject @{
    registered = $true
    state = [string]$task.State
    nextRun = $next
    lastResult = $info.LastTaskResult
    actions = @($task.Actions | Select-Object Execute,Arguments)
}
"""
    result = subprocess.run(
        ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script],
        capture_output=True, encoding="utf-8", errors="replace", timeout=30,
        env={**os.environ, "AEGIS_BACKUP_TASK": key})
    if result.returncode:
        raise ValueError("Unable to read Windows Task Scheduler. Check service and account access.")
    data = json.loads(result.stdout)
    actions = data.pop("actions", [])
    data["task"] = key
    data["matchesInstallation"] = (
        len(actions) == 1 and str(actions[0].get("Execute")).strip('"').casefold() == node.casefold()
        and actions[0].get("Arguments") == arguments)
    return data


@command("backup schedule", "Preview a daily Windows backup, inspect with --status, register with --yes or remove with --remove --yes")
def schedule(at="18:00",remove=False,yes=False,status=False):
    import re
    if os.name!="nt" or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d",at):
        raise ValueError("Requires Windows and a valid --at HH:MM")
    key="AEGIS-Backup-"+__import__("hashlib").sha256(str(WS).encode()).hexdigest()[:10]
    node = shutil.which("node")
    if not node:
        raise ValueError("Node.js is required for scheduled backups")
    arguments = subprocess.list2cmdline([str(ROOT/"apps/aegis-cli/dist/index.js"),"backup","create","--desktop"])
    commandline = subprocess.list2cmdline([node]) + " " + arguments
    if status:
        if remove or yes or at != "18:00":
            raise ValueError("Use --status on its own")
        return schedule_status(key, node, arguments)
    args=["schtasks.exe","/Delete","/TN",key,"/F"] if remove else [
        "schtasks.exe","/Create","/TN",key,"/SC","DAILY","/ST",at,"/TR",commandline,"/IT"]
    if yes:
        if WS != ROOT/"workspace":
            raise ValueError("Scheduling is supported for the default workspace only")
        current = schedule_status(key, node, arguments)
        if remove and not current["matchesInstallation"]:
            raise ValueError("No matching backup task for this installation")
        if not remove and current["registered"]:
            raise ValueError("Task name already in use. Inspect with --status before changing it.")
        subprocess.run(args,check=True,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,timeout=30)
    return {"command":args,"applied":yes}


@command("setup|init", "Initialize missing management folders without overwriting current settings")
def setup():
    for item in ["backups","datasets","requests"]:
        (HOME/item).mkdir(parents=True, exist_ok=True)
    return {"management":str(HOME), "configuration":str(CONFIG)}
