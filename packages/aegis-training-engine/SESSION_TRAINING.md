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

### Local agent

For saved conversations, choose **Local agent** in the same top-right menu.
The selection applies to this tab. The agent sends up to five recent ordinary
exchanges from the active session to the selected model. No cloud fallback is
used. Both the input and reply are saved in the session.

| Chat input | Behavior |
|---|---|
| Remember that my favorite gem is Jade. | Save a fact in this session |
| What is my favourite gem? | Retrieve the most recent value |
| My favorite gem is now Opal. | Update the fact for future questions |
| What do you remember about me? | List recognized notes in this chat |
| How much RAM do I have? | Check total and free RAM with SystemTool |
| Which operating system am I running? | Read the platform code from SystemTool |
| List files in my workspace. | Show up to 100 visible top-level names with WorkspaceList |
| `/remember gem=Jade` | Record a note in this session's chat history |
| `/recall gem` | Read the most recent matching note in this session |
| `/stats` | Run the read-only SystemTool and display its output |
| `/stats platform` | Return an exact field. Also supports cpu, cores and uptime |
| `/stats Which platform am I using?` | Ask the model to interpret the tool output |

AEGIS recognizes common English requests using rules. It reads notes from
user messages in the active chat, including earlier matching statements. A new
value takes precedence. Earlier messages remain in the conversation. Use a
new session to start with no notes.

The runtime independently checks the user's request before calling SystemTool
or WorkspaceList. These routes cannot run shell commands, read file contents
or change files. Tool output and session notes are returned directly. Other
questions go to the selected model and may receive inaccurate answers.

The desktop's standalone `local/gguf` selection also routes recognized natural
requests to the session agent. Other standalone prompts still use the direct
GGUF stream. **Local test** remains a single prompt without tools or memory.
After rebuilding LocalIntent.ts, copy the emitted LocalIntent.js to both
workspace/engines/aegis-agent/dist and apps/desktop/modules. The regression
suite checks that the three copies match.

For an overfit adapter, `aegis training export smol-deaca1711307 --scale 0.3`
merges the existing adapter at reduced strength into a new GGUF. This keeps the
original file and requires no further training. The 30% export from the badge
experiment is `smol-4a615515112f.gguf`. A new export gets its own ID.

Run the opt-in integration comparison from the repository root with the
corresponding files installed in models. This boots isolated agent and memory
engines, uses a temporary API port and checks the stored history after switching
sessions. It reports model answers separately from exact command checks.

```powershell
node --import tsx tests/local-agent.mjs SmolLM2-135M-Instruct smol-deaca1711307.gguf smol-4a615515112f.gguf
```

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
