"""Opt-in GPU or CPU smoke test, using only the synthetic badge session."""
from pathlib import Path
from argparse import Namespace
from tempfile import TemporaryDirectory
import sys
import shutil
import json

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / 'packages/aegis-training-engine/python'))
import session_training as st

with TemporaryDirectory() as folder:
    st.RUNS = Path(folder)/"runs"
    st.MODELS = Path(folder)/"models"
    base = st.GPT2 if "--gpt2" in sys.argv else st.BASE
    shutil.copytree(root/"models"/base,st.MODELS/base)
    original = st.emit
    def pause(**event):
        original(**event)
        if event.get("message","").startswith("Training job "):
            (st.RUNS/event['job']/"request").write_text("pause")
    st.emit = pause
    args = Namespace(file=str(root/'tests/badge-session.json'),session=None,epochs=2,lr=.001,
                     base=base,rank=2 if base==st.GPT2 else 8,alpha=16,batch=2,threshold=100)
    st.train(args)
    saved = next(st.RUNS.iterdir())
    assert json.loads((saved/"status.json").read_text())['state'] == 'paused'
    assert not list(st.MODELS.glob('*.gguf'))
    args.resume = saved
    st.emit = original
    st.train(args)
    report = next(st.RUNS.glob('*/metrics.json'))
    assert json.loads(report.read_text())['epoch'] == 2
    assert json.loads((report.parent/'status.json').read_text())['state'] == 'completed'
    assert json.loads(report.read_text())['base'] == base
    if base == st.GPT2:
        assert not list(st.MODELS.glob('*.gguf'))
        assert st.answer(report.parent.name, "Hello")
        print("GPT-2 pause, restore and adapter inference passed")
    else:
        assert len(list(st.MODELS.glob('*.gguf'))) == 1
        print("Pause, restore and GGUF export passed")
