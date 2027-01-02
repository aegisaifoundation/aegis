# AEGIS command reference

The source CLI lists **377 command paths** in this checkout. Installed versions may differ. Use `aegis commands` in the installation you want to check. Some commands require a model, peer, optional dependency or service.

The [product controls guide](PRIORITIES-1-8.md) covers update channels, rollback, diagnostics, deadlines, background workflows, backups, package review and account roles.

- **Existing** is a command available before the CLI expansion. **New** is a management command added in phases 0–10.
- Use `aegis commands` for the live list, `aegis commands --json` for an inventory and `aegis GROUP --help` to browse a group. Some older Windows builds print a service-registration line before the JSON. In PowerShell use `aegis commands --json | Where-Object { $_.StartsWith('[{') } | ConvertFrom-Json`.
- Replace values in angle brackets and uppercase placeholders. Square brackets mark optional arguments. Quote multi-word values. Most new commands return JSON. Use the individual command with `--help` before a change.
- In the **Source** rows replace `aegis` with `node C:\aegis\apps\aegis-cli\dist\index.js`. The source checkout and installed app have separate models, settings and history. Use the installed command for the running desktop. Do not start a second daemon on the same port.
- Use Python 3.11 or later for management. Set `AEGIS_PYTHON` to a compatible interpreter if necessary. ML operations depend on the packages shown by `aegis training doctor`. Sessions, providers, agent tool execution and profile selection require the running API.

## Project memory, distributed analysis and workflows

In Desktop, open **Control Center → Automations**. Enter a project name, open the project, then save a note or import a file. **Read** shows the full text. **Find sources** searches without a model. **Ask locally** can use Ollama. Private mode and disabling memory turn off the project panel. The standalone CLI and Desktop can use different workspaces. Use the matching CLI for the project.

Try these commands in one workspace.

```powershell
aegis project add atlas "Launch is on June 15." --title Schedule --importance 4
aegis agent chat "Remember in project atlas: Gokul owns the launch checklist."
aegis project list atlas
aegis project search atlas release
aegis agent chat "Ask project atlas: When is the launch?"
aegis project graph atlas
aegis project plan atlas
aegis project analyze atlas
aegis workflow create atlas review --template review --min-docs 2
aegis workflow run atlas review --approve
aegis workflow history atlas
```

### Manage memory

- `aegis project import atlas .\notes.md .\schedule.csv` copies explicitly selected UTF-8 Markdown, CSV and TXT files. Each import accepts up to 50 files, each up to 256 KiB. Projects hold up to 100 entries within a 15 MB serialized limit.
- `aegis project read atlas ENTRY_ID` shows an entry. Use an ID from `project list`.
- `aegis project add atlas "Launch is on July 1." --title Schedule --importance 5 --id ENTRY_ID` replaces it. Importance ranges from 1 to 5.
- `aegis project forget atlas ENTRY_ID` removes the saved copy. The original document stays in place. Any change to entries clears the project's report history.
- `aegis project ask atlas "Who owns the checklist?"` uses local Qwen 2.5 0.5B or SmolLM2 135M if available, with source excerpts. Check the excerpts before relying on a draft. Without a generator, Aegis shows matching evidence. Optional installed Ollama models `nomic-embed-text:latest` or `all-minilm:latest` rerank up to 32 candidates, including opening passages. No models are downloaded automatically.
- CLI and Desktop chat also accept “Search project atlas for launch”, “Summarize project atlas”, “Compare documents in project atlas”, “Show plan for project atlas”, “Analyze project atlas” and “Show workflows in project atlas”. Chat analysis stays local.

Names are case insensitive, start with a letter or digit and allow up to 48 ASCII letters, digits, underscores and hyphens. Only explicit saves enter project memory. Encrypted files live under `.aegis/projects` in the workspace. On Windows the key is under `%LOCALAPPDATA%\.aegis-project-keys` unless `AEGIS_PROJECT_KEYS` overrides the directory. Keep a separate protected backup of the key. Restoring to another workspace path requires matching the key to that path. Encryption does not protect against processes with access to your user account. Avoid typing sensitive notes into shell history.

### Share analysis with trusted computers

Start discovery on each computer using `aegis runtime find node`, pair them, and keep discovery running. In another terminal run `aegis lan inspect` for connected LAN IDs. Review `aegis project list atlas` and read each eligible entry. Replace REVISION and LAN_ID below with the actual values.

```powershell
aegis project analyze atlas --peers LAN_ID --revision REVISION --approve
aegis project analyze atlas --peers LAN_ID --revision REVISION --approve --drafts
```

Select up to four space-separated IDs. Each assigned worker receives the **full text** of its assigned entries up to 4096 characters including any summary instruction. Workers must approve the requests. The default checks word counts locally against peer results and needs no model. The second example requests unverified summaries from supported worker models. Long entries and declined jobs use local extracts. Local comparison and report assembly stay on the initiating PC. A disconnected target at the initial check requires a new selection.

### Automate local work

```powershell
aegis workflow create atlas digest --steps statistics,compare,summarize --trigger change --auto
aegis workflow create atlas check --template lookup --query launch --trigger interval --minutes 60 --auto
aegis workflow list atlas
aegis workflow tick atlas
aegis workflow watch atlas
```

- `watch` checks every 15 seconds until Ctrl+C. Keep it running for recurring jobs. `tick` checks once. Desktop's **Check schedule** also checks once.
- Triggers are `manual` (default), `change` and `interval`. Templates are `brief`, `review` and `lookup`. Custom steps can include `statistics`, `search` (requires `--query`), `compare` and `summarize`. The scheduler runs only these local steps.
- Without `--auto`, a due workflow waits for `aegis workflow run atlas NAME --approve`. Chat accepts “Run workflow digest in project atlas” for workflows that allow automatic runs.
- Use `aegis workflow pause atlas NAME`, `aegis workflow resume atlas NAME` and `aegis workflow delete atlas NAME` to manage a workflow. Failed local steps back off and pause after three failures.
- `aegis workflow show atlas REPORT_ID` reads a report from `workflow history`. The last 20 reports are retained for the current project revision, up to 120,000 characters each.

## Quick start

```powershell
aegis agent status
aegis agent start
aegis health
aegis system check
aegis agent memory list
aegis agent provider list
aegis model list
aegis training doctor
aegis commands
```

Open [the dashboard](http://127.0.0.1:5001/) or use the URL shown by `aegis agent status`. The CLI override is separate from the top-right dropdown. Commands below write to the active chat. Use a new session for a test and switch back with `aegis agent memory checkout SESSION_ID`.

```powershell
aegis agent memory new
aegis model use smol-4a615515112f.gguf
aegis agent chat "Remember that my favorite gem is Jade."
aegis agent ask "What is my favorite gem?"
aegis agent chat "How much RAM do I have?"
aegis tool run WorkspaceList
aegis agent memory export .\selected-session.json
aegis model use default
```

The installed base is `SmolLM2-135M-Instruct`. The original badge GGUF is `smol-deaca1711307.gguf`. The reduced-strength export is `smol-4a615515112f.gguf`. The latter performed better on the earlier recall check. This is a small test model. The CLI selects a model for subsequent agent chat turns. It does not keep weights resident. A saved profile binds one session to a CLI model selection. It does not run a separate daemon.

## Training one session

Use one JSON file **or** one session ID. The following example uses the synthetic session in this checkout. It writes separate train and evaluation files. Use new file names if they already exist. The six example prompts all have the same answer, so evaluation on these prompts cannot demonstrate broad reasoning ability.

```powershell
Set-Location C:\aegis
aegis training validate tests/badge-session.json
aegis dataset split tests/badge-session.json train-one.json eval-one.json --fraction 0.2
aegis training train --file train-one.json --epochs 10 --lr 0.001 --batch 2 --rank 8 --alpha 16 --threshold 2
aegis training history
aegis model list
```

After a job starts, copy its printed job ID. Use another terminal to check progress or request interruption. Pause and stop take effect at epoch boundaries. Both keep the last checkpoint. Resume creates a new job and requires the same normalized session, settings and prompt pairs. Only newly created jobs have resumable checkpoints. The trainer validates training loss before exporting. Overfitting warnings are heuristics. Run separate evaluation and unrelated control prompts before selecting a new model.

```powershell
aegis training status --job JOB_ID
aegis training logs JOB_ID
aegis training pause JOB_ID
aegis training checkpoint JOB_ID
aegis training resume JOB_ID --file train-one.json
aegis training evaluate MODEL.gguf eval-one.json
aegis training compare SmolLM2-135M-Instruct MODEL.gguf --prompt "What is the capital of France?"
aegis training export JOB_ID --scale 0.3
aegis gguf quantize MODEL.gguf --format Q4_K_M
```

Supported quantization targets are Q4_K_M, Q5_K_M and Q8_0. The converter may choose fallback formats for individual tensors. A merged GGUF is standalone. The desktop LoRA attach command accepts a separate GGUF adapter for the legacy model. Adapter jobs and model files are stored separately. The default base is the pinned SmolLM2-135M-Instruct revision. Only this base supports GGUF export. Use the CLI for the second architecture. The pinned tiny GPT-2 model is a pipeline test with two-dimensional embeddings. Its replies do not demonstrate useful task performance. It trains a LoRA adapter that can be reloaded by job ID. The higher threshold below is only for testing the pipeline.

```powershell
aegis training download --base tiny-gpt2
aegis training validate tests/badge-session.json --base tiny-gpt2
aegis training train --base tiny-gpt2 --file tests/badge-session.json --epochs 2 --rank 2 --threshold 15
aegis training chat --model tiny-gpt2 --prompt "Hello"
aegis training chat --model JOB_ID --prompt "Hello"
```

Use the printed job ID even if it begins with smol-. That prefix is shared for compatibility. Use the same base files when resuming. Set AEGIS_PYTHON to your Python executable with ML dependencies when using the offline installer.

## Windows setup and maintenance

Use the test branch installer on each computer. Stop discovery and close running work first. Start a new PowerShell window after installation. The test installer uses the test branch for application updates. To install a checked local copy instead, place the matching setup.exe.sha256 next to setup.exe. Only use trusted files.

~~~powershell
aegis agent stop
aegis runtime stop
aegis update
aegis agent start
~~~

Use aegis update --check to download and check the installer without running it. Use aegis update --file C:\Downloads\setup.exe for a local file. Supplying a package ID still updates just that package.

Run aegis-uninstall for a preview. After stopping the agent and runtime, aegis-uninstall --purge removes the entire registered app directory including chats, local models, settings, credentials, device identity and backups inside it. Back up anything important outside the directory first. External files and independently installed software such as Ollama remain. Older builds need one installation of this setup before these new commands are available.

## Network devices and natural language

Open Network devices to choose a friendly name. Hostnames stay local until you explicitly share a name. Names are discovery labels, so compare the full ID before approving. Duplicate names require a full LAN ID.

~~~powershell
aegis node name Office-PC
aegis node name --clear
aegis connect Office-PC
aegis task run Office-PC resources --priority high
aegis task events
aegis agent ask "Which computers are connected?"
aegis agent ask "Check the GPU on Office-PC"
aegis agent ask "Show my remote tasks"
~~~

The queue runs one job per device and at most four devices concurrently. Up to eight jobs can be outstanding. High, normal and low priorities apply to waiting jobs. Older tasks of the same priority go first. There are up to 100 local event records per discovery process. The dashboard and terminal also accept requests like “Check my second laptop's RAM” when exactly one other PC is connected. Remote checks still require approval and do not need an AI model.

## Distributed scheduling and live monitoring

Open **Tasks** in Desktop to set priority, delay and start window for a resource check, a word count or a model question. Confirm the target and text. **Outgoing scheduler** controls this PC's dispatch queue. Under **Devices → Custom worker limits**, set the incoming limits on the PC that will do the work.

With discovery active and a paired device, try a short word count. Replace Office-PC with a connected device name or full ID.

~~~powershell
aegis task scheduler pause
aegis task run Office-PC text-stats --text "two words" --priority high --delay 10 --within 120
aegis task status
aegis task scheduler limit --concurrency 2
aegis task scheduler resume
aegis task list
~~~

- The receiving computer still approves the job. The delay is in seconds. The start window counts from the end of the delay, including time paused. Expiry discards queued text before dispatch. An approval or task already underway keeps its existing timeout.
- Omit both timing options for ordinary immediate submission. Delay accepts 0–86400 seconds and the optional window accepts 1–86400. Use `aegis task cancel JOB_ID` to remove a job.
- Each eligible minute promotes a waiting job by one priority level, up to high. Concurrency is 1–4 peers, with one job per peer. Lowering it lets active work finish. Automatic selection considers current load, latency and recent samples at submission. Delayed text remains assigned to that peer.
- Settings and pending text are held for the discovery session. Restarting discovery restores the defaults. Pending text is never automatically replayed after a restart.

### Incoming limits

Run these commands on the worker. The first displays the current settings. The second replaces them with an example budget. The third restores the default settings.

~~~powershell
aegis task worker
aegis task worker --slots 2 --reserve 2048 --cpu 80 --inference off
aegis task worker --slots 1 --reserve 512 --cpu 100 --inference on
~~~

Slots range from 0 (pause incoming work) to 4. Reserve is minimum free RAM in MiB. CPU values from 1 to 99 block new compute jobs at or above that percentage of total system load. The first sample takes about one second. A value of 100 disables CPU sampling for this check. These are admission checks. They do not impose a hard RAM or CPU cap on running processes. Approved monitoring can still run under load if a slot is available. Turning off inference also disables GPU sharing.

### Monitoring

~~~powershell
aegis task run Office-PC monitor
aegis task watch --seconds 5 --count 8
~~~

Approve monitoring on the worker to collect six samples over 30 seconds. Desktop refreshes visible task and device panels every five seconds. **Live resources** shows the CPU trend, memory and disk space, GPU readings when available, and the sample age. The last 12 readings per peer are held in memory for up to 32 peers. Readings at least two minutes old are marked stale and excluded from automatic placement.

`task status` and `task watch` show local snapshots without session names, prompts or answers. Watching does not request new remote samples. Omit `--count` to watch until Ctrl+C. Choose an interval of 1–60 seconds.

For a development test on one PC, run `node --test tests/scheduler-loopback.mjs` from the checkout. It starts two temporary workspaces using `aegis runtime find node --loopback`, checks pairing and approval, then closes both processes. Loopback mode excludes physical LAN discovery and GPU leasing.

## LAN and approved peer tasks

Open Settings → Networking & APIs on both PCs and start discovery, or use the terminal instructions in [the LAN guide](LAN.md). Confirm the other computer’s ID before accepting. The optional Remember setting must be enabled on each computer. It only permits reconnection. Task approval and engine trust remain independent. The dashboard shows results in the session that requested them. Job history is temporary and the dashboard keeps the latest result per session in tab memory.

~~~powershell
aegis lan inspect
aegis lan remember PEER_ID
aegis task run auto resources
aegis task run PEER_ID text-stats --text "One small test" --session demo
aegis task doctor
aegis task run PEER_ID split --text "What is the capital of France?" --session demo
aegis task list
aegis task cancel JOB_ID
aegis lan forget PEER_ID
~~~

Automatic selection considers outstanding jobs, measured latency and recent approved free RAM readings. Choose a specific peer when sending private text. The text travels to the chosen device for counting. The receiver approves execution and sharing the counts. There is one retry on the same device after a dropped connection, with a fresh approval. Disconnect cancels pending work.

### Split inference preview

Both PCs must run the same updated discovery service. Use a trusted LAN. On each PC install the original F16 model with `ollama pull smollm2:135m`. The inference process reads the local model directly and checks its SHA-256. A different revision or quantization will fail the check. The Ollama server can be offline during generation.

Use **Models → Check this PC** or `aegis task doctor` on both computers. The updated Windows installers include Python, NumPy and llama-cpp-python. For source builds only, use a Python 3.11+ environment with those libraries.

```powershell
aegis task doctor
aegis runtime find node
```

Pair the computers and approve the connection. In **Tasks**, enter one connected device name or full LAN ID and a short prompt. Select **Run split inference**. Check the ID before confirming. The worker must approve each job. Use **Cancel** or `aegis task cancel JOB_ID` to stop. Use `aegis task list` for results. For the CLI, keep discovery open and submit from another terminal belonging to the same installation.

The initiating PC runs blocks 0–7 and 23–29, tokenization and greedy decoding. The worker runs blocks 8–22. Both cache attention state only for that job. Intermediate activations travel in both directions and can reveal prompt or response content. The split request carries no conversation history or tool permissions. It never moves to a different worker automatically. Disconnects and worker timeouts end the job.

This version runs on two CPUs with a 192-token input limit including the chat template, up to 64 generated tokens and a two-minute worker lease. It requires the pinned model on each PC. It does not pool GPU memory or split arbitrary GGUFs. **Ask peer model** still runs the entire prompt remotely.

### GGUF files and GPU pooling

Use a trusted standalone GGUF compatible with llama.cpp b13815. Windows setup bundles the Vulkan backend. Install a Vulkan-capable graphics driver on each participating PC. Models remain local to the initiating PC. Run `aegis gpu devices` to see available IDs and current free memory. An integrated GPU may use system RAM.

```powershell
aegis gpu devices
aegis gpu run "D:\Models\custom.gguf" --devices Vulkan0,Vulkan1 --weights 1,2 --tokens 32 --prompt "The capital of France is"
aegis gpu shard "D:\Models\custom.gguf" "D:\Models\new-shards" --size 1024
```

The shard command writes a new directory and keeps the original. Pass the first numbered shard to `gpu run`. The size in MB is a target. Large individual tensors can exceed it. File sharding is optional. Layer placement happens at load time, using the weights as proportions in device order. Loading can fail when a device lacks sufficient memory. The result shows measured model buffers, excluding KV cache and scratch buffers. Device memory remains separate.

**Desktop** — Open Models → GPU inference. Find GPUs, enter a local GGUF path, device IDs, optional weights and a raw completion prompt. Leave the worker field blank to stay on this PC. This action does not change the default chat model.

**Two computers** — Only share native GPU access with computers you fully control. A peer can send native compute requests and consume GPU memory. The coordinator shares model weights and intermediate data that can reveal prompts or responses. Do not enable sharing on public networks. The worker needs the new runtime and driver and does not need a copy of the GGUF.

1. Start a fresh discovery session on the worker using `aegis runtime find node --gpu-worker Vulkan0` with the worker's device ID. Ordinary discovery leaves GPU sharing off.
2. Start `aegis runtime find node` on the coordinator and pair the devices. Leave discovery running in both windows.
3. In a second terminal on the coordinator, substitute the worker ID and local device ID below. Desktop accepts the full LAN ID in the GPU inference panel.

```powershell
aegis gpu run "D:\Models\custom.gguf" --devices Vulkan1 --peer PEER_ID --weights 2,1 --tokens 32 --prompt "The capital of France is"
```

4. Check the requesting identity on the worker and approve this job. The worker grants exclusive native GPU access for up to five minutes. Disconnect or stop discovery to revoke it. The job uses a loopback RPC server and a TLS relay pinned to the active pairing. Leave RPC ports closed on your firewall.

For source builds set `AEGIS_LLAMA_DIR` to the extracted Windows x64 Vulkan release directory. The installer builders verify dependencies against `installer/inference-lock.json`. Set `AEGIS_RUNTIME_CACHE` to the directory containing those files for offline builds.

### Resource planning, model library and crash recovery

Open **Models → GPU inference → Preview local plan** to check a GGUF before loading. The planner estimates weight and overhead requirements from file sizes, including numbered shards. It considers the current free memory on each adapter and counts integrated graphics against system RAM. The estimate cannot guarantee that a model or its context will fit.

```powershell
aegis gpu plan "D:\Models\custom.gguf" --reserve 1024 --ram-reserve 1536 --max-temp 83
aegis gpu run "D:\Models\custom.gguf" --devices auto --threads 2 --tokens 32 --prompt "The capital of France is"
aegis gpu run "D:\Models\custom.gguf" --devices cpu --prompt "Hello"
aegis gpu run "D:\Models\custom.gguf" --devices Vulkan0 --peer PEER_ID --fallback --prompt "Hello"
```

Auto is local only. It requests automatic layer fitting from llama.cpp and chooses one CPU thread on battery or at the configured NVIDIA temperature threshold. The battery and thermal checks are Windows preflight checks when sensors are available. The memory reserves are placement targets. Explicit Vulkan device lists keep manual placement. With `--fallback`, an unavailable GPU or disconnected peer can trigger one local CPU retry from the beginning. It never selects another peer.

**Models → Model library** accepts trusted standalone GGUF files. Use **Import GGUF** or choose a download. Ollama must be running for a pull. Public Hugging Face GGUF downloads require the full SHA-256 from the publisher. Imported models use content hashes so different versions coexist and identical files share one entry. The active chat override stays unchanged. Choose **Use for inference** and optionally **Compare locally** for two sequential short completions. Compare the responses as well as the runtime and generation speed. Timings vary with caching and power state.

```powershell
aegis library import "D:\Models\custom.gguf"
aegis library list
aegis library pull smollm2:135m
aegis library fetch OWNER/REPOSITORY MODEL.gguf EXPECTED_SHA256
aegis library quantize LIBRARY_FILENAME --format Q4_K_M
```

Quantization accepts an imported floating-point original and writes a new version. Available presets are Q4_K_M, Q5_K_M and Q8_0. The backend can use different formats for individual tensors.

**Settings → Automatic Core recovery** is off by default. When enabled, Desktop checks the agent, memory and API every 30 seconds while idle. After a second missed check it attempts recovery. Repeated failures or a foreign workspace pause retries. Disable it before manually stopping engines in another terminal. Desktop preserves a backup of its previous valid preferences.

Discovery records a bounded journal of pending job IDs, peer IDs, kinds, priorities and start times. No prompts, responses or authorizations are persisted in that journal. After an unexpected discovery exit, restart discovery and reconnect. Open **Tasks → Interrupted tasks** or use the commands below. Retry is restricted to resource checks and monitors on the original peer, with new approval. Resubmit private inputs explicitly.

```powershell
aegis task interrupted
aegis task retry JOB_ID
aegis task dismiss JOB_ID
```

## Backups, updates and permissions

```powershell
aegis backup create --desktop
aegis backup list
aegis backup verify BACKUP_ID
aegis backup schedule --status
aegis backup schedule --at 18:00
aegis config set allowProviderFallback false --dry-run
aegis dashboard verify --source C:\aegis
aegis dashboard sync --source C:\aegis
aegis permission inspect SystemTool
aegis security audit
```

- Configuration changes, imports, restores, removals, runtime restart and tool restrictions may need `--yes`. Dashboard sync and Windows backup scheduling preview by default. Sync copies the frontend assets only. Review the preview before applying it.
- On Windows, use `aegis backup schedule --at 18:00 --yes` to schedule a daily settings and dashboard backup at local time while signed in. Registration requires the default workspace. Check `aegis backup schedule --status` for registration, action match, next run and the Windows result code. A matching action alone does not prove the last backup succeeded. Verify the resulting snapshot. To change the time, remove the matching task with `aegis backup schedule --remove --yes` and register the new time. Existing tasks are never overwritten.
- Settings snapshots include unredacted configuration and existing CLI settings. Protect the backup folder as private. They omit model weights, training data and chats. Back up chats separately. Restore writes only the files present in the snapshot and creates an undo snapshot of existing targets. Restart the affected service to reload its settings.
- The CLI stores management state under `workspace/.aegis/management`. Memory export includes user and assistant text. Compression writes gzip. Import and repair open a new session. Forget suppresses future direct note recall and leaves the conversation intact. Dataset anonymization masks only email and phone-like patterns. Always review files before sharing.
- Lockdown blocks agent tool dispatch, including automatic tools. It does not sandbox external processes or existing plugins. Safe mode also pauses API chat. Recovery uses `aegis agent resume` and `aegis security unlock --yes`. Grant removes a denial and does not install or enable a capability. Only use trusted local packages. Syntax checks do not prove a package safe.
- Windows secret commands require pywin32. They protect values under the current user's Windows account. Secret labels alone do not configure providers. Do not put tokens on the command line.
- `aegis train` is the source-only byte-pair model. `aegis training` manages local LoRA jobs. These are independent.

## Command index

[core](#core) · [agent](#agent) · [backup](#backup) · [config](#config) · [dashboard](#dashboard) · [dataset](#dataset) · [engine](#engine) · [fl](#fl) · [gguf](#gguf) · [gpu](#gpu) · [hardware](#hardware) · [lan](#lan) · [lora](#lora) · [model](#model) · [node](#node) · [permission](#permission) · [plugin](#plugin) · [provider](#provider) · [recovery](#recovery) · [repository](#repository) · [runtime](#runtime) · [secret](#secret) · [security](#security) · [skill](#skill) · [system](#system) · [task](#task) · [tool](#tool) · [train](#train) · [training](#training)

### core

| Command | Availability | Purpose |
|---|---|---|
| `aegis commands [--json]` | New | List this installation’s command paths and usage |
| `aegis connect <nodeId>` | Existing | Request approval from a nearby node |
| `aegis diagnostics` | New | Report installation paths, resource usage and service availability |
| `aegis disconnect <nodeId>` | Existing | Disconnect a LAN peer |
| `aegis doctor` | Existing | Run platform verification checks |
| `aegis health` | New | Report installation paths, resource usage and service availability |
| `aegis infer <nodeId> <prefix>` | Existing | Send a prefix to a connected LAN peer for a next-byte prediction |
| `aegis info <packageId>` | Existing | Show detailed info for an installed package |
| `aegis init` | New | Initialize missing management folders without overwriting current settings |
| `aegis install <packagePathOrId> [--version <ver>] [--repo <repoId>] [--force]` | Existing | Install an AEGIS package |
| `aegis list [--json]` | Existing | List all installed packages |
| `aegis peers` | Existing | List nearby and connected LAN nodes |
| `aegis remove <packageId> [--force]` | Existing | Remove an installed package |
| `aegis repair <packageId>` | Existing | Repair integrity violations of an installed package |
| `aegis rollback <txId>` | Existing | Rollback runtime environment state to transaction backup |
| `aegis setup` | New | Initialize missing management folders without overwriting current settings |
| `aegis status` | New | Report installation paths, resource usage and service availability |
| `aegis troubleshoot` | New | Combine system, capability and ML dependency checks |
| `aegis update [packageId] [--check] [--yes] [--file <path>] [--version <ver>] [--repo <repoId>]` | Existing | Update Windows AEGIS from test, or update a named package |
| `aegis verify <packageId>` | Existing | Verify integrity and signature of an installed package |
| `aegis version` | New | Print the CLI version |

### agent

| Command | Availability | Purpose |
|---|---|---|
| `aegis agent benchmark [--prompt PROMPT]` | New | Send one prompt to the active session using the selected CLI model and time it |
| `aegis agent capability add <type> <name>` | Existing | Add a shared tool, skill, or plugin |
| `aegis agent capability list` | Existing | List capabilities |
| `aegis agent capability remove <type> <name>` | Existing | Remove a shared tool, skill, or plugin |
| `aegis agent chat <message...>` | Existing | Send a message and stream the Agent reply · alias ask |
| `aegis agent clone [--yes] <profile>` | New | Copy the active conversation into a fresh session and profile |
| `aegis agent configure <profile> <model>` | New | Change the CLI model assigned to a named profile |
| `aegis agent create [--model MODEL] <profile>` | New | Bind a new CLI profile to the active session with optional --model |
| `aegis agent delete [--yes] <profile>` | New | Inspect, activate or remove a profile. Deletion keeps the underlying chat |
| `aegis agent export <profile> <file>` | New | Save profile metadata without conversation contents |
| `aegis agent history [--limit LIMIT]` | New | Read the active chat, count roles, validate or extract recent user prompts |
| `aegis agent import <profile> <file>` | New | Register an exported profile for an existing local session |
| `aegis agent info [--yes] <profile>` | New | Inspect, activate or remove a profile. Deletion keeps the underlying chat |
| `aegis agent interrupt` | New | Pause or resume new API chat turns, interrupt a turn or inspect executor state |
| `aegis agent list` | New | List local named agent profiles and their sessions |
| `aegis agent logs [--lines LINES]` | New | Read the tail of the most recent local runtime log |
| `aegis agent memory active` | Existing | Show the active session, state and history |
| `aegis agent memory archive [--yes]` | New | Archive the current session through the memory engine |
| `aegis agent memory backup <file>` | New | Write a new JSON chat export or a compressed gzip copy |
| `aegis agent memory checkout <sessionId>` | Existing | Switch to a session |
| `aegis agent memory compress <file>` | New | Write a new JSON chat export or a compressed gzip copy |
| `aegis agent memory delete <sessionId>` | Existing | Move a session to trash |
| `aegis agent memory export <file>` | New | Write a new JSON chat export or a compressed gzip copy |
| `aegis agent memory forget <key>` | New | Recall or suppress a note. Forget leaves earlier transcript entries intact |
| `aegis agent memory fork <session>` | New | Fork session state without copying chat history |
| `aegis agent memory import [--yes] <file>` | New | Create a new active session from JSON or .gz. Repair skips malformed rows |
| `aegis agent memory inspect [--limit LIMIT]` | New | Read the active chat, count roles, validate or extract recent user prompts |
| `aegis agent memory list` | Existing | List sessions |
| `aegis agent memory merge <first> <second> <output>` | New | Combine two exports in a review archive, keeping source sessions separate |
| `aegis agent memory new` | Existing | Create and activate a session |
| `aegis agent memory pin <key> <value>` | New | Record a named fact in the active chat |
| `aegis agent memory recall <key>` | New | Recall or suppress a note. Forget leaves earlier transcript entries intact |
| `aegis agent memory remember <key> <value>` | New | Record a named fact in the active chat |
| `aegis agent memory rename <sessionId> <name...>` | Existing | Rename a session |
| `aegis agent memory repair [--yes] <file>` | New | Create a new active session from JSON or .gz. Repair skips malformed rows |
| `aegis agent memory restore <sessionId>` | Existing | Restore and activate a session from trash |
| `aegis agent memory search [--limit LIMIT] <text>` | New | Find matching messages in the active chat |
| `aegis agent memory stats [--limit LIMIT]` | New | Read the active chat, count roles, validate or extract recent user prompts |
| `aegis agent memory summarize [--limit LIMIT]` | New | Read the active chat, count roles, validate or extract recent user prompts |
| `aegis agent memory trash` | Existing | List sessions in trash |
| `aegis agent memory verify [--limit LIMIT]` | New | Read the active chat, count roles, validate or extract recent user prompts |
| `aegis agent models` | Existing | List model directories visible to the API |
| `aegis agent monitor` | New | Pause or resume new API chat turns, interrupt a turn or inspect executor state |
| `aegis agent pause` | New | Pause or resume new API chat turns, interrupt a turn or inspect executor state |
| `aegis agent provider list` | Existing | List providers and the active provider |
| `aegis agent provider use <provider>` | Existing | Switch the active provider |
| `aegis agent reset [--yes]` | New | Open a fresh conversation without erasing previous sessions |
| `aegis agent restart` | Existing | Restart the desktop Agent and its runtime engine |
| `aegis agent resume` | New | Pause or resume new API chat turns, interrupt a turn or inspect executor state |
| `aegis agent select [--yes] <profile>` | New | Inspect, activate or remove a profile. Deletion keeps the underlying chat |
| `aegis agent start [--engine-only]` | Existing | Start the desktop Agent and its runtime engine |
| `aegis agent status` | Existing | Show runtime and Agent status |
| `aegis agent stop` | Existing | Stop the desktop dashboard and the Agent engine |
| `aegis agent test [--prompt PROMPT]` | New | Send one prompt to the active session using the selected CLI model and time it |

### backup

| Command | Availability | Purpose |
|---|---|---|
| `aegis backup create [--desktop]` | New | Snapshot config and CLI settings, optionally including dashboard assets |
| `aegis backup delete [--yes] <id>` | New | Move a selected snapshot to local trash |
| `aegis backup inspect [--yes] <id>` | New | Validate snapshot hashes, restore only with --yes |
| `aegis backup list` | New | List local recovery snapshots |
| `aegis backup restore [--yes] <id>` | New | Validate snapshot hashes, restore only with --yes |
| `aegis backup schedule [--at AT] [--remove] [--yes] [--status]` | New | Preview a daily Windows backup, inspect with --status, register with --yes or remove with --remove --yes |
| `aegis backup verify [--yes] <id>` | New | Validate snapshot hashes, restore only with --yes |

### config

| Command | Availability | Purpose |
|---|---|---|
| `aegis config backup` | New | Inspect redacted settings, validate or create a configuration snapshot |
| `aegis config diff [--yes] <file>` | New | Compare or apply supported scalar settings from a JSON file |
| `aegis config edit [--yes] [--dry-run] <key> <value>` | New | Apply one configuration setting, identical to config set |
| `aegis config export <file>` | New | Export a redacted JSON copy to a new file |
| `aegis config get <key>` | New | Read a redacted top-level configuration value |
| `aegis config import [--yes] <file>` | New | Compare or apply supported scalar settings from a JSON file |
| `aegis config list` | New | Inspect redacted settings, validate or create a configuration snapshot |
| `aegis config reset [--yes] [--dry-run]` | New | Reset provider and safety flags, leaving secrets and engine registrations alone |
| `aegis config restore [--yes] <id>` | New | Validate snapshot hashes, restore only with --yes |
| `aegis config set [--dry-run] [--yes] <key> <value>` | New | Change provider or boolean settings with automatic backup |
| `aegis config validate` | New | Inspect redacted settings, validate or create a configuration snapshot |

### dashboard

| Command | Availability | Purpose |
|---|---|---|
| `aegis dashboard status` | New | Report installation paths, resource usage and service availability |
| `aegis dashboard sync [--source SOURCE] [--yes]` | New | Compare frontend assets to a trusted checkout, sync with --source PATH --yes |
| `aegis dashboard verify [--source SOURCE] [--yes]` | New | Compare frontend assets to a trusted checkout, sync with --source PATH --yes |

### dataset

| Command | Availability | Purpose |
|---|---|---|
| `aegis dataset anonymize <file> <output>` | New | Write a new file. Anonymize masks emails and phone-like strings only |
| `aegis dataset clean <file> <output>` | New | Write a new file. Anonymize masks emails and phone-like strings only |
| `aegis dataset create <file> <dataset>` | New | Normalize one session JSON file as a new named local dataset |
| `aegis dataset deduplicate <file> <output>` | New | Write a new file. Anonymize masks emails and phone-like strings only |
| `aegis dataset delete [--yes] <dataset>` | New | Archive a managed dataset with --yes |
| `aegis dataset export <file> <output>` | New | Write a new file. Anonymize masks emails and phone-like strings only |
| `aegis dataset from-session <session> <dataset>` | New | Prepare the history of exactly one session ID |
| `aegis dataset import <file> <dataset>` | New | Normalize one session JSON file as a new named local dataset |
| `aegis dataset inspect <file>` | New | Report pair counts or preview three pairs |
| `aegis dataset list` | New | List prepared local session files |
| `aegis dataset preview <file>` | New | Report pair counts or preview three pairs |
| `aegis dataset split [--fraction FRACTION] <file> <train> <validation>` | New | Split unique prompts into two new files using a held-out fraction |
| `aegis dataset stats <file>` | New | Report pair counts or preview three pairs |
| `aegis dataset validate [--base BASE] <file>` | New | Check one session against the selected training tokenizer |

### engine

| Command | Availability | Purpose |
|---|---|---|
| `aegis engine disable <engineId>` | Existing | Disable a registered engine package |
| `aegis engine enable <engineId>` | Existing | Enable a registered engine package |
| `aegis engine info <engineId>` | Existing | Display detailed registry metadata for an engine |
| `aegis engine list` | Existing | List all registered engines from the registry |
| `aegis engine ping <nodeId> <engineId>` | Existing | Check an engine on an approved LAN peer |
| `aegis engine reload` | Existing | Hot-reload all registered and enabled engines in the runtime daemon |
| `aegis engine reload-engine <engineId>` | Existing | Hot-reload a single registered engine in the runtime daemon |
| `aegis engine start-engine <engineId>` | Existing | Start a single registered engine in the runtime daemon |
| `aegis engine status` | Existing | Get granular engine statuses from in-memory runtime daemon |
| `aegis engine stop-engine <engineId>` | Existing | Stop a single registered engine in the runtime daemon |

### fl

| Command | Availability | Purpose |
|---|---|---|
| `aegis fl initiate [nodeId]` | Existing | Share local counts with one connected peer and combine models · also accepts FL initiate |

### gguf

| Command | Availability | Purpose |
|---|---|---|
| `aegis gguf activate <model>` | New | Select the CLI agent model without switching the global provider |
| `aegis gguf benchmark [--prompt PROMPT] <model>` | New | Generate a short answer and measure elapsed seconds including load |
| `aegis gguf convert` | New | Convert the installed, verified base to a new F16 GGUF |
| `aegis gguf inspect <model>` | New | Read model metadata without running inference |
| `aegis gguf list` | New | List local model files |
| `aegis gguf load <model>` | New | Test-load a model and select it for CLI agent chat |
| `aegis gguf quantize [--format FORMAT] <model>` | New | Create a separate validated Q4_K_M, Q5_K_M or Q8_0 GGUF |
| `aegis gguf unload` | New | Clear the CLI model override. Local inference exits after each turn |
| `aegis gguf validate <model>` | New | Check base file hashes or load GGUF and report its SHA-256 |

### gpu

| Command | Availability | Purpose |
|---|---|---|
| `aegis gpu benchmark` | New | Time 50 float32 matrix multiplies of size 1024 using PyTorch |
| `aegis gpu diagnose` | New | Probe CPU, NVIDIA GPUs and optional ML dependencies |
| `aegis gpu list` | New | Probe CPU, NVIDIA GPUs and optional ML dependencies |
| `aegis gpu memory` | New | Probe CPU, NVIDIA GPUs and optional ML dependencies |
| `aegis gpu monitor [--samples SAMPLES] [--seconds SECONDS]` | New | Sample NVIDIA GPU metrics for a bounded interval |
| `aegis gpu select <device>` | New | Select a GPU index, cpu, or auto for future local SmolLM2 PyTorch runs |
| `aegis gpu status` | New | Probe CPU, NVIDIA GPUs and optional ML dependencies |

### hardware

| Command | Availability | Purpose |
|---|---|---|
| `aegis hardware benchmark` | New | Time 50 float32 matrix multiplies of size 1024 using PyTorch |
| `aegis hardware compatibility` | New | Probe CPU, NVIDIA GPUs and optional ML dependencies |
| `aegis hardware info` | New | Probe CPU, NVIDIA GPUs and optional ML dependencies |
| `aegis hardware recommend` | New | Probe CPU, NVIDIA GPUs and optional ML dependencies |

### lan

| Command | Availability | Purpose |
|---|---|---|
| `aegis lan answer <request> <decision>` | New | Answer a pending approval with yes or no |
| `aegis lan ask` | New | Read a network question as JSON on stdin |
| `aegis lan forget <nodeId>` | New | Revoke reconnection permission and close this connection |
| `aegis lan inspect` | New | Show device IDs, connection state, approvals and latency |
| `aegis lan remember <nodeId>` | New | Allow automatic reconnection when both sides opt in |

### lora

| Command | Availability | Purpose |
|---|---|---|
| `aegis lora attach [--file FILE]` | New | Control a legacy desktop GGUF adapter, attach with --file NAME |
| `aegis lora compare [--prompt PROMPT] <first> <second>` | New | Compare saved adapter metrics or run one local prompt through both adapters |
| `aegis lora detach [--file FILE]` | New | Control a legacy desktop GGUF adapter, attach with --file NAME |
| `aegis lora export [--scale SCALE] <job>` | New | Merge a saved SmolLM2 adapter to GGUF with optional --scale |
| `aegis lora info <job>` | New | Inspect a saved LoRA adapter |
| `aegis lora list` | New | List saved session adapters and training metrics |
| `aegis lora merge [--scale SCALE] <job>` | New | Merge a saved SmolLM2 adapter to GGUF with optional --scale |
| `aegis lora scale [--scale SCALE] <job>` | New | Merge a saved SmolLM2 adapter to GGUF with optional --scale |

### model

| Command | Availability | Purpose |
|---|---|---|
| `aegis model active` | New | Show the local model override for aegis agent chat |
| `aegis model benchmark [--prompt PROMPT] <model>` | New | Generate a short answer and measure elapsed seconds including load |
| `aegis model compare [--prompt PROMPT] <first> <second>` | New | Ask two local models the same prompt |
| `aegis model convert` | New | Convert the installed, verified base to a new F16 GGUF |
| `aegis model download [--base BASE]` | New | Fetch or verify the pinned SmolLM2 or tiny-gpt2 training base |
| `aegis model import <file>` | New | Copy a trusted compatible SmolLM2 GGUF under a fresh model ID |
| `aegis model info <model>` | New | Read model metadata without running inference |
| `aegis model list` | New | List local model files |
| `aegis model load <model>` | New | Test-load a model and select it for CLI agent chat |
| `aegis model quantize [--format FORMAT] <model>` | New | Create a separate validated Q4_K_M, Q5_K_M or Q8_0 GGUF |
| `aegis model remove [--yes] <model>` | New | Archive an inactive local GGUF with --yes |
| `aegis model rollback` | New | Restore the previous CLI model choice |
| `aegis model search [--query QUERY]` | New | Search the supported local model catalog |
| `aegis model test [--prompt PROMPT] <model>` | New | Generate a short answer and measure elapsed seconds including load |
| `aegis model unload` | New | Clear the CLI model override. Local inference exits after each turn |
| `aegis model update [--yes]` | New | Verify the supported base revision. Repair damaged files with --yes and keep the old directory |
| `aegis model use <model>` | New | Select the CLI agent model without switching the global provider |
| `aegis model verify <model>` | New | Check base file hashes or load GGUF and report its SHA-256 |

### node

| Command | Availability | Purpose |
|---|---|---|
| `aegis node accept <requestId>` | Existing | Accept an incoming connection request by ID |
| `aegis node capabilities <nodeId>` | Existing | Ask a peer for its advertised capabilities |
| `aegis node clear-requests` | Existing | Clear all stored connection requests |
| `aegis node connect <nodeId>` | Existing | Request a direct connection to a node |
| `aegis node list` | Existing | List all registered remote nodes |
| `aegis node name [label] [--clear]` | New | Show local hostname, publish a LAN label or clear with --clear |
| `aegis node register <nodeId> <host> <port>` | Existing | Register details of a remote peer node |
| `aegis node requests` | Existing | List incoming and outgoing connection requests |
| `aegis node resources <nodeId>` | Existing | Ask a peer for logical CPU count and free memory |
| `aegis node send-message <nodeId> <message>` | Existing | Send a chat message to a peer node via AEGIS communication |
| `aegis node trust <nodeId>` | Existing | Mark an approved peer trusted for engine trust checks until disconnect |
| `aegis node unregister <nodeId>` | Existing | Unregister a peer node |
| `aegis node untrust <nodeId>` | Existing | Revoke engine trust for this peer |

### permission

| Command | Availability | Purpose |
|---|---|---|
| `aegis permission grant [--yes] <tool>` | New | Inspect or change an agent tool restriction. Grant removes a denial, without enabling a tool |
| `aegis permission inspect [--yes] <tool>` | New | Inspect or change an agent tool restriction. Grant removes a denial, without enabling a tool |
| `aegis permission list` | New | Show the workspace agent tool policy |
| `aegis permission reset [--yes]` | New | Block all agent tool dispatch, lift lockdown or clear rules, with --yes |
| `aegis permission revoke [--yes] <tool>` | New | Inspect or change an agent tool restriction. Grant removes a denial, without enabling a tool |

### plugin

| Command | Availability | Purpose |
|---|---|---|
| `aegis plugin create <package> <folder>` | New | Scaffold a new standalone source directory outside the shared runtime |
| `aegis plugin disable [--yes] <package>` | New | Change the running capability and its autoload entry after explicit confirmation |
| `aegis plugin enable [--yes] <package>` | New | Change the running capability and its autoload entry after explicit confirmation |
| `aegis plugin info <package>` | New | Inspect manifest and permissions. Test checks entry syntax without executing package code |
| `aegis plugin install [--yes] <folder>` | New | Install a trusted local package directory. Updating an inactive package archives its old files |
| `aegis plugin list` | New | List local capability packages without executing them |
| `aegis plugin permissions <package>` | New | Inspect manifest and permissions. Test checks entry syntax without executing package code |
| `aegis plugin remove [--yes] <package>` | New | Archive an inactive package with --yes |
| `aegis plugin test <package>` | New | Inspect manifest and permissions. Test checks entry syntax without executing package code |
| `aegis plugin update [--yes] <folder>` | New | Install a trusted local package directory. Updating an inactive package archives its old files |
| `aegis plugin validate <package>` | New | Inspect manifest and permissions. Test checks entry syntax without executing package code |

### provider

| Command | Availability | Purpose |
|---|---|---|
| `aegis provider active` | New | Read configured provider names and active selection from the running agent |
| `aegis provider fallback [--yes] <value>` | New | Change provider fallback using true or false with --yes |
| `aegis provider health` | New | Read configured provider names and active selection from the running agent |
| `aegis provider latency [--prompt PROMPT] [--yes]` | New | Send a test to the active provider in the active chat with --yes, potentially using the network |
| `aegis provider list` | New | Read configured provider names and active selection from the running agent |
| `aegis provider models` | New | Show configured provider model names and local weights without contacting external APIs |
| `aegis provider test [--prompt PROMPT] [--yes]` | New | Send a test to the active provider in the active chat with --yes, potentially using the network |
| `aegis provider use <provider>` | New | Switch the runtime provider using the existing agent API |

### recovery

| Command | Availability | Purpose |
|---|---|---|
| `aegis recovery diagnose` | New | Report installation paths, resource usage and service availability |
| `aegis recovery repair [--yes] <id>` | New | Restore a verified settings snapshot with --yes and an undo backup |
| `aegis recovery restore [--yes] <id>` | New | Validate snapshot hashes, restore only with --yes |
| `aegis recovery safe-mode [--yes]` | New | Enable tool lockdown and pause new API chats. Resume and unlock explicitly |
| `aegis recovery status` | New | List local recovery snapshots |

### repository

| Command | Availability | Purpose |
|---|---|---|
| `aegis repository add <id> <type> <url>` | Existing | Add a new package repository |
| `aegis repository list` | Existing | List configured repositories |
| `aegis repository remove <id>` | Existing | Remove a configured package repository |

### runtime

| Command | Availability | Purpose |
|---|---|---|
| `aegis runtime checkpoint` | New | Snapshot configuration, management settings and dashboard assets |
| `aegis runtime communication` | Existing | Show engine communication status |
| `aegis runtime config` | New | Show redacted runtime configuration |
| `aegis runtime events [--limit LIMIT]` | New | Read recent local runtime and tool-dispatch events as JSON |
| `aegis runtime find node` | Existing | Advertise and accept LAN requests |
| `aegis runtime health` | New | Report installation paths, resource usage and service availability |
| `aegis runtime logs [--lines LINES]` | New | Read the tail of the most recent local runtime log |
| `aegis runtime metrics` | New | Show executor state and local AEGIS processes |
| `aegis runtime monitor` | New | Show executor state and local AEGIS processes |
| `aegis runtime processes` | New | Show executor state and local AEGIS processes |
| `aegis runtime recover [--yes] <id>` | New | Restore a verified settings snapshot with --yes and an undo backup |
| `aegis runtime reload [--yes]` | New | Reload enabled engines in this workspace |
| `aegis runtime restart [--yes]` | New | Gracefully stop and relaunch this workspace runtime |
| `aegis runtime restore [--yes] <id>` | New | Restore a verified settings snapshot with --yes and an undo backup |
| `aegis runtime start` | Existing | Start the runtime service |
| `aegis runtime status` | Existing | Get runtime status |
| `aegis runtime stop` | Existing | Stop the runtime service |

### secret

| Command | Availability | Purpose |
|---|---|---|
| `aegis secret list` | New | List saved DPAPI secret labels only |
| `aegis secret remove [--yes] [--stdin] <key>` | New | Manage Windows user-encrypted values. Read a hidden prompt or --stdin. Rotate and remove require --yes |
| `aegis secret rotate [--yes] [--stdin] <key>` | New | Manage Windows user-encrypted values. Read a hidden prompt or --stdin. Rotate and remove require --yes |
| `aegis secret set [--yes] [--stdin] <key>` | New | Manage Windows user-encrypted values. Read a hidden prompt or --stdin. Rotate and remove require --yes |

### security

| Command | Availability | Purpose |
|---|---|---|
| `aegis security audit` | New | Check local capability manifest structure and current dispatch restrictions |
| `aegis security lockdown [--yes]` | New | Block all agent tool dispatch, lift lockdown or clear rules, with --yes |
| `aegis security permissions` | New | Show the workspace agent tool policy |
| `aegis security policies` | New | Show the workspace agent tool policy |
| `aegis security sandbox` | New | Show local tool boundaries and current workspace |
| `aegis security status` | New | Show the workspace agent tool policy |
| `aegis security unlock [--yes]` | New | Block all agent tool dispatch, lift lockdown or clear rules, with --yes |
| `aegis security verify` | New | Check local capability manifest structure and current dispatch restrictions |

### skill

| Command | Availability | Purpose |
|---|---|---|
| `aegis skill create <package> <folder>` | New | Scaffold a new standalone source directory outside the shared runtime |
| `aegis skill disable [--yes] <package>` | New | Change the running capability and its autoload entry after explicit confirmation |
| `aegis skill enable [--yes] <package>` | New | Change the running capability and its autoload entry after explicit confirmation |
| `aegis skill info <package>` | New | Inspect manifest and permissions. Test checks entry syntax without executing package code |
| `aegis skill install [--yes] <folder>` | New | Install a trusted local package directory. Updating an inactive package archives its old files |
| `aegis skill list` | New | List local capability packages without executing them |
| `aegis skill permissions <package>` | New | Inspect manifest and permissions. Test checks entry syntax without executing package code |
| `aegis skill remove [--yes] <package>` | New | Archive an inactive package with --yes |
| `aegis skill test <package>` | New | Inspect manifest and permissions. Test checks entry syntax without executing package code |
| `aegis skill update [--yes] <folder>` | New | Install a trusted local package directory. Updating an inactive package archives its old files |
| `aegis skill validate <package>` | New | Inspect manifest and permissions. Test checks entry syntax without executing package code |

### system

| Command | Availability | Purpose |
|---|---|---|
| `aegis system check` | New | Combine system, capability and ML dependency checks |
| `aegis system dependencies` | New | Report installation paths, resource usage and service availability |
| `aegis system info` | New | Report installation paths, resource usage and service availability |
| `aegis system resources` | New | Report installation paths, resource usage and service availability |

### task

| Command | Availability | Purpose |
|---|---|---|
| `aegis task cancel <job>` | New | Cancel an outstanding peer task |
| `aegis task events` | New | List recent local task transitions without task content |
| `aegis task list` | New | Show progress and results in this discovery session |
| `aegis task doctor` | New | Check split model integrity and local Python dependencies |
| `aegis task run <peer> <kind> [--text <text>] [--session <id>] [--priority <level>]` | New | Submit resources, monitor, text-stats, generate or split. Split requires an explicit peer. |

### tool

| Command | Availability | Purpose |
|---|---|---|
| `aegis tool create <package> <folder>` | New | Scaffold a new standalone source directory outside the shared runtime |
| `aegis tool disable [--yes] <package>` | New | Change the running capability and its autoload entry after explicit confirmation |
| `aegis tool enable [--yes] <package>` | New | Change the running capability and its autoload entry after explicit confirmation |
| `aegis tool history [--limit LIMIT]` | New | Show recent dispatch decisions since the tool policy was initialized |
| `aegis tool info <package>` | New | Inspect manifest and permissions. Test checks entry syntax without executing package code |
| `aegis tool install [--yes] <folder>` | New | Install a trusted local package directory. Updating an inactive package archives its old files |
| `aegis tool list` | New | List local capability packages without executing them |
| `aegis tool logs [--limit LIMIT]` | New | Show recent dispatch decisions since the tool policy was initialized |
| `aegis tool permissions <package>` | New | Inspect manifest and permissions. Test checks entry syntax without executing package code |
| `aegis tool remove [--yes] <package>` | New | Archive an inactive package with --yes |
| `aegis tool run <tool>` | New | Invoke SystemTool or WorkspaceList via the active agent without arbitrary filesystem or shell input |
| `aegis tool test <package>` | New | Inspect manifest and permissions. Test checks entry syntax without executing package code |
| `aegis tool update [--yes] <folder>` | New | Install a trusted local package directory. Updating an inactive package archives its old files |
| `aegis tool validate <package>` | New | Inspect manifest and permissions. Test checks entry syntax without executing package code |

### train

| Command | Availability | Purpose |
|---|---|---|
| `aegis train predict <prefix> [--federated]` | Existing | Predict the next byte from a prefix |
| `aegis train start [--file <path>]` | Existing | Fit the CPU byte-pair model from a file or agent history |
| `aegis train status [--federated]` | Existing | Show byte-pair model status |

### training

| Command | Availability | Purpose |
|---|---|---|
| `aegis training activate <model>` | New | Select the CLI agent model without switching the global provider |
| `aegis training chat [--model NAME] [--prompt TEXT] [--history]` | Existing | Generate with --model NAME --prompt TEXT |
| `aegis training checkpoint <job>` | New | Read job events, follow state until exit, or inspect its automatic epoch checkpoint |
| `aegis training compare [--prompt PROMPT] <first> <second>` | New | Ask two local models the same prompt |
| `aegis training datasets` | New | List prepared local session files |
| `aegis training delete [--yes] <job>` | New | Archive an inactive job and its adapter. Standalone GGUF files remain available |
| `aegis training doctor` | New | Probe CPU, NVIDIA GPUs and optional ML dependencies |
| `aegis training download [--base BASE]` | New | Fetch or verify the pinned SmolLM2 or tiny-gpt2 training base |
| `aegis training evaluate [--limit LIMIT] <model> <file>` | New | Exact answer match on a selected evaluation file, limited to 20 prompts by default |
| `aegis training export JOB [--scale FACTOR]` | Existing | Merge adapter JOB with optional --scale |
| `aegis training history` | New | List saved session adapters and training metrics |
| `aegis training list` | Existing | List base and exported models |
| `aegis training logs <job>` | New | Read job events, follow state until exit, or inspect its automatic epoch checkpoint |
| `aegis training monitor <job>` | New | Read job events, follow state until exit, or inspect its automatic epoch checkpoint |
| `aegis training pause <job>` | New | Request cooperative interruption after the current epoch |
| `aegis training prepare <file> <dataset>` | New | Normalize one session JSON file as a new named local dataset |
| `aegis training quantize [--format FORMAT] <model>` | New | Create a separate validated Q4_K_M, Q5_K_M or Q8_0 GGUF |
| `aegis training restore [--file FILE] [--session SESSION] <job>` | New | Continue in a new job from the last epoch with the identical --file or --session |
| `aegis training resume [--file FILE] [--session SESSION] <job>` | New | Continue in a new job from the last epoch with the identical --file or --session |
| `aegis training rollback` | New | Restore the previous CLI model choice |
| `aegis training status [--job JOB]` | New | Show one job with --job ID, or all saved job states |
| `aegis training stop <job>` | New | Request cooperative interruption after the current epoch |
| `aegis training train (--file FILE \| --session SESSION) [--base NAME] [--epochs N] [--lr RATE] [--batch N] [--rank N] [--alpha N] [--threshold LOSS]` | Existing | Train on --session ID or --file JSON |
| `aegis training validate [--base BASE] <file>` | New | Check one session against the selected training tokenizer |

## Local agent chat shortcuts

Use these inside Local agent chat. Natural language is also supported. These are separate from terminal commands.

- `/remember gem=Jade` saves a note in this session.
- `/recall gem` retrieves it. `/forget gem` suppresses it in note recall and keeps older transcript messages.
- `/stats` displays system statistics. Append `platform`, `cpu`, `cores` or `uptime` for exact fields.
- `/stats Which platform am I using?` asks the selected model to interpret the result.

## Legacy runtime slash-command manifests

The repository also ships the following command manifests. These require a compatible runtime command shell. They are not registered as terminal subcommands or verified in desktop chat. Check the shell’s /help first. Some historical modules reference the previous core layout.

| Manifest or declared usage | Purpose |
|---|---|
| `/add <tool\|plugin\|skill\|provider> <path>` | Add a tool or plugin capability dynamically, e.g., /add plugin shared/analytics |
| `/archive <session-id> or archive current session.` | Archive a cognitive session to transition its state to ARCHIVED. |
| `/checkout <session-id>` | Switch runtime cognition to another session. |
| `/clear` | Clear the active conversation context and memory. |
| `/create-snapshot <session-id> [history \| sessionMemory \| workingMemory]` | Create a snapshot of session memory files. |
| `/current` | Display active session information, workflows, and memory size metrics. |
| `/delete-session <session-id>` | Soft delete a session by moving it to the trash folder. |
| `/delete-snapshot <session-id> <snapshot-file-name \| all>` | Delete a snapshot file or all snapshots for a session. |
| `/engine info` | Show detailed information about a specific engine. |
| `/engine list` | List all registered engines, their status, version, PID, and uptime. |
| `/engine restart` | Gracefully restart a running engine by ID. |
| `/engine start` | Start a registered engine by ID. |
| `/engine stop` | Stop a running engine by ID. |
| `/exit` | Gracefully shut down the AEGIS runtime. |
| `/fork-session <session-id>` | Fork an existing session context into a new session branch. |
| `/help` | Show available commands |
| `/new` | Create a completely fresh cognitive session context. |
| `/plugins` | List loaded plugins and their states |
| `/provider` | Show available model providers and highlight the active one. |
| `/purge-session <session-id \| all> [--force \| -f \| -y]` | Permanently delete a session from the trash folder with confirmation prompts. |
| `/reload` | Reload a specific command or all registered commands dynamically. |
| `/remove <tool\|plugin\|skill\|provider> <path>` | Remove a tool or plugin capability dynamically, e.g., /remove plugin shared/analytics |
| `/rename-session <session-id> "<display-name>" "<description>"` | Rename a cognitive session by assigning a display name and description. |
| `/resume <session-id>` | Restore an archived or soft-deleted session back to ACTIVE. |
| `/runtime-status` | Inspect AEGIS stabilized runtime status, active session, checkpoint, health, and lock state. |
| `/sessions` | List cognitive sessions with optional filtering and sorting. |
| `/skills` | List loaded skills and their states |
| `/status` | Show runtime status, model configuration, and active services. |
| `/switch <provider-name>` | Switch the active model provider. |
| `/tools` | List active tools |
| `/update <tool\|plugin\|skill\|provider> <path>` | Update a tool or plugin capability dynamically, e.g., /update plugin shared/analytics |
