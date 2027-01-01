"""CPU pipeline for the pinned Ollama SmolLM2 135M F16 GGUF.

The coordinator owns embeddings, blocks 0..7 and 23..29, and greedy decoding.
The approved worker receives only blocks of hidden states. Each process owns its KV cache.
"""
import base64
import hashlib
import json
import os
from pathlib import Path
import sys

import numpy as np

DIGEST = "f535f83ec568d040f88ddc04a199fa6da90923bbb41d4dcaed02caa924d6ef57"
ROOT = Path(os.environ.get("OLLAMA_MODELS") or Path.home() / ".ollama/models")
MODEL = ROOT / "blobs" / ("sha256-" + DIGEST)
WIDTH = 576
CHUNK = 16
MAX_CONTEXT = 256
MAX_NEW = 64


def weights(start, end):
    # Layout is specific to the hash checked before mapping. Only expand owned layers.
    stride = 7082496
    layers = []
    # GGUF tensor names are sorted lexicographically (blk.10 precedes blk.2).
    order = sorted(range(30), key=str)
    for index in range(start, end):
        layer = order.index(index)
        offset = 58408768 + layer * stride
        def take(shape, dtype="<f2"):
            nonlocal offset
            x = np.memmap(MODEL, dtype=dtype, mode="r", offset=offset, shape=shape)
            offset += x.nbytes
            return x.astype(np.float32)
        layers.append((take(576, "<f4"), take((576, 1536)), take((1536, 576)),
                       take((1536, 576)), take(576, "<f4"), take((192, 576)),
                       take((576, 576)), take((576, 576)), take((192, 576))))
        assert offset == 58408768 + (layer + 1) * stride
    return layers


def norm(x, scale):
    return x * scale / np.sqrt((x*x).mean(axis=-1, keepdims=True) + 1e-5)


class Stage:
    def __init__(self, start, end):
        self.layers = weights(start, end)
        self.cache = [None] * len(self.layers)
        self.pos = 0

    def __call__(self, x):
        n = len(x)
        if not 1 <= n <= CHUNK or self.pos+n > MAX_CONTEXT:
            raise ValueError("Context limit")
        positions = np.arange(self.pos, self.pos+n)
        angles = np.outer(positions, 100000.0 ** (-np.arange(32)/32)).astype("f")
        cos, sin = np.cos(angles), np.sin(angles)
        mask = np.arange(self.pos+n) > positions[:, None]

        def rotate(y):
            y = y.reshape(n, -1, 64).transpose(1, 0, 2)
            a, b = y[..., ::2], y[..., 1::2]
            return np.stack((a*cos-b*sin, a*sin+b*cos), axis=-1).reshape(y.shape)

        for i, (att, down, gate, up, ff, wk, wo, wq, wv) in enumerate(self.layers):
            h = norm(x, att)
            q, k = rotate(h @ wq.T), rotate(h @ wk.T)
            v = (h @ wv.T).reshape(n, 3, 64).transpose(1, 0, 2)
            if self.cache[i] is not None:
                pk, pv = self.cache[i]
                k, v = np.concatenate((pk, k), 1), np.concatenate((pv, v), 1)
            self.cache[i] = k, v
            scores = (q @ k.repeat(3, 0).transpose(0, 2, 1)) / 8
            scores[:, mask] = -np.inf
            prob = np.exp(scores - scores.max(axis=-1, keepdims=True))
            z = (prob / prob.sum(axis=-1, keepdims=True)) @ v.repeat(3, 0)
            x = x + z.transpose(1, 0, 2).reshape(n, WIDTH) @ wo.T
            h = norm(x, ff)
            g = h @ gate.T
            x = x + ((g / (1 + np.exp(-np.clip(g, -80, 80)))) * (h @ up.T)) @ down.T
        self.pos += n
        return x


def encode(x):
    return base64.b64encode(x.astype("<f4", copy=False).tobytes()).decode("ascii")


def decode(data):
    x = np.frombuffer(base64.b64decode(data, validate=True), dtype="<f4").reshape(-1, WIDTH)
    if not 1 <= len(x) <= CHUNK or not np.isfinite(x).all() or np.max(np.abs(x)) > 1e5:
        raise ValueError("Invalid activations")
    return x


def emit(**fields):
    print(json.dumps(fields), flush=True)


def coordinate(prompt):
    from llama_cpp import Llama
    tokenizer = Llama(model_path=str(MODEL), vocab_only=True, verbose=False)
    text = ("<|im_start|>system\nYou are a helpful AI assistant named SmolLM, trained by Hugging Face"
            "<|im_end|>\n<|im_start|>user\n" + prompt + "<|im_end|>\n<|im_start|>assistant\n")
    tokens = tokenizer.tokenize(text.encode(), add_bos=False, special=True)
    if len(tokens) > MAX_CONTEXT - MAX_NEW:
        emit(error="prompt")
        return
    embed = np.memmap(MODEL, "<f2", "r", 1785664, (49152, WIDTH)).astype("f")
    scale = np.memmap(MODEL, "<f4", "r", 270883648, (WIDTH,))
    front, tail = Stage(0, 8), Stage(23, 30)
    output = []
    while len(output) < MAX_NEW:
        chunk, tokens = tokens[:CHUNK], tokens[CHUNK:]
        emit(data=encode(front(embed[chunk])))
        hidden = decode(input())
        if len(hidden) != len(chunk):
            raise ValueError("Wrong shape")
        x = tail(hidden)
        if tokens:
            continue
        token = int(np.argmax(embed @ norm(x[-1], scale)))
        if token == 2:
            break
        output.append(token)
        emit(partial=tokenizer.detokenize(output).decode("utf8", "ignore"), count=len(output))
        tokens = [token]
    emit(answer=tokenizer.detokenize(output).decode("utf8", "replace"))


if __name__ == "__main__":
    if not MODEL.is_file() or MODEL.stat().st_size != 270885952:
        emit(error="model")
        sys.exit(1)
    with MODEL.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != DIGEST:
            emit(error="model")
            sys.exit(1)
    if sys.argv[1] == "doctor":
        from llama_cpp import Llama
        emit(ready=True)
    elif sys.argv[1] == "worker":
        middle = Stage(8, 23)
        emit(ready=True)
        for line in sys.stdin:
            emit(data=encode(middle(decode(line.strip()))))
    else:
        coordinate(json.loads(input()))
