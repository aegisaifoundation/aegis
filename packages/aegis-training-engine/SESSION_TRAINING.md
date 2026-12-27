# Train SmolLM2 on one AEGIS session

The local trainer reads one JSON file or one session ID. It runs offline, trains
LoRA on assistant replies and merges the adapter into a standalone F16 GGUF.
It uses the models directory of the AEGIS installation running the command.
Run `node apps/aegis-cli/dist/index.js training list` to check a source checkout.

## Setup

Place the [SmolLM2-135M-Instruct files](https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct/tree/12fd25f77366fa6b3b4b768ec3050bf629380bac)
in `models/SmolLM2-135M-Instruct/`. Include model.safetensors, config.json,
generation_config.json, tokenizer.json, tokenizer_config.json and special_tokens_map.json.
The tested Python 3.11 environment used torch 2.7.1, transformers 5.2,
peft 0.18.1, gguf 0.17.1 and llama-cpp-python 0.3.16. CUDA is optional.

## Dashboard

Open the session you want and export its JSON. Review the contents for sensitive
data. Under Models, open the training tab and choose the file. Start Local Training
uses only the chosen file. The request limit is 2 MiB including JSON settings.
The trainer accepts consecutive user and assistant text pairs up to 512 tokens
each, including chat formatting. Collections and conflicting session IDs fail.

After export, open chat and use the top-right provider menu under Local test.
Base loads the original safetensors. GGUF loads the named merged model.
Each test runs in a fresh process and sends just the current prompt. This skips
agent tools and conversation history and leaves the saved provider unchanged.
Cold starts can take a minute. The reported accuracy is training token accuracy.

## Commands

Run one of the two train commands. Substitute the session ID, job and filename
for your own. The sample JSON contains six exchanges from a single synthetic chat.

```powershell
aegis training list
aegis training train --file tests/badge-session.json --epochs 10 --lr 0.001 --batch 2 --rank 8 --alpha 16 --threshold 2
aegis training train --session SESSION_ID
aegis training chat --model SmolLM2-135M-Instruct --prompt "In one word, what is the color of the AEGIS test badge?"
aegis training chat --model smol-deaca1711307.gguf --prompt "In one word, what is the color of the AEGIS test badge?"
```

The final loss must meet the threshold. Successful runs save the adapter and
metrics under `workspace/.aegis/session-training/JOB` and the GGUF under
`models/JOB.gguf`. If export fails after saving the adapter, retry with
`aegis training export JOB`. Existing GGUF files are preserved.

Run `python -B tests/single-session.test.py` for offline input checks. For a
running local dashboard with a badge model, install playwright-core under
scratch/phase2 and run `node tests/training-browser.mjs smol-deaca1711307.gguf`
with the actual GGUF filename. This sends the same short prompt through each
selector and verifies rejection of an invalid session file.
