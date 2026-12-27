# Windows CLI verification

The [command guide](AEGIS-COMMANDS.md) describes the available commands. The following checks ran on a Windows machine with a separate installation and a development checkout. Keep the two workspaces separate.

| Check | Result and scope |
|---|---|
| Regression suite | 26 projects passed. |
| Command discovery | The previous 296 command paths and all seven new LAN and task commands accepted help. The current installed inventory matches the 303 source commands, including descriptions and arguments. |
| Live queries | 65 of 67 returned successfully on the current workspace. An agent profile name was missing in one invocation and no local byte-pair model existed for the other. Both commands passed with isolated fixtures. |
| Live providers | Ollama streamed the correct answer with qwen2.5:0.5b. The configured NVIDIA endpoint returned HTTP 403. The OpenAI-compatible fixture passed separately. |
| Peer exchange | Two processes on one PC exercised explicit approval, denial, trust, capabilities, inference, model exchange and engine routing. No second physical computer was used. |
| Device dashboard | Two isolated dashboards tested discovery, approval, resource reporting, session detail rendering and disconnect. Discovery restarts, mutual reconnection, revocation, cancellation, refusal and task routing were checked separately. The retry test simulates a dropped connection. |
| Training | One synthetic session, GPU LoRA, pause and resume on both architectures. SmolLM2 exported GGUF. Tiny GPT-2 loaded its saved adapter and generated repetitive output. Its one-epoch smoke run had zero token accuracy. |
| Agent | Both the base and trained GGUF exercised tools, note updates and session isolation. The base guessed blue and the trained model answered Violet for the badge. This checks one learned answer. |
| Windows recovery | The old release installed into an empty folder. An upgrade preserved the config, registry and synthetic workspace file. A temporary scheduled task ran at its daily trigger with result 0. Restore reproduced both original hashes after editing the test config and dashboard. The undo snapshot verified and the test task was removed. |
| Packaging | A separate final clean installation passed inventory, embedded training list, snapshot and backup verification. Optional ML operations use a Python environment with the training dependencies. |

These checks cover selected workflows. A successful help invocation only verifies command dispatch and argument help. The tests do not apply every state-changing command to a live installation.

## Repeatable checks

Run from the checkout in PowerShell. The training and agent tests require the corresponding local model files. LAN testing starts two temporary peers and requires multicast connectivity.

~~~powershell
npm.cmd run verify
python -B tests/single-session.test.py
python -B tests/command-help.py
python -B tests/command-reference.py
node --test tests/lan.test.mjs tests/peer-tasks.mjs
node tests/lan-browser.mjs
python -B tests/training-checkpoint.py
python -B tests/training-checkpoint.py --gpt2
$env:TEST_MANAGEMENT = '1'
node --import tsx tests/local-agent.mjs SmolLM2-135M-Instruct smol-4a615515112f.gguf
$env:AEGIS_TEST_DPAPI = '1'
python -B tests/phase1-management.test.py
~~~

The following opt-in test sends a synthetic arithmetic prompt to NVIDIA and Ollama. It uses the configured NVIDIA credential and may use account quota. Start Ollama first and ensure the test model is available.

~~~powershell
$env:AEGIS_LIVE_PROVIDERS = '1'
node --import tsx tests/live-providers.mjs
~~~
