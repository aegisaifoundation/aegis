# AEGIS 1.0.0 Windows LAN test

Install the same updated AEGIS-1.0.0-peers-win-x64.exe separately on each x64 Windows computer. Open a new terminal after installation. The installer includes Node.js and embedded Python. Desktop chat separately needs Ollama and its configured model. Optional PyTorch and transformer libraries are not bundled. To use your own Python environment set AEGIS_PYTHON to its full python.exe path before launching the CLI.

## Dashboard setup

Open Settings → Networking & APIs and start discovery on both PCs. Compare the full IDs, choose Connect on one PC and approve on the other. Leave this pane open for new requests. If discovery is running in a terminal, leave it open. The dashboard stops only discovery it owns.

Choose Remember on both PCs to enable automatic reconnection. This remembers the certificate identity and leaves engine trust session-only. Forget revokes the local permission and closes the connection. Disconnect pauses automatic reconnection for this discovery session. Resume discovery on dashboard startup is optional. After a reboot, start AEGIS to resume discovery. Windows sign-in by itself does not launch the agent.

Request resources for an approved snapshot. Disk free space refers to the workspace volume. GPU readings use the first NVIDIA GPU when the system utility is available. See the [task examples](AEGIS-COMMANDS.md#lan-and-approved-peer-tasks). Both sides enforce their tool policy. Denying SystemTool blocks resource requests and denying TextStats blocks text counts. The new peer jobs are read-only. They do not run shell commands or distribute LLM inference.

## Connect two computers

1. Join the same trusted private IPv4 subnet. On both computers run `aegis runtime find node`. Keep these terminals open. If Windows prompts, allow the bundled node.exe on private networks only.
2. Wait until each terminal shows the other computer's LAN ID. Compare it with the ID displayed on that computer. Discovery lists participants on the subnet without ranking physical distance.
3. On computer A open a second terminal. Run `aegis connect <nodeId>` using B's full lan- ID without angle brackets. B answers yes or no in its discovery terminal within 60 seconds. A waits for acceptance. One request is enough.
4. Check `aegis peers`. Send `aegis node send-message <nodeId> "hello"` in either direction.
5. Use `aegis disconnect <nodeId>` to disconnect. Ctrl+C in discovery ends that session and its connections. The workspace retains its LAN identity. Never copy workspace/lan to another machine.

Discovery uses IPv4 multicast 239.255.98.89 UDP 9889 and an ephemeral TCP port with mutual TLS certificate fingerprints. If the list stays empty check guest Wi-Fi isolation, multicast filtering, VPNs and private firewall settings. Restart discovery after changing networks. No public relay or port forwarding is required. This build uses the second LAN protocol. Upgrade both machines together. Stop the old runtime and close discovery before upgrading.

## Attach the runtime on both computers

Run `aegis runtime start` in a second terminal on each computer. Discovery and runtime can start in either order. Wait for “Runtime attached” and check `aegis runtime communication`. Only connected peers appear to engines. The discovery terminal handles all approvals and must stay open. The basic CLI chat and local model commands also work without a running daemon.

| Command on A | What B can approve |
| --- | --- |
| `aegis engine ping <nodeId> aegis-memory` | Confirm that the named engine is running. No memory content is returned. |
| `aegis node resources <nodeId>` | Share logical CPU count and available RAM. |
| `aegis node capabilities <nodeId>` | List advertised capabilities. The list can be empty. |

Automated engine sends require local confirmation before transmission. An incoming engine request names its source, target and operation. Answering yes lets the target handle that request and return the result. Only one prompt can be active. A busy or silent terminal declines new work. Existing handlers may finish work already approved after a caller times out. Check before repeating a task with side effects.

`aegis node trust <nodeId>` marks the peer trusted for local engine trust checks. Use only for a verified peer. This is optional, applies in one direction, and never skips operation approval. Use `aegis node untrust <nodeId>` to revoke it. Disconnecting clears it. A peer connection gives no general permission to browse files or execute commands.

## Integrate an engine

The runtime supplies an EngineChannel on `context.communication`. Engine code runs locally with the runtime's permissions. Only install engines you trust. A remote engine name is a routing label supplied by the authenticated node. Validate request data inside each handler. During initialization a TypeScript engine can register a narrow operation.

```ts
const channel = context.communication;
if (!channel) throw new Error('Managed runtime required');
const release = channel.handle('text.length', (value, peer) => {
  if (typeof value !== 'string' || value.length > 4096) throw new Error('Invalid text');
  return { length: value.length };
});
```

From another running engine, choose a peer from `channel.peers()` and call `await channel.request(peer, 'my-engine', 'text.length', 'hello')` using the actual target engine ID. Call `release()` to unregister early. Engine shutdown or reload retires the old channel. Use `channel.trusted(peer)` for operations requiring local trust.

The runtime uses `aegis://lan-…` addresses derived from TLS fingerprints. These are session routing addresses. The kernel retains its separate canonical node UUID. Existing distributed intelligence messaging and discovery services use the same approved sessions. Transport frames are bounded to 380,000 bytes including JSON overhead. Large tensor streaming, Internet routing and secure aggregation are outside this release.

Local task handlers stay private. A developer must register a worker using `taskManager.getWorkerRuntime().registerTaskHandler(type, handler)` and opt in with `taskManager.exposeTask(type)` on the distributed intelligence engine. Keep the returned unregister function for shutdown. Expose only bounded operations with validated inputs. Managed remote tasks return a final result and have no remote cancellation or progress stream.

## Train, predict and combine

Use a second terminal on each computer. The following PowerShell example uses disposable text.

```powershell
Set-Content -Encoding ASCII notes.txt 'ababab'
aegis train start --file notes.txt
aegis train status
aegis train predict a
```

Try acac on computer B. Alternatively, `aegis train start` uses user and assistant text from agent memory sessions in the memory folder beside the active workspace. Each run replaces the local model. Input is limited to 16 MiB of UTF-8. There is no whole-disk scan.

* `aegis infer <nodeId> a` sends the prefix to a connected peer. The peer approves returning its local predictions.
* `aegis FL initiate` sends your local model to the only connected peer. With several connections supply one ID as `aegis FL initiate <nodeId>`. The receiver must have trained and must separately agree to return its model. Both save the combined model under workspace/learning.
* `aegis train status --federated` and `aegis train predict a --federated` query the latest combined model. Each round starts from both local models.

This CPU model estimates next-byte probabilities from adjacent UTF-8 byte counts. It does not fine-tune Ollama or run the legacy simulated training engines. Combining counts weights the predictions by the number of examples for each context. Counts can reveal text patterns, particularly for small inputs. Only train on data you can share with the selected peer. A lost connection during the reply can leave the receiver with a newer model. Repeat the round to resynchronize.
