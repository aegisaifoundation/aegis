# AEGIS operator guide

Use the same command name for runtime, engine, node, and package operations. Start with the daemon, verify that two nodes can exchange a message, then run local LoRA training with an explicit model and dataset.

The Windows lifecycle audit used Node 24.13.0. The four-node learning simulation passed 28 checks. Real model training and learning across two physical hosts remain unverified in this checkout. [Validation report](audit/FINAL_SYSTEM_VALIDATION.md)

## 1. Install the Windows command on PATH

The CLI entry point is `C:\aegis\apps\aegis-cli\dist\index.js`. If `node_modules` is missing, run `npm.cmd install` from `C:\aegis` first. If the CLI build is missing, build it with `npm.cmd run build --workspace=aegis-cli`.

Run this PowerShell block once. It installs a Windows command launcher under your own account, adds its directory to your user PATH, and updates the current shell so you can try it immediately.

```powershell
$repo = 'C:\aegis'
$cli = Join-Path $repo 'apps\aegis-cli\dist\index.js'
if (-not (Test-Path -LiteralPath $cli -PathType Leaf)) {
    throw "Build the AEGIS CLI first. Missing entry point $cli"
}

$bin = Join-Path $env:LOCALAPPDATA 'AEGIS\bin'
New-Item -ItemType Directory -Force -Path $bin | Out-Null

@"
@echo off
node "$cli" %*
exit /b %errorlevel%
"@ | Set-Content -LiteralPath (Join-Path $bin 'aegis.cmd') -Encoding ascii

$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
$entries = @($userPath -split ';' | Where-Object { $_ })
if ($entries -notcontains $bin) {
    [Environment]::SetEnvironmentVariable('Path', ((@($bin) + $entries) -join ';'), 'User')
}
$env:Path = "$bin;$env:Path"

Get-Command aegis
aegis --version
aegis --help
```

The launcher works in PowerShell and Command Prompt. Open a new terminal to check the persistent PATH. Use `Get-Command aegis -All` if another command resolves first. If you move the checkout, run this block with the new repository path. Run repository scripts and examples with relative file paths from the repository root.

## 2. Start and inspect the runtime

```powershell
Set-Location C:\aegis
aegis doctor
aegis engine list
```

The registered Windows Distributed Intelligence engine looks for `die-service.exe` under the installed workspace engine. If the package has the binary and the installed copy is missing, stage it before starting:

```powershell
$native = '.\packages\aegis-distributed-intelligence\dist\die-service.exe'
$installed = '.\workspace\engines\distributed-intelligence\dist\die-service.exe'
if ((Test-Path -LiteralPath $native) -and !(Test-Path -LiteralPath $installed)) {
    Copy-Item -LiteralPath $native -Destination $installed
}

aegis runtime start
aegis runtime status
aegis engine status
```

If both native binary paths are missing, build the package binary with the [Windows native build script](../packages/aegis-distributed-intelligence/build.ps1), then stage it. `aegis engine list` reads the registry, while `aegis engine status` queries loaded engines in the running daemon.

```powershell
Get-Content .\workspace\logs\daemon_boot.log -Tail 100
aegis runtime stop
aegis runtime status
```

`aegis runtime stop` acknowledges the shutdown request. Wait for the runtime to become inactive before restarting. [Engine registry](../workspace/registry/engines.json)

## 3. Connect two nodes on a LAN

Start the daemon on each machine from its own checkout. Each machine needs a distinct persistent node identity. Run these checks on both machines:

```powershell
(Get-Content .\.aegis\identity\identity.json -Raw | ConvertFrom-Json).nodeId
Get-Content .\workspace\logs\daemon_boot.log -Tail 200 |
    Select-String 'listening|message port|Canonical Node Identity'
ipconfig
```

The defaults are TCP 9901 for JavaScript peer messaging, TCP 9900 for the native service, and UDP 9888 for LAN discovery. Register the **actual bound message port** from the receiving node. The listener can select another port if the requested port is occupied. Keep peer access on a trusted LAN or VPN. Transport security on an untrusted network has not been verified.

On **node A**, substitute the real ID, address, and message port of node B:

```powershell
$nodeB = 'aegis://REPLACE-WITH-NODE-B-ID'
$hostB = '192.168.1.42'
$portB = 9901
Test-NetConnection $hostB -Port $portB
aegis node register $nodeB $hostB $portB
aegis node connect $nodeB
```

On **node B**, find and accept A's incoming request:

```powershell
aegis node requests
aegis node accept 'REPLACE-WITH-REQUEST-ID'
aegis node list
```

Then send a message from node A:

```powershell
aegis node send-message $nodeB 'Hello from node A'
```

Check node B's daemon log for receipt. If messaging stops after acceptance, register each peer again with its actual message port. The request and approval handlers advertise the native base port and can overwrite the manual endpoint.

### Standalone peer smoke test

Run these repository scripts in separate consoles to diagnose the transport without starting the full daemon:

```powershell
# Machine A
node --import tsx .\connect_node.ts --node-name Node-A --port 19910 --workspace .\scratch\peer-a

# Machine B
node --import tsx .\connect_node.ts --node-name Node-B --port 19920 --workspace .\scratch\peer-b
```

At the standalone prompt, run `register <id> <ip> <bound-message-port>`, `connect <id>`, `send <id> Hello`, and `list`. Look for `ACTIVE` and for the receiving console to show the message. Use `exit` to stop the standalone node. These prompt commands belong to the [standalone peer tool](../connect_node.ts).

## 4. Train a LoRA adapter locally

Use the Python PEFT trainer when you want to choose the exact model and dataset. It needs `torch`, `transformers`, and `peft`. Provide a complete local Hugging Face causal language model and tokenizer with `q_proj` and `v_proj` modules. The trainer reads JSONL with one `content` string per row. The daemon can stay stopped for this workflow.

```powershell
$model = '.\models\TinyLlama-1.1B'  # Use the actual local model directory
$data = '.\scratch\lora-demo.jsonl'
$out = '.\scratch\lora-demo-adapter'
New-Item -ItemType Directory -Force .\scratch | Out-Null
@'
{"content":"Question: What is a peer node? Answer: A peer node is another runtime that can exchange messages."}
{"content":"Question: How do I check runtime status? Answer: Run aegis runtime status."}
'@ | Set-Content -LiteralPath $data -Encoding ascii

python .\packages\aegis-distributed-learning\python\train.py --model_dir $model --dataset_path $data --output_dir $out --epochs 1 --batch_size 1 --rank 4 --alpha 8 --lr 0.0002
Get-ChildItem -LiteralPath $out
```

The trainer selects CUDA when available and prints the measured loss. Exit code 2 means the validation threshold was exceeded and export stopped. The trainer combines the rows into one tokenized input, so use a small dataset for the first run. [Python PEFT trainer](../packages/aegis-distributed-learning/python/train.py)

### Train through the daemon API

With `aegis-api` and `aegis-distributed-learning` loaded, the HTTP endpoint streams progress. When `aegis-data` is loaded, the route attempts to prepare a dataset from local session history. Use the direct Python workflow when you need an explicit dataset.

```powershell
$api = 'http://127.0.0.1:3005/api'
Invoke-RestMethod "$api/health"
Invoke-RestMethod "$api/models"

$body = @{
    modelId = 'TinyLlama-1.1B'  # Choose a directory returned by /api/models
    epochs = 1
    batchSize = 1
    rank = 4
    alpha = 8
    learningRate = 0.0002
} | ConvertTo-Json -Compress
$body | curl.exe -N -H 'Content-Type: application/json' --data-binary '@-' "$api/train"
```

Look for `progress`, `completed`, or `error`. Python adapter files go under `workspace\lora\lora-<modelId>-adapter`. The TypeScript PyTorch wrapper returns placeholder summary metrics and weight arrays. Use the Python loss and PEFT files to confirm real training. The separate `aegis-training-engine` exposes in-process job methods such as `CreateTrainingJob`, `TrainingStatus`, `TrainingMetrics`, `CancelTraining`, and `ExportLoRA`. [HTTP training route](../packages/aegis-api/src/ApiServer.ts) · [Training engine API](../workspace/engines/aegis-training-engine/src/adapter/TrainingEngineAdapter.ts)

## 5. Federated and swarm learning

Run the four-node simulation first. It exercises FedAvg, swarm leader selection, and multi-round tracking on one machine.

```powershell
node .\workspace\engines\aegis-distributed-learning\dist\test\simulation\MultiNodeSimulationTest.js
```

For your own simulation code use `new SimulationMode(4)` and `runMultiRound(rounds, 'federated')` or `runMultiRound(rounds, 'swarm')`.

For a connected-node experiment, stop the daemon with `aegis runtime stop` on each machine, then run `node` from the repository root and boot a kernel in each REPL. Leave both REPLs open. From a second console on each machine, use the `aegis node` workflow above to connect the peers.

```javascript
const { Bootloader, serviceRegistry } = await import('@aegis/runtime')
const kernel = await Bootloader.boot()
kernel.status
```

After both kernels are `ACTIVE` and messaging works, try one workflow at a time:

| Workflow | In-process calls | Current behavior |
| --- | --- | --- |
| Federated prototype | On the coordinator, `await serviceRegistry.get('federated-learning').triggerGlobalModelSync()` | Workers receive a round invitation and send sample deltas. The path lacks a complete coordinator collection and redistribution loop. |
| Swarm prototype | Get `serviceRegistry.get('swarm-learning')` on the participating nodes. Run `triggerLeaderElection()` and check `health()`. Once nodes agree on a leader, call `startSwarmRound()`. | Uses sample weights. The aggregate event emitted by the leader differs from the message name its peers receive. |
| Distributed learning orchestrator | Get `serviceRegistry.get('distributed-learning')` and call `startRound('federated')` or `startRound('swarm')`. Use `stopRound()` for the active round. | Uses a separate strategy and round manager. Model convergence across physical machines remains unverified. |

Keep live trials on synthetic data. Run `await kernel.shutdown()` and then `.exit` in each REPL when finished. [Federated engine](../workspace/engines/aegis-federated-learning/src/FederatedLearningEngine.ts) · [Swarm engine](../workspace/engines/aegis-swarm-learning/src/SwarmLearningEngine.ts)

## 6. Runtime, engine, node, and package command reference

| Operation | Commands |
| --- | --- |
| Runtime lifecycle | `aegis runtime start`, `aegis runtime status`, `aegis runtime stop` |
| Registry and loaded engines | `aegis engine list`, `aegis engine info <engineId>`, `aegis engine status` |
| Change registry settings | `aegis engine enable <engineId>`, `aegis engine disable <engineId>` |
| Apply current registry | `aegis engine reload` |
| Manage one engine | `aegis engine reload-engine <engineId>`, `aegis engine start-engine <engineId>`, `aegis engine stop-engine <engineId>` |
| Register, connect, or remove a peer | `aegis node register <nodeId> <host> <port>`, `aegis node connect <nodeId>`, `aegis node unregister <nodeId>` |
| Inspect peers and requests | `aegis node list`, `aegis node requests`, `aegis node accept <requestId>`, `aegis node clear-requests` |
| Send a peer message | `aegis node send-message <nodeId> <message>` |
| Inspect packages | `aegis list`, `aegis info <packageId>`, `aegis verify <packageId>` |
| Manage packages | `aegis install <pathOrId>`, `aegis update <packageId>`, `aegis repair <packageId>`, `aegis remove <packageId>`, `aegis rollback <txId>` |
| Manage repositories | `aegis repository list`, `aegis repository add <id> <type> <url>`, `aegis repository remove <id>` |
| Help and diagnostics | `aegis --help`, `aegis engine --help`, `aegis node --help`, `aegis doctor` |

`stop-engine` removes the engine from the running manager. Use `reload-engine` to load it again from the registry. Use `enable` and `disable` for persistence. Check dependent engines before stopping an engine that provides their services. [CLI implementation](../apps/aegis-cli/src/index.ts)

## 7. Agent lifecycle, chat, and memory

`aegis agent start` starts the registered Agent engine, launching the runtime if needed, and runs `apps/desktop/main.py` in the background. Open the dashboard URL it prints, usually [localhost:5001](http://127.0.0.1:5001/). The Agent engine must be enabled in the registry. Chat also needs `aegis-api`, `aegis-memory`, and a working provider. Memory commands remain available while those two engines are running.

The default local provider uses the Ollama model `qwen2.5:0.5b`. If `ollama list` shows that this model is missing, run `ollama pull qwen2.5:0.5b` before testing chat. Automatic provider fallback is disabled in the default runtime configuration.

```powershell
aegis agent start
aegis agent status
aegis agent provider list
aegis agent memory new
aegis agent chat "What is my current session objective?"
aegis agent memory active
aegis agent stop
```

`aegis agent stop` closes the desktop dashboard and stops the Agent engine. The runtime stays up. A reply already in progress can finish. `aegis agent restart` restarts the dashboard and reloads the engine. Use `aegis agent start --engine-only` for CLI chat without the dashboard. `ask` is an alias for `chat`.

| Operation | Commands |
| --- | --- |
| Inspect and create memory sessions | `aegis agent memory list`, `aegis agent memory active`, `aegis agent memory new` |
| Select or rename a session | `aegis agent memory checkout <sessionId>`, `aegis agent memory rename <sessionId> <name>` |
| Move a session to trash or recover it | `aegis agent memory delete <sessionId>`, `aegis agent memory trash`, `aegis agent memory restore <sessionId>` |
| Providers and models | `aegis agent provider list`, `aegis agent provider use <provider>`, `aegis agent models` |
| Shared tools, skills, and plugins | `aegis agent capability list`, `aegis agent capability add <type> <name>`, `aegis agent capability remove <type> <name>` |

Use `aegis agent --help` or `aegis agent memory --help` for the command inventory. Memory operations reuse the session API. Deleting the active session switches to another session first. Restoring a session activates it.

## 8. Installed engines and desktop UI

| Engine IDs | What they provide |
| --- | --- |
| `distributed-intelligence` | Peer discovery, messaging, and distributed execution |
| `aegis-agent`, `aegis-memory`, `aegis-api` | Agent, session memory, and localhost HTTP API |
| `aegis-data`, `aegis-training-engine`, `aegis-distributed-learning` | Dataset preparation, scheduled training jobs, and local LoRA and distributed round orchestration |
| `aegis-federated-learning`, `aegis-swarm-learning` | Prototype peer learning engines |
| `aegis-distributed-inference` | In-process inference services registered as `distributed-inference` and `ai-runtime` |
| `aegis-knowledge-sync`, `aegis-collaboration`, `aegis-collective-intelligence` | Knowledge sync, collaboration and reputation, and collective memory and expertise |
| `aegis-unified-platform`, `aegis-hello-world` | Platform integration and a sample engine |

To run the desktop launcher in the foreground from the repository root, use:

```powershell
python apps/desktop/main.py
```

The dashboard listens on loopback and uses the daemon API on port 3005. GGUF inference in the desktop app uses `llama_cpp` and looks for `models\model.gguf`. Close any dashboard process started through an older launcher before using the CLI-managed dashboard on the same port. [Desktop launcher](../apps/desktop/main.py) · [Terminal UI README](../apps/terminal/README.md)
