"""Local capability catalog and explicit agent-tool restrictions."""
import subprocess
import tempfile
from core import (HOME, ROOT, Path, api, archive, child, command, confirm, json, name, read,
                  re, shutil, uuid4, write)
from agents import manage, note

POLICY = HOME/"permissions.json"


def policy():
    data = read(POLICY,{"lockdown":False,"denied":[]})
    if type(data.get('lockdown')) is not bool or not isinstance(data.get('denied'),list) or not all(
            isinstance(item,str) for item in data['denied']):
        raise ValueError("Invalid agent tool policy")
    return data


@command("permission list|security permissions|security policies|security status", "Show the workspace agent tool policy")
def permissions():
    return policy()


@command("permission grant|permission revoke|permission inspect", "Inspect or change an agent tool restriction. Grant removes a denial, without enabling a tool")
def permission(route,tool,yes=False):
    folder=child(shared("tool"),tool)
    key=name(read(folder/"tool.json")["name"] if (folder/"tool.json").exists() else tool).lower()
    data=policy()
    if route.endswith("inspect"):
        return dict(tool=tool, denied=data["lockdown"] or key in data["denied"])
    confirm(yes)
    denied=set(data["denied"])
    if route.endswith('revoke'):
        denied.add(key)
    else:
        denied.discard(key)
    data["denied"]=sorted(denied)
    write(POLICY,data)
    return data


@command("security lockdown|security unlock|permission reset", "Block all agent tool dispatch, lift lockdown or clear rules, with --yes")
def lockdown(route,yes=False):
    confirm(yes)
    data=policy()
    data['lockdown']=route.endswith("lockdown")
    if route.endswith("reset"):
        data["denied"]=[]
    write(POLICY,data)
    return data


def routes(*ops):
    return "|".join(f"{kind} {op}" for kind in ["tool","skill","plugin"] for op in ops)


def shared(kind):
    return ROOT/(kind+"s")/"shared"


def inspect(folder,kind):
    data=read(child(folder,kind+".json"))
    key=name(data["name"])
    if not re.fullmatch(r'[\w-]+',key) or not data.get("version"):
        raise ValueError("Invalid capability metadata")
    if kind=='tool' and (not isinstance(data.get('actions'),list) or not data['actions']):
        raise ValueError("A tool must declare actions")
    for filename in ["index.js","index.ts"]:
        entry=child(folder,filename)
        if entry.is_file():
            return dict(name=key,version=data["version"],entry=entry.name,
                        permissions=data.get("permissions",[]),actions=data.get('actions',[]))
    raise ValueError("Missing index.js or index.ts")


@command(routes("list"), "List local capability packages without executing them")
def listing(route):
    kind=route.split()[0]
    return sorted(x.name for x in shared(kind).glob("*") if x.is_dir() and not x.name.startswith('.'))


@command(routes("info","permissions","test","validate"), "Inspect manifest and permissions. Test checks entry syntax without executing package code")
def information(route,package):
    kind,op=route.split()
    folder=child(shared(kind),package)
    result=inspect(folder,kind)
    result["directory"]=package
    if op=="test":
        subprocess.run(["node","--check",str(folder/result["entry"])],check=True)
        result["syntax"]="valid"
    if op=="permissions":
        result['declared']=read(folder/"permissions.json",{})
        if kind=="tool":
            result.update(permission("permission inspect",package))
    return result


@command(routes("enable","disable"), "Change the running capability and its autoload entry after explicit confirmation")
def enable(route,package,yes=False):
    kind,op=route.split()
    confirm(yes)
    name(package)
    if op=="enable":
        information(kind+" test",package)
        if kind=="tool" and permission("permission inspect",package)["denied"]:
            raise ValueError("Agent policy denies this tool")
    manage("status")
    return api("capabilities/"+("add" if op=="enable" else "remove"),{'type':kind,'name':package})


def inactive(kind,key):
    manage("status")
    manifest=inspect(child(shared(kind),key),kind)
    if manifest['name'] != key:
        raise ValueError("Keep aliased packages installed until manually reconciled")
    if any(cap["name"]==key and cap["isActive"] for cap in api("capabilities")[kind+"s"]):
        raise ValueError("Disable this package first")


@command(routes("install","update"), "Install a trusted local package directory. Updating an inactive package archives its old files")
def install(route,folder,yes=False):
    confirm(yes)
    kind,op=route.split()
    source=Path(folder).resolve(strict=True)
    if any(p.is_symlink() or getattr(p,'is_junction',lambda:False)() for p in source.rglob('*')):
        raise ValueError("Linked files are not supported")
    key=inspect(source,kind)['name']
    root=shared(kind)
    target=child(root,key)
    if source==root or source in root.parents or target==source or target in source.parents:
        raise ValueError("Choose a separate source folder")
    if op=='install' and target.exists():
        raise ValueError("Already installed")
    if op=='update':
        inactive(kind,key)
    with tempfile.TemporaryDirectory(dir=root) as staging:
        stage=Path(staging)/key
        shutil.copytree(source,stage)
        entry=inspect(stage,kind)['entry']
        subprocess.run(["node","--check",str(stage/entry)],check=True)
        saved=archive(target,True) if op=='update' else {}
        try:
            stage.rename(target)
        except Exception:
            if saved:
                Path(saved['archived']).rename(target)
            raise
    return dict(installed=key,**saved)


@command(routes("remove"), "Archive an inactive package with --yes")
def remove(route,package,yes=False):
    confirm(yes)
    kind=route.split()[0]
    path=child(shared(kind),package)
    inactive(kind,package)
    return archive(path,yes)


@command(routes("create"), "Scaffold a new standalone source directory outside the shared runtime")
def create(route,package,folder):
    kind=route.split()[0]
    name(package)
    if not re.fullmatch("[a-zA-Z0-9_-]+",package):
        raise ValueError("Use letters, digits, underscores and hyphens")
    path=Path(folder).resolve()
    if any(path.is_relative_to(shared(k)) for k in ['tool','plugin','skill']):
        raise ValueError("Choose a separate development folder")
    path.mkdir(exist_ok=False)
    meta=dict(name=package,version="1.0.0",description="Local "+kind,entry="index.js",permissions=[])
    body="async execute(value) { return value; }"
    if kind=='tool':
        meta["actions"]=["echo"]
        body="actions: { async echo(value) { return JSON.stringify(value); } }"
    if kind=='plugin':
        body="async initialize() {}, async shutdown() {}"
    write(path/(kind+'.json'),meta)
    write(path/"package.json",{"type":"module","private":True})
    (path/"index.js").write_text("export default { ..."+json.dumps(meta)+", "+body+" };\n",encoding="utf8")
    return inspect(path,kind)


@command("tool run", "Invoke SystemTool or WorkspaceList via the active agent without arbitrary filesystem or shell input")
def run(tool):
    return note({"SystemTool":"Show my system specs.", "WorkspaceList":"List files in my workspace."}[tool])


@command("tool logs|tool history", "Show recent dispatch decisions since the tool policy was initialized")
def logs(limit=30):
    log=HOME/"tools.jsonl"
    if not 1<=limit<=500:
        raise ValueError("Expected a limit of 1–500")
    if not log.exists():
        return []
    with log.open('rb') as f:
        f.seek(max(0,log.stat().st_size-128000))
        if f.tell():
            f.readline()
        return [json.loads(row) for row in f.readlines()[-limit:]]


@command("security audit|security verify", "Check local capability manifest structure and current dispatch restrictions")
def audit():
    errors={}
    for kind in ('tool','skill','plugin'):
        for key in listing(kind+" list"):
            try:
                information(kind+" validate",key)
            except Exception as exc:
                errors[kind+'/'+key]=str(exc)
    return dict(policy=policy(),manifestErrors=errors)
