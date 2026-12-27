"""Session operations use the running agent. Imports always create a fresh session."""
from collections import Counter
import gzip
from core import (HOME, Path, api, command, confirm, export_json, json, name, read, re,
                  time, uuid4, write)
import models

PROFILES = HOME / 'profiles.json'


def manage(action, **args):
    ticket = uuid4().hex
    request = HOME/'requests'/ticket
    write(request,dict(action=action,**args))
    try:
        if request.stat().st_size > 2097152:
            raise ValueError('Management request exceeds 2 MiB')
        return api('manage',{'ticket':ticket})
    finally:
        request.unlink(missing_ok=True)


def current():
    manage("status")
    data = api('sessions/active')
    if not data.get("activeSessionId"):
        raise ValueError("No active session")
    return data


def messages(data, repair=False):
    if not isinstance(data,dict) or 'sessions' in data:
        raise ValueError("Expected one session")
    rows = data.get("history",data.get("messages"))
    if isinstance(rows,dict):
        rows = rows.get('messages')
    if not isinstance(rows,list):
        raise ValueError("Missing messages")
    result = []
    for msg in rows:
        if not isinstance(msg,dict) or not isinstance(msg.get("content"),str) or not isinstance(msg.get("role"),str):
            if repair:
                continue
            raise ValueError("Invalid history item")
        if msg['role'] in ('user','assistant'):
            result.append(dict(role=msg['role'],content=msg['content']))
    return result


@command("agent memory search", "Find matching messages in the active chat")
def search(text,limit=20):
    if not 1<=limit<=100:
        raise ValueError("Choose a limit from 1 to 100")
    return [m for m in messages(current()) if text.casefold() in m['content'].casefold()][-limit:]


@command("agent memory stats|agent memory verify|agent memory inspect|agent history|agent memory summarize", "Read the active chat, count roles, validate or extract recent user prompts")
def details(route,limit=10):
    data=current()
    rows=messages(data)
    if not 1<=limit<=200:
        raise ValueError("Choose a limit from 1 to 200")
    if route.endswith('history'):
        return rows[-limit:]
    if route.endswith('summarize'):
        return [m['content'][:180] for m in rows if m['role']=='user'][-limit:]
    return dict(session=data['activeSessionId'],roles=Counter(row['role'] for row in rows),
                characters=sum(len(row['content']) for row in rows),valid=True)


@command("agent memory export|agent memory backup|agent memory compress", "Write a new JSON chat export or a compressed gzip copy")
def export(route,file):
    data=current()
    out=dict(sessionId=data['activeSessionId'],messages=messages(data))
    if route.endswith("compress"):
        with gzip.open(file,'xt',encoding='utf8') as f:
            json.dump(out,f)
        return {"saved":file}
    return export_json(file,out)


def load(file):
    path = Path(file)
    with (gzip.open(path,'rb') if path.suffix=='.gz' else path.open('rb')) as f:
        data=f.read(2097153)
    if len(data)>2097152:
        raise ValueError("Maximum chat import is 2 MiB")
    return json.loads(data)


@command("agent memory import|agent memory repair", "Create a new active session from JSON or .gz. Repair skips malformed rows")
def restore(route,file,yes=False):
    rows=messages(load(file),route.endswith('repair'))
    confirm(yes)
    return manage('import',messages=rows)


@command("agent memory merge", "Combine two exports in a review archive, keeping source sessions separate")
def merge(first,second,output):
    data=[load(file) for file in [first,second]]
    for source in data:
        messages(source)
    return export_json(output,{'sessions':data})


@command("agent memory archive", "Archive the current session through the memory engine")
def archive(yes=False):
    confirm(yes)
    return manage("archive")


@command("agent memory fork", "Fork session state without copying chat history")
def fork(session):
    return manage("fork",sessionId=name(session))


def note(message):
    manage('status')
    return api('chat',{'message':message,'sessionModel':'local-actions'},True)


@command("agent memory remember|agent memory pin", "Record a named fact in the active chat")
def remember(key,value):
    if not re.fullmatch(r"[\w.-]{1,64}",key) or not re.fullmatch(r".{1,256}",value):
        raise ValueError("Use a simple key and a single line of up to 256 characters")
    return note(f"/remember {key}={value}")


@command("agent memory recall|agent memory forget", "Recall or suppress a note. Forget leaves earlier transcript entries intact")
def recall(route,key):
    if not re.fullmatch(r"[\w .-]{1,64}",key):
        raise ValueError("Invalid note key")
    if ' ' in key and route.endswith("recall"):
        return note("Recall my "+key)
    return note("/"+route.split()[-1]+" "+key)


@command("agent pause|agent resume|agent interrupt|agent monitor", "Pause or resume new API chat turns, interrupt a turn or inspect executor state")
def control(route):
    paused=HOME/"paused"
    state=manage("interrupt" if route.endswith("interrupt") else "status")
    if route.endswith("pause"):
        paused.touch()
    if route.endswith("resume"):
        paused.unlink(missing_ok=True)
    return {**state, "paused":paused.exists()}


@command("agent list", "List local named agent profiles and their sessions")
def profiles():
    return read(PROFILES,{})


def validate_profile_model(model):
    if model == models.st.GPT2:
        raise ValueError("GPT-2 adapters are available via training chat only")
    if model!='default':
        models.model_path(model)


def add(profile,session,model):
    data=profiles()
    if name(profile) in data:
        raise ValueError("Profile already exists")
    validate_profile_model(model)
    data[profile]=dict(sessionId=session,model=model)
    write(PROFILES,data)
    return data[profile]


@command("agent create", "Bind a new CLI profile to the active session with optional --model")
def create(profile,model="default"):
    return add(profile,current()['activeSessionId'],model)


@command("agent clone", "Copy the active conversation into a fresh session and profile")
def clone(profile,yes=False):
    confirm(yes)
    if name(profile) in profiles():
        raise ValueError("Profile already exists")
    session=manage("import",messages=messages(current()))["sessionId"]
    return add(profile,session,models.active()['active'] or 'default')


@command("agent info|agent select|agent delete", "Inspect, activate or remove a profile. Deletion keeps the underlying chat")
def profile_action(route,profile,yes=False):
    data=profiles()
    chosen=data[name(profile)]
    if route.endswith("delete"):
        confirm(yes)
        del data[profile]
        write(PROFILES,data)
        return {"removed":profile}
    if route.endswith("select"):
        validate_profile_model(chosen['model'])
        manage("status")
        api("sessions/checkout",dict(sessionId=chosen["sessionId"]))
        models.select(chosen["model"])
    return chosen


@command("agent configure", "Change the CLI model assigned to a named profile")
def configure(profile,model):
    validate_profile_model(model)
    data=profiles()
    data[profile]["model"]=model
    write(PROFILES,data)
    return data[profile]


@command("agent export", "Save profile metadata without conversation contents")
def profile_export(profile,file):
    return export_json(file,profiles()[profile])


@command("agent import", "Register an exported profile for an existing local session")
def profile_import(profile,file):
    data=read(Path(file))
    manage("status")
    if not any(s["sessionId"]==data["sessionId"] for s in api("sessions")["sessions"]):
        raise ValueError("Session is not available on this machine")
    return add(profile,data["sessionId"],data["model"])


@command("agent test|agent benchmark", "Send one prompt to the active session using the selected CLI model and time it")
def test(prompt="What platform am I running on?"):
    manage("status")
    model=models.active()['active']
    payload={"message":prompt}
    if model:
        payload['sessionModel']=model
    start=time.monotonic()
    reply=api("chat",payload,True)
    return {"reply":reply,"seconds":round(time.monotonic()-start,3)}
