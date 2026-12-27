"""Local, single-writer job snapshots. Raw exchanges are never copied into checkpoints."""
import hashlib
import json
import time
import os
from uuid import uuid4


def fingerprint(session, pairs):
    return hashlib.sha256(json.dumps([session, pairs], ensure_ascii=False).encode()).hexdigest()


class Job:
    def __init__(self, root, args, session, pairs):
        self.id = "smol-" + uuid4().hex[:12]
        self.dir = root / self.id
        self.dir.mkdir(parents=True, exist_ok=False)
        self.meta = dict(job=self.id, session=session, examples=len(pairs), pid=os.getpid(),
                         fingerprint=fingerprint(session, pairs), epoch=0,
                         settings={key:getattr(args,key) for key in ('epochs','lr','batch','rank','alpha','threshold')})
        if getattr(args, "base", None) and args.base != "SmolLM2-135M-Instruct":
            self.meta["settings"]["base"] = args.base
        self.resume = getattr(args, "resume", None)
        if self.resume:
            self.meta["parent"] = self.resume.name
        self.update("starting")

    def update(self, state, **fields):
        self.meta.update(state=state, updated=time.time(), **fields)
        tmp = self.dir/"status.tmp"
        tmp.write_text(json.dumps(self.meta, indent=2), encoding='utf8')
        tmp.replace(self.dir/"status.json")
        with (self.dir/"events.jsonl").open("a",encoding='utf8') as events:
            events.write(json.dumps(dict(state=state, time=self.meta["updated"], **fields))+"\n")

    def restore(self, model, optimizer):
        if not self.resume:
            return {}
        import torch
        saved = torch.load(self.resume/"checkpoint.pt", map_location="cpu", weights_only=True)
        if saved['fingerprint'] != self.meta['fingerprint'] or saved['settings'] != self.meta['settings']:
            raise ValueError("Selection or training settings differ from the checkpoint")
        params = {k:v for k,v in model.named_parameters() if v.requires_grad}
        if params.keys() != saved['adapter'].keys():
            raise ValueError("Adapter parameters changed")
        with torch.no_grad():
            for key, param in params.items():
                param.copy_(saved["adapter"][key])
        optimizer.load_state_dict(saved["optimizer"])
        torch.set_rng_state(saved["rng"])
        return saved["metrics"]

    def checkpoint(self, model, optimizer, metrics):
        import torch
        snapshot = dict(adapter={k:p.detach().cpu() for k,p in model.named_parameters() if p.requires_grad},
                        optimizer=optimizer.state_dict(), metrics=metrics, rng=torch.get_rng_state(),
                        settings=self.meta["settings"], fingerprint=self.meta["fingerprint"])
        torch.save(snapshot, self.dir/"checkpoint.tmp")
        (self.dir/"checkpoint.tmp").replace(self.dir/"checkpoint.pt")
        self.update("running", **metrics)
        request = self.dir/"request"
        if request.exists():
            action = request.read_text().strip()
            if action in ("pause", "stop"):
                self.update("paused" if action == "pause" else "stopped")
                return True
        return False
