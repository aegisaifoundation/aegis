import argparse
from contextlib import closing
import json
import math
import os
from pathlib import Path
import re
import sys
import uuid

ROOT = Path(__file__).resolve().parents[3]
MODELS = ROOT / "models"
BASE = "SmolLM2-135M-Instruct"
GPT2 = "tiny-gpt2"
WORKSPACE = Path(os.environ.get("AEGIS_WORKSPACE_ROOT", ROOT / "workspace")).resolve()
RUNS = WORKSPACE / ".aegis" / "session-training"
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_PROGRESS_BARS"] = "1"


def emit(**event):
    print(json.dumps(event), flush=True)


def pairs_from_session(data):
    """Accept one exported chat or one raw AEGIS history, never a session collection."""
    if not isinstance(data, dict) or "sessions" in data:
        raise ValueError("Select a single AEGIS session JSON file.")
    history = data.get("history", data)
    messages = history.get("messages") if isinstance(history, dict) else history
    if not isinstance(messages, list):
        raise ValueError("Expected history or messages from one session.")
    ids = set()
    for entry in [data, history, data.get("metadata"), *messages]:
        if isinstance(entry, dict):
            for key in ("sessionId", "activeSessionId"):
                if entry.get(key):
                    ids.add(str(entry[key]))
    if len(ids) > 1:
        raise ValueError("Multiple session IDs are not permitted.")
    pairs = []
    pending = None
    for m in messages:
        if not isinstance(m, dict) or not isinstance(m.get("content"), str):
            raise ValueError("Invalid message in session.")
        text = m["content"].strip()
        if m.get("role") == "assistant" and pending and text and "<tool>" not in text:
            pairs.append((pending, text))
        pending = text if m.get("role") == "user" else None
    if not pairs:
        raise ValueError("No consecutive user and assistant pairs in the selected session.")
    return next(iter(ids), "single-file"), pairs


def load_session(file, session):
    if session:
        if not re.fullmatch(r"[\w-]+", session):
            raise ValueError("Invalid session ID")
        folder = (WORKSPACE.parent / "memory" / "sessions").resolve()
        file = (folder / session / "history.json").resolve()
        if file.parent.parent != folder or file.parent.name != session:
            raise ValueError("Session is outside the session directory")
    if str(file) == "-":
        data = sys.stdin.buffer.read(2097153)
    else:
        with Path(file).open("rb") as handle:
            data = handle.read(2097153)
    if len(data) > 2097152:
        raise ValueError("Session exceeds the 2 MiB limit")
    name, pairs = pairs_from_session(json.loads(data))
    if session and name not in (session, "single-file"):
        raise ValueError("Session ID does not match the selection")
    return session or name, pairs


def load_tokenizer(base):
    from transformers import AutoTokenizer
    if base not in (BASE, GPT2):
        raise ValueError("Unsupported base model")
    tokenizer = AutoTokenizer.from_pretrained(MODELS / base, local_files_only=True)
    if base == GPT2:
        tokenizer.chat_template = "{% for m in messages %}{{ m['role'] + ': ' + m['content'] + eos_token }}{% endfor %}{% if add_generation_prompt %}{{ 'assistant:' }}{% endif %}"
    return tokenizer


def load_base(base=BASE):
    if base not in (BASE, GPT2):
        raise ValueError("Unsupported base model")
    import torch
    from transformers import AutoModelForCausalLM
    torch.set_num_threads(min(6, os.cpu_count() or 1))
    torch.manual_seed(42)
    pref = WORKSPACE / ".aegis/management/device.json"
    selected = json.loads(pref.read_text(encoding="utf8"))["device"] if pref.exists() else "auto"
    if selected == "auto":
        device = "cuda" if torch.cuda.is_available() else "cpu"
    elif selected == "cpu":
        device = "cpu"
    elif str(selected).isdigit() and int(selected) < torch.cuda.device_count():
        device = "cuda:" + str(selected)
    else:
        raise ValueError("Selected GPU unavailable. Run aegis gpu select auto.")
    path = MODELS / base
    tokenizer = load_tokenizer(base)
    model = AutoModelForCausalLM.from_pretrained(
        path, local_files_only=True, use_safetensors=True, dtype=torch.float32
    ).to(device)
    if base == GPT2:
        if model.config.model_type != "gpt2":
            raise ValueError("Expected GPT-2 weights")
    return model, tokenizer


def prompt_ids(tokenizer, prompt):
    text = tokenizer.apply_chat_template([{"role": "user", "content": prompt}],
                                         tokenize=False, add_generation_prompt=True)
    return tokenizer.encode(text, add_special_tokens=False)


def agent_answer(model, messages):
    if not isinstance(messages, list) or not messages or messages[-1].get("role") != "user":
        raise ValueError("Expected session history ending with a user message")
    if not all(isinstance(m, dict) and m.get("role") in ("user", "assistant")
               and isinstance(m.get("content"), str) for m in messages):
        raise ValueError("Invalid session messages")
    return answer(model, messages[-1]["content"], messages)


def answer(model, prompt, history=None):
    if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 4096:
        raise ValueError("Provide a short, non-empty test prompt")
    messages = history or [{"role": "user", "content": prompt}]
    adapter = RUNS / model if re.fullmatch(r"smol-[a-f0-9]{12}", model) else None
    if adapter or model in (BASE, GPT2):
        import torch
        if adapter:
            from peft import PeftModel
            report = json.loads((adapter / "metrics.json").read_text())
            base, tokenizer = load_base(report["base"])
            base = PeftModel.from_pretrained(base, adapter)
        else:
            base, tokenizer = load_base(model)
        def encode():
            text = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
            return tokenizer.encode(text, add_special_tokens=False)
        ids = encode()
        while len(ids) > 1900 and len(messages) > 1:
            messages = messages[2:] if len(messages) > 2 else messages[-1:]
            ids = encode()
        tokens = torch.tensor([ids], device=base.device)
        if tokens.shape[1] > min(1900, base.config.max_position_embeddings - 64):
            raise ValueError("Prompt too long")
        with torch.inference_mode():
            result = base.eval().generate(tokens, attention_mask=torch.ones_like(tokens),
                                          max_new_tokens=64, do_sample=False, pad_token_id=tokenizer.eos_token_id)
        return tokenizer.decode(result[0, tokens.shape[1]:], skip_special_tokens=True).strip()
    if not re.fullmatch(r"smol-[a-f0-9]{12}\.gguf", model):
        raise ValueError("Invalid session model")
    from llama_cpp import Llama
    with closing(Llama(model_path=str(MODELS / model), n_ctx=2048, n_threads=6, verbose=False)) as llm:
        while len(messages) > 1 and sum(len(llm.tokenize(m["content"].encode())) + 12 for m in messages) > 1800:
            messages = messages[2:] if len(messages) > 2 else messages[-1:]
        response = llm.create_chat_completion(messages=messages,
                                              max_tokens=64, temperature=0, repeat_penalty=1.0)
        return response["choices"][0]["message"]["content"].strip()


def export_gguf(model, output):
    """SmolLM2 uses tied embeddings, split-half RoPE and the SmolLM byte-level tokenizer."""
    import gguf
    import torch
    config = json.loads((MODELS / BASE / "config.json").read_text())
    tokenizer = json.loads((MODELS / BASE / "tokenizer.json").read_text(encoding="utf8"))
    special = json.loads((MODELS / BASE / "tokenizer_config.json").read_text(encoding="utf8"))
    if config["model_type"] != "llama" or not config["tie_word_embeddings"]:
        raise ValueError("Only SmolLM2-135M-Instruct is supported by this exporter")
    writer = gguf.GGUFWriter(output, "llama")
    writer.add_name(output.stem)
    writer.add_file_type(int(gguf.LlamaFileType.MOSTLY_F16))
    writer.add_context_length(config["max_position_embeddings"])
    writer.add_embedding_length(config["hidden_size"])
    writer.add_block_count(config["num_hidden_layers"])
    writer.add_feed_forward_length(config["intermediate_size"])
    writer.add_head_count(config["num_attention_heads"])
    writer.add_head_count_kv(config["num_key_value_heads"])
    writer.add_rope_freq_base(float(config["rope_theta"]))
    writer.add_rope_dimension_count(config["hidden_size"] // config["num_attention_heads"])
    writer.add_layer_norm_rms_eps(config["rms_norm_eps"])
    vocab = tokenizer["model"]["vocab"]
    tokens = sorted(vocab, key=vocab.get)
    kinds = [int(gguf.TokenType.NORMAL)] * len(tokens)
    for item in tokenizer["added_tokens"]:
        kinds[item["id"]] = int(gguf.TokenType.CONTROL if item["special"] else gguf.TokenType.USER_DEFINED)
    writer.add_tokenizer_model("gpt2")
    writer.add_tokenizer_pre("smollm")
    writer.add_token_list(tokens)
    writer.add_token_types(kinds)
    writer.add_token_merges(tokenizer["model"]["merges"])
    writer.add_bos_token_id(config["bos_token_id"])
    writer.add_eos_token_id(config["eos_token_id"])
    writer.add_pad_token_id(config["pad_token_id"])
    writer.add_add_bos_token(False)
    writer.add_chat_template(special["chat_template"])
    mapping = gguf.get_tensor_name_map(gguf.MODEL_ARCH.LLAMA, config["num_hidden_layers"])
    for key, tensor in model.state_dict().items():
        if key == "lm_head.weight":
            continue
        name = mapping.get_name(key, try_suffixes=(".weight",))
        if not name:
            raise ValueError("Unmapped weight " + key)
        if key.endswith(("q_proj.weight", "k_proj.weight")):
            heads = config["num_attention_heads" if "q_proj" in key else "num_key_value_heads"]
            tensor = tensor.reshape(heads, 2, -1, tensor.shape[1]).transpose(1, 2).reshape(tensor.shape)
        dtype = torch.float32 if tensor.ndim == 1 else torch.float16
        writer.add_tensor(name, tensor.detach().to("cpu", dtype=dtype).contiguous().numpy())
    writer.write_header_to_file()
    writer.write_kv_data_to_file()
    writer.write_tensors_to_file()
    writer.close()


def train(args):
    session, pairs = load_session(args.file, args.session)
    if not (1 <= args.epochs <= 100 and 0 < args.lr <= .01 and 1 <= args.batch <= 8 and
            1 <= args.rank <= 64 and 1 <= args.alpha <= 256 and 0 < args.threshold <= 100):
        raise ValueError("Invalid training settings")
    from training_job import Job
    job = Job(RUNS, args, session, pairs)
    emit(job=job.id, message="Training job " + job.id)
    try:
        _fit(args, job, session, pairs)
    except BaseException as error:
        job.update("failed", error=type(error).__name__)
        raise


def _fit(args, run, session, pairs):
    import torch
    from peft import LoraConfig, get_peft_model
    base = getattr(args, "base", BASE)
    model, tokenizer = load_base(base)
    emit(message=f"Training on {len(pairs)} pairs from one session using {model.device}")
    model = get_peft_model(model, LoraConfig(r=args.rank, lora_alpha=args.alpha,
        target_modules=["c_attn"] if base == GPT2 else ["q_proj", "v_proj"], fan_in_fan_out=base == GPT2, task_type="CAUSAL_LM", lora_dropout=0))
    model.config.use_cache = False
    samples = []
    for user, reply in pairs:
        prompt = prompt_ids(tokenizer, user)
        target = tokenizer.encode(reply, add_special_tokens=False) + [tokenizer.eos_token_id]
        if len(prompt) + len(target) > 512:
            raise ValueError("Each training pair must fit in 512 tokens")
        samples.append((prompt + target, [-100] * len(prompt) + target))
    optimizer = torch.optim.AdamW((p for p in model.parameters() if p.requires_grad), lr=args.lr)
    metrics = run.restore(model, optimizer)
    model.train()
    run.update("running", **metrics)
    for epoch in range(metrics.get("epoch", 0) + 1, args.epochs + 1):
        loss_sum = correct = count = 0
        for start in range(0, len(samples), args.batch):
            batch = samples[start:start+args.batch]
            width = max(len(x) for x, _ in batch)
            def pad(rows, value):
                return torch.tensor([row + [value] * (width-len(row)) for row in rows], device=model.device)
            ids = pad([x for x, _ in batch], tokenizer.eos_token_id)
            labels = pad([y for _, y in batch], -100)
            mask = pad([[1]*len(x) for x, _ in batch], 0)
            optimizer.zero_grad(set_to_none=True)
            out = model(input_ids=ids, labels=labels, attention_mask=mask)
            if not math.isfinite(out.loss.item()):
                raise ValueError("Non-finite training loss")
            out.loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            n = (labels != -100).sum().item()
            count += n
            loss_sum += n * out.loss.item()
            correct += (out.logits[:, :-1].detach().argmax(-1) == labels[:, 1:]).sum().item()
        metrics = dict(epoch=epoch, totalEpochs=args.epochs, loss=loss_sum/count, accuracy=correct/count)
        if run.checkpoint(model, optimizer, metrics):
            emit(job=run.id, error="Training " + run.meta["state"] + " after epoch " + str(epoch))
            return
        emit(**metrics)
    if metrics["loss"] > args.threshold:
        raise ValueError("Training loss above the requested threshold. No model published.")
    job = run.id
    directory = run.dir
    model.save_pretrained(directory, safe_serialization=True)
    report = dict(job=job, session=session, examples=len(samples), base=base,
                  settings=run.meta["settings"], **metrics)
    (directory / "metrics.json").write_text(json.dumps(report, indent=2), encoding="utf8")
    if base == GPT2:
        run.update("completed", adapter=job)
        emit(completed=True, job=job, adapter=job, message="Use training chat --model " + job)
        return
    emit(message="Merging LoRA weights and writing GGUF", job=job)
    run.update("exporting")
    publish(model, job)
    run.update("completed", gguf=job + ".gguf")


def publish(model, job):
    target = MODELS / (job + ".gguf")
    temp = MODELS / (job + ".partial")
    if target.exists():
        raise ValueError("GGUF already exists")
    merged = model.eval().merge_and_unload(safe_merge=True)
    export_gguf(merged, temp)
    from llama_cpp import Llama
    with closing(Llama(model_path=str(temp), n_ctx=128, n_threads=4, verbose=False)) as check:
        if check.n_vocab() != merged.config.vocab_size:
            raise ValueError("Invalid exported vocabulary")
    temp.rename(target)
    emit(completed=True, job=job, gguf=target.name)


def cli():
    parser = argparse.ArgumentParser(prog="aegis training")
    commands = parser.add_subparsers(dest="action", required=True)
    train_cmd = commands.add_parser("train", help="Fine-tune one session. SmolLM2 also exports GGUF")
    train_cmd.add_argument("--base", choices=[BASE, GPT2], default=BASE)
    choice = train_cmd.add_mutually_exclusive_group(required=True)
    choice.add_argument("--file", help="One session export JSON, or - for standard input")
    choice.add_argument("--session", help="One local AEGIS session ID")
    for name, kind, default in (("epochs",int,10), ("lr",float,.001), ("batch",int,2),
                                ("rank",int,8), ("alpha",int,16), ("threshold",float,2.0)):
        train_cmd.add_argument("--"+name, type=kind, default=default)
    commands.add_parser("list", help="List local session models")
    ask = commands.add_parser("chat", help="Compare a base model, adapter job ID or exported GGUF")
    ask.add_argument("--model", default=BASE)
    ask.add_argument("--prompt", help="Defaults to standard input")
    ask.add_argument("--history", action="store_true", help="Read agent chat messages as JSON from stdin")
    export = commands.add_parser("export", help="Export a saved session adapter")
    export.add_argument("job")
    export.add_argument("--scale", type=float, default=1.0, help="LoRA strength (0, 1]. Reduced strengths create a separate GGUF")
    args = parser.parse_args()
    if args.action == "train":
        train(args)
    elif args.action == "chat" and args.history:
        emit(answer=agent_answer(args.model, json.load(sys.stdin)))
    elif args.action == "chat":
        emit(answer=answer(args.model, args.prompt or sys.stdin.buffer.read().decode("utf8")))
    elif args.action == "list":
        emit(base=BASE if (MODELS / BASE / "model.safetensors").is_file() else None,
             bases=[name for name in (BASE, GPT2) if (MODELS/name/"model.safetensors").is_file()],
             gguf=sorted(f.name for f in MODELS.glob("smol-*.gguf")))
    elif args.action == "export":
        if not re.fullmatch(r"smol-[a-f0-9]{12}", args.job):
            raise ValueError("Invalid job")
        from peft import PeftModel
        report = json.loads((RUNS / args.job / "metrics.json").read_text())
        if report.get("base", BASE) != BASE:
            raise ValueError("GGUF export requires SmolLM2. Use training chat --model JOB_ID for GPT-2 adapters.")
        model, _ = load_base()
        from peft.tuners.lora import LoraLayer
        if not 0 < args.scale <= 1:
            raise ValueError("Scale must be greater than 0 and at most 1")
        adapter = PeftModel.from_pretrained(model, RUNS / args.job)
        job = args.job
        if args.scale != 1:
            for layer in adapter.modules():
                if isinstance(layer, LoraLayer):
                    layer.set_scale("default", args.scale)
            job = "smol-" + uuid.uuid4().hex[:12]
            emit(source=args.job, scale=args.scale, job=job)
        publish(adapter, job)
