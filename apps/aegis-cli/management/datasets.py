"""Dataset transforms always read exactly one selected chat."""
from argparse import Namespace
import importlib.util
from core import (HOME, Path, archive, child, command, export_json, json, read, re,
                  time, write, uuid4)
import session_training as st
from training_job import fingerprint

DATA = HOME / "datasets"


def prepare(file):
    path = Path(file)
    if not path.is_file():
        path = child(DATA,file)
    return st.load_session(str(path), None)


def dump(session,pairs):
    return {"sessionId":session, "messages":[{"role":role,"content":content} for pair in pairs
            for role,content in zip(("user","assistant"),pair)]}


@command("dataset list|training datasets", "List prepared local session files")
def listing():
    return sorted(p.name for p in DATA.glob("*.json"))


@command("dataset create|dataset import|training prepare", "Normalize one session JSON file as a new named local dataset")
def create(file, dataset):
    DATA.mkdir(parents=True,exist_ok=True)
    session,pairs = prepare(file)
    return export_json(child(DATA,dataset.removesuffix('.json')+'.json'),dump(session,pairs))


@command("dataset from-session", "Prepare the history of exactly one session ID")
def from_session(session, dataset):
    DATA.mkdir(parents=True,exist_ok=True)
    return export_json(child(DATA,dataset.removesuffix('.json')+'.json'), dump(*st.load_session(None,session)))


@command("dataset inspect|dataset stats|dataset preview", "Report pair counts or preview three pairs")
def describe(route, file):
    return stats(route, file)


@command("dataset validate|training validate", "Check one session against the selected training tokenizer")
def stats(route,file,base=st.BASE):
    session,pairs = prepare(file)
    if route.endswith("preview"):
        return dump(session,pairs[:3])
    result = dict(session=session,pairs=len(pairs),duplicates=len(pairs)-len(set(pairs)),
                  distinctAnswers=len(set(a for q,a in pairs)),fingerprint=fingerprint(session,pairs))
    if route.endswith("validate"):
        tokenizer = st.load_tokenizer(base)
        result["base"] = base
        lengths = [len(st.prompt_ids(tokenizer,q))+len(tokenizer.encode(a,add_special_tokens=False))+1 for q,a in pairs]
        if max(lengths)>512:
            raise ValueError("A pair exceeds 512 tokens")
        result["maxTokens"] = max(lengths)
    if len(pairs)>1 and result["distinctAnswers"] == 1:
        result["warning"] = "All replies match. Check for overfitting with independent prompts."
    return result


@command("dataset export|dataset clean|dataset deduplicate|dataset anonymize", "Write a new file. Anonymize masks emails and phone-like strings only")
def transform(route,file,output):
    session,pairs = prepare(file)
    if route.endswith("deduplicate"):
        pairs = list(dict.fromkeys(pairs))
    if route.endswith("anonymize"):
        def mask(text):
            text = re.sub(r"\b[\w.+-]+@[\w.-]+\.\w+", "[email]",text)
            return re.sub(r"(?<!\w)\+?\d[\d ()-]{6,}\d(?!\w)","[phone]",text)
        session = "masked-" + uuid4().hex[:8]
        pairs = [(mask(q),mask(a)) for q,a in pairs]
    return export_json(output,dump(session,pairs))


@command("dataset split", "Split unique prompts into two new files using a held-out fraction")
def split(file,train,validation,fraction=0.2):
    session,pairs = prepare(file)
    keys = list(dict.fromkeys(q.casefold() for q,a in pairs))
    if not 0<fraction<1 or len(keys)<2:
        raise ValueError("Need two distinct prompts and a fraction between zero and one")
    if Path(train).resolve()==Path(validation).resolve() or Path(validation).exists():
        raise ValueError("Choose distinct new files")
    held = set(keys[-max(1,min(len(keys)-1,round(len(keys)*fraction))):])
    return [export_json(path,dump(session,[pair for pair in pairs if (pair[0].casefold() in held)==flag]))
            for path,flag in [(train,False),(validation,True)]]


@command("dataset delete", "Archive a managed dataset with --yes")
def remove(dataset, yes=False):
    return archive(child(DATA,dataset),yes)


@command("training evaluate", "Exact answer match on a selected evaluation file, limited to 20 prompts by default")
def evaluate(model,file,limit=20):
    session,pairs = prepare(file)
    if not 1<=limit<=100:
        raise ValueError("Expected --limit from 1 to 100")
    results = [st.answer(model,q).casefold()==a.strip().casefold() for q,a in pairs[:limit]]
    return dict(session=session,model=model,count=len(results),matches=sum(results),accuracy=sum(results)/len(results))


def run(job):
    if not re.fullmatch(r'smol-[a-f0-9]{12}',job):
        raise ValueError('Invalid job ID')
    return child(st.RUNS, job)


def state(job):
    path = run(job)
    if (path/"status.json").exists():
        return read(path/"status.json")
    return {**read(path/"metrics.json"),"state":"legacy"}


@command("training status", "Show one job with --job ID, or all saved job states")
def status(job=None):
    if job:
        return state(job)
    return [state(p.name) for p in st.RUNS.glob("smol-*") if (p/"status.json").exists() or (p/"metrics.json").exists()]


@command("training logs|training monitor|training checkpoint", "Read job events, follow state until exit, or inspect its automatic epoch checkpoint")
def observe(route,job):
    path = run(job)
    if route.endswith("checkpoint"):
        file = path/"checkpoint.pt"
        return {"path":str(file),"bytes":file.stat().st_size,"epoch":state(job)["epoch"]}
    if route.endswith("logs"):
        if not (path/"events.jsonl").exists():
            return state(job)
        return [json.loads(row) for row in (path/"events.jsonl").read_text().splitlines()]
    previous = None
    while True:
        value = state(job)
        if value['state'] not in ("starting","running","exporting"):
            return value
        if previous != value:
            print(json.dumps(value),flush=True)
            previous = value
        time.sleep(2)


@command("training pause|training stop", "Request cooperative interruption after the current epoch")
def interrupt(route,job):
    path = run(job)
    if state(job)["state"] not in ("running","starting"):
        raise ValueError("Job is not training")
    action = route.split()[1]
    with (path/"request").open("x") as file:
        file.write(action)
    return {"job":job,"requested":action,"effective":"at epoch boundary"}


@command("training resume|training restore", "Continue in a new job from the last epoch with the identical --file or --session")
def resume(job,file=None,session=None):
    if bool(file)==bool(session):
        raise ValueError("Choose exactly one of --file and --session")
    report = state(job)
    if not (run(job)/"checkpoint.pt").is_file():
        raise ValueError("No checkpoint for this job")
    if fingerprint(*st.load_session(file,session)) != report["fingerprint"]:
        raise ValueError("Different training data")
    st.train(Namespace(file=file,session=session,resume=run(job),**report['settings']))


@command("training delete", "Archive an inactive job and its adapter. Standalone GGUF files remain available")
def remove_job(job, yes=False):
    if state(job)['state'] in ("starting","running","exporting"):
        raise ValueError("Cannot archive a running job")
    return archive(run(job),yes)
