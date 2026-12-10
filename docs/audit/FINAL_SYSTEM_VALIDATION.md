# AEGIS system validation

## Release decision

**Experimental for distributed deployment.** The lifecycle follow-up restored six legacy test suites and verified the daemon fixes on Windows. Headless kernel startup and restart, IPC readiness, CLI and IPC shutdown, and partial-start rollback passed. In-process protocol, coordination and state phase suites also passed. Real TCP/LAN communication and distributed recovery remain open. The validated environment was Windows 11 Home x64, Node 24.13.0, npm 11.6.2, Intel Core i5-13420H, 12 logical CPUs and 16 GiB RAM.

## Architecture and engine integration

The headless test exercises the TypeScript kernel entry point with zero registered engines. The launcher regression uses the compiled application and checks a correlated IPC response from the expected workspace. The runtime includes React and Ink dependencies. The native distributed intelligence engine, installed workspace engines and compiled workspace packages introduce paths with different artifacts and test coverage. The manifest graph covers declared package relationships. [System architecture](SYSTEM_ARCHITECTURE.md) · [Manifest dependency graph](dependency-graph.json)

## Boot and recovery

The launcher waits for the bound control channel to return `ACTIVE` for the expected workspace. It detects an already-active daemon on the same endpoint. An engine startup failure returned a nonzero launcher exit, skipped the active announcement and awaited cleanup. A separate daemon process returned an IPC shutdown acknowledgement, awaited the shutdown hook of an initialized engine with auto-start disabled, exited zero, and closed the control endpoint. Cold and warm kernel startup retained the same identity. The native `RuntimeBootAndShutdownTest` passed in the earlier run.

Shutdown uses one kernel cleanup operation from IPC, HTTP, `SIGINT` or `SIGTERM`. It stops IPC admission, waits for in-flight control requests, shuts down initialized engines in reverse initialization order, and flushes the logger. The daemon enforces a 10-second shutdown deadline. Real OS signal delivery and shutdown of the full installed engine set remain unverified. On POSIX the daemon leaves an existing socket path intact, so a socket left behind by a crash can prevent startup until it is cleared. Use `AEGIS_IPC_PATH` to isolate control endpoints when a host runs multiple test workspaces.

## Node lifecycle and peer networking

Canonical identity and the targeted partial-identity test passed. The identity test uses one node with a temporary directory and verifies stable identity across fresh manager instances. The peer networking and unit transport suites hit `EACCES` on loopback. The multiprocess harness launched two children from an isolated working directory and hit the same denial while connecting. The LAN test did not discover its second node, and the reconnect suite could not reconnect. These outcomes leave real communication, topology and recovery acceptance unmet. IPv6, cross-subnet, VPN, NAT, real partitions and physical hosts were not exercised.

## Message protocol and event bus

The Phase 3 suite exercised local routing and simulated remote routing, message TTL and validation, ACK tracking, deduplication and request correlation. Targeted tests cover an unavailable transport and bounded diagnostic state. The successful EventBus run verifies envelope fields, listener removal, sync and async failure isolation, and one dispatch to 1,000 listeners with exact call counts.

The no-ACK send path is best-effort. The ACK path can retry and suppress repeated ingress within the receiver's in-memory deduplication scope. It acknowledges receipt before local handler completion. It gives no durable exactly-once or end-to-end ordered delivery guarantee. Diagnostic state retains the most recently updated 5,000 message IDs. Callers querying older IDs can receive `undefined`. The harness does not establish ordering across retries, restarts or peers. Concurrent recursive dispatch and subscriber backpressure remain unmeasured.

## Distributed task coordination

Phase 4 exercised its simulated coordination path, including capability matching, worker assignment, attempts and task metadata restoration through the state manager. Coordinator tasks and leases use in-memory maps during operation. Worker result handling and fencing require real disconnect and restart validation before making a durability or no-duplicate-side-effects claim. GPU and large task queues, cancellation races, coordinator loss, worker quotas and sustained throughput were not run.

## State consistency and persistence

Phase 5 exercised its in-process state path, including mutation, replication, conflict handling, synchronization and represented restart recovery. Local and node scopes should be treated as local authority. Distributed writes support best-effort replication and a target-ACK option. That option is a delivery requirement and does not establish global linearizability or quorum consensus. The file adapter uses temporary write plus rename. Crash persistence across process termination or storage exhaustion and convergence after real partitions remain unverified.

## Defensive security review

JS TCP uses length-prefixed frames and a 16 MiB receive cap. The connection manager compares the sender ID with the connection's assigned identity. Review the handshake and transport for cryptographic authentication and encryption before exposing them across trust boundaries. Inspect IPC access controls, confirmation of the calling identity, framing and privileged method authorization before deployment. Newly written identity private keys request mode `0600` on platforms supporting Unix permissions. Windows ACL enforcement, existing key permissions, key rotation, secret handling across plugins, dependency advisory status and end-to-end access controls remain unverified.

## Test coverage and integration

**Pre-merge verification on 2026-12-10:** All 44 isolated TypeScript results passed on Windows with host network access, including the five networking cases that failed in the earlier restricted run. The run used `pwsh -NoProfile -File tests/audit/run-regression.ps1 -ReportPath scratch/merge-verification.tap`. These results cover local peer networking and LAN discovery on the test host. Physical multi-host operation and cross-platform deployment remain unverified.

The lifecycle regression reported **34 passed and 5 failed** across 39 TypeScript results. Four failures involved denied TCP loopback connections or subsequent timeouts. The fifth was the LAN peer discovery assertion. The previous complete run reported 21 passes and 11 failures, including six module-load failures. The restored suites now execute nine cases, all passing. The 14-test focused run exited normally without the forced-exit flag. The separate package registry and IPC suite passed, including protocol-version rejection and status. The broad suite still uses the test-runner forced-exit flag. Line coverage was not collected. [Lifecycle regression TAP](lifecycle-regression.tap) · [Focused TAP](lifecycle-targeted.tap) · [Registry and IPC log](engine-registry-ipc.log) · [Machine-readable results](test-results.json)

The earlier source-built native suite passed **15 of 19** cases. `ResourceSyncMultiRuntimeDemo`, `LocalNetworkMultiRuntimeDemo`, `DistributedExecutionLayerTest` and `TcpTransportEchoTest` failed their communication-dependent assertions. The JS loopback denial is consistent with those failures. The native logs do not independently establish the cause for all four cases. The native suite was unchanged in this TypeScript lifecycle follow-up. [Native source build and test log](native-build.log)

## Performance, stress, scalability and resources

The local load harness creates independent message buses and UUID-based factories in one Node process. It dispatches sequentially, verifies the number of deliveries, samples RSS, and reports aggregate latency with percentiles from the last 8,192 operations. Payload strings are reused. Samples exclude socket, serialization, handshake, ACK, task scheduling and disk work. These results characterize in-process dispatch overhead and cannot support physical-node or network throughput targets. No production thresholds were derived from these runs.

The load harness includes a 512 MiB sampled RSS abort limit. There is no verified system-wide bound for memory or queue growth. The thread, socket, handle, CPU pressure and disk saturation matrices were not run. See the machine-readable workload results for exact values.

| In-process buses | Payload | Delivered | Dispatches/s | P95 µs | P99 µs | Peak RSS MiB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 128 B | 100,000 | 866,116 | 1.20 | 3.30 | 57.5 |
| 2 | 128 B | 100,000 | 1,029,677 | 0.50 | 2.10 | 57.6 |
| 5 | 128 B | 100,000 | 810,260 | 1.10 | 10.90 | 57.4 |
| 20 | 128 B | 100,000 | 895,829 | 0.90 | 3.60 | 57.5 |
| 100 | 128 B | 100,000 | 824,392 | 0.60 | 2.60 | 57.2 |
| 5 | 1 MiB | 100,000 | 873,622 | 0.90 | 4.50 | 57.6 |
| 5 | 1 KiB | 358,227,554 | 1,194,091 | 1.20 | 3.90 | 78.0 |

The five-minute run began at 49.6 MiB RSS, peaked at 78.0 MiB and ended at 77.9 MiB. It consumed about 285 CPU seconds and completed with zero delivery-count discrepancies. Other audit work shared the host during parts of this run, so use the results as a stability sample. The native synthetic benchmark also ran. Its reported scheduling latency was below the benchmark timer's usable resolution, so it provides no measurable scheduling latency target.

## Fault injection, recovery and soak

Transport failure regression tests use a synthetic transport that rejects sends. This reliably exercises promise settlement and pending-slot cleanup. Existing recovery tests exercised file corruption and simulated fault paths where indicated by TAP. No multiprocess chaos launcher, percentage-based worker termination experiment or real network partition was validated. The local soak uses in-process delivery. It does not establish full-system stability, task durability or recovery under load. Use the workload harness with `--seconds` for longer local dispatch runs. The requested distributed soak matrix requires an isolated network-capable cluster.

## Deployment and distributed intelligence

The native Windows source build succeeded with the available GCC toolchain. Clean deployment, reproducible dependency install, Linux/macOS, containers and physical peers were not tested. Source contains distributed inference, federation, training, swarm learning and collective intelligence components. Native AIR and DIS execution cases passed within their test fixtures. Those cases do not verify production model artifacts, GPU placement, multi-host inference, adapter integrity, federation privacy or AES accounting.

## API, CLI, and observability

The HTTP API awaits its bind before completing engine startup. Its health route returns 503 until the kernel is `ACTIVE` and during shutdown, and its shutdown route delegates to the kernel after acknowledging the request. The tests exercised a real loopback bind and port collision, and invoked HTTP handlers directly because loopback client connections are restricted. CLI `runtime status` and `runtime stop` passed over an isolated named pipe with the API absent. Other HTTP contracts, application isolation and web and desktop flows remain unverified. Runtime and engine logs were available during tests. Distributed tracing, secret redaction, and consistent operational metrics for queue depth, overload and per-task recovery remain unverified.

## Bug and fix register

| ID | Priority | Finding and outcome |
| --- | --- | --- |
| ID-01 | P1 | Partial identity files led initialization to generate a new ID and overwrite surviving material. A targeted test reproduced the issue against the old build. Initialization now fails on partial data, uses exclusive private-key creation to prevent concurrent overwrite, and writes metadata last. Recovery requires restoring the matching files. |
| MSG-01 | P1 | An ACK rejection could escape after a transport send failed. Request correlation also remained registered after send failure. Both reproduced against the prior build and pass on the updated build. ACK handling observes rejection immediately and waits for each send to finish before retrying. |
| MSG-02 | P2 | The router recorded diagnostic states without a bound. Reproduced by sending 5,001 local messages. Recent diagnostic retention now has a 5,000-ID cap. Pending ACK and request capacities are independent. |
| QA-01 | P1 | Checkout cleanup deleted runtime checkpoints. The MemoryManager test now creates an isolated workspace, and the shared cleanup helper refuses the default checkout workspace. The first run deleted two untracked checkpoints and no copies were found. Tracked files were restored. |
| QA-02 | P2 | The EventBus tests referenced a removed package and the multiprocess child resolved its loader relative to the working directory. The EventBus suite uses current imports and asserts listener counts. Child loader resolution uses the test module. |
| QA-03 | P2 | Repaired six remaining stale test suites using current package paths and a real MemoryEngine fixture scoped to a temporary workspace. Updated projection checks to look for active tasks in `task.md` and kept prompt assertions for objectives and session isolation. All nine cases passed. |
| BOOT-01 | P1 fixed in validated scope | Launcher readiness comes from workspace-checked kernel status over IPC after the bind. A failed engine start exits nonzero. HTTP startup awaits the port bind and health reflects kernel status. |
| BOOT-02 | P1 fixed in validated scope | IPC and HTTP requests use the kernel shutdown path, and startup failures roll back initialized engines. Added signal handlers and a shutdown deadline. Named-pipe cleanup and failure rollback passed with fixture engines. Real OS signal delivery and the full engine set remain open. |
| TRUST-01 | Release gate | Validate cryptographic identity binding, transport security, and authorization of control-plane actions. The review established existing framing and identity comparison only. |

The missing pre-existing files were `runtime/checkpoints/pre-mutation-checkpoint_session_session_1794069217321.json` and `runtime/checkpoints/pre-switch-checkpoint_session_session_1794069217321.json`.

## Readiness rubric

Each score represents the highest evidence tier attained for that category. A score of 0 means no relevant evidence, 25 means implementation review or a basic test with material gaps, 50 means representative automated single-host or simulated validation, 75 requires network-capable multi-process and failure validation, and 100 requires the declared deployment matrix and acceptance gates. A high score cannot offset a release blocker.

| Category | Score | Confidence and coverage |
| --- | ---: | --- |
| Architecture integrity | 50 | Medium, manifest graph and headless isolation |
| Runtime reliability | 50 | Medium, headless pass, child-process lifecycle and startup rollback |
| Node identity reliability | 50 | Medium, new identity, restart and incomplete files |
| Networking reliability | 25 | Low, transport attempts and loopback denials |
| Communication protocol | 50 | Medium, Phase 3 simulation and transport failure regression |
| Distributed task execution | 50 | Medium, Phase 4 simulated paths |
| State consistency | 50 | Medium, Phase 5 simulated paths |
| Fault tolerance | 25 | Low, isolated transport faults |
| Recovery | 25 | Low, selected recovery paths and failed reconnect |
| Security | 25 | Low, defensive source review and identity handling |
| Scalability | 25 | Low, local bus instances |
| Performance | 25 | Medium for measured dispatch, low for infrastructure |
| Resource efficiency | 25 | Low, sampled process RSS and CPU |
| Engine integration | 25 | Low, native startup and selected engine tests |
| Extensibility | 25 | Medium, SDK and engine manifest inspection |
| Observability | 25 | Low, status and diagnostic source inspection |
| Deployment readiness | 25 | Low, Windows source build and headless smoke |
| Distributed intelligence | 25 | Low, native startup and component evidence |

## Acceptance gates

Unverified distributed acceptance gates prevent release acceptance. Privileged access, task loss and duplicate side effects under real failures, bounded resources under saturation, deadlock freedom, full-engine shutdown and physical-node recovery lack sufficient validation. No verified P0 defect is listed. The incomplete defensive and distributed coverage cannot establish that zero P0 defects remain.

## Reproduction

From the repository root in PowerShell, run:

```powershell
pwsh -NoProfile -File tests/audit/run-regression.ps1 -ReportPath docs/audit/lifecycle-regression.tap
node --import tsx --test --test-timeout=12000 tests/HeadlessKernel.test.ts
node --import tsx --test --test-timeout=15000 --test-force-exit tests/NodeIdentityPersistence.test.ts tests/unit/MemoryManager.test.ts
node --import tsx --test --test-timeout=15000 tests/MessageTransportFailure.test.ts tests/Phase3MessageProtocol.test.ts
node node_modules/typescript/bin/tsc --noEmit -p packages/aegis-runtime/tsconfig.json
node node_modules/typescript/bin/tsc --noEmit -p packages/aegis-node/tsconfig.json
node tests/audit/local-message-load.mjs --nodes 5 --messages 100000 --bytes 128
node tests/audit/local-message-load.mjs --nodes 5 --bytes 1024 --seconds 300
```

Run the focused lifecycle and legacy suites without forced exit in a fresh workspace:

```powershell
$testRoot = New-Item -ItemType Directory (Join-Path ([IO.Path]::GetTempPath()) ('aegis-targeted-' + [guid]::NewGuid()))
$env:AEGIS_WORKSPACE_ROOT = Join-Path $testRoot.FullName 'workspace'
node --import tsx --test --test-concurrency=1 --test-timeout=15000 --test-reporter=tap --test-reporter-destination=docs/audit/lifecycle-targeted.tap tests/integration/ApiLifecycle.test.ts tests/integration/DaemonLifecycle.test.ts tests/HeadlessKernel.test.ts tests/unit/CheckpointManager.test.ts tests/unit/RuntimeHealthValidator.test.ts tests/unit/SessionStateManager.test.ts tests/integration/SessionSwitching.test.ts tests/recovery/RecoveryTests.test.ts tests/stress/StressTests.test.ts
```

For the separate Windows registry and IPC suite, use a temporary working directory and unique named pipe:

```powershell
$repo = (Get-Location).Path
$root = New-Item -ItemType Directory (Join-Path ([IO.Path]::GetTempPath()) ('aegis-registry-' + [guid]::NewGuid()))
$env:AEGIS_IPC_PATH = '\\.\pipe\aegis-registry-test-' + [guid]::NewGuid()
$env:AEGIS_WORKSPACE_ROOT = Join-Path $root.FullName 'test-registry-sandbox/workspace'
Push-Location -LiteralPath $root.FullName
try { node "$repo/packages/aegis-package-manager/dist/test/EngineRegistry.test.js" } finally { Pop-Location }
```

For the native run, build and execute the bundled suite from a temporary copy to avoid overwriting the checked-in binary:

```powershell
$nativeRoot = Join-Path ([IO.Path]::GetTempPath()) ('aegis-native-' + [guid]::NewGuid())
New-Item -ItemType Directory $nativeRoot | Out-Null
Copy-Item -LiteralPath packages/aegis-distributed-intelligence/cpp -Destination $nativeRoot -Recurse
Copy-Item -LiteralPath packages/aegis-distributed-intelligence/build-tests.ps1 -Destination $nativeRoot
Push-Location -LiteralPath $nativeRoot
try { & (Join-Path $nativeRoot 'build-tests.ps1') } finally { Pop-Location }
```

The original baseline command is included for traceability only. It ran before the working-directory safeguards and affected checkout data. Use the isolated runner above for current runs.

```powershell
node --import tsx --test --test-timeout=12000 --test-concurrency=1 --test-reporter=tap --test-reporter-destination=docs/audit/baseline.tap tests/*.test.ts tests/unit/*.test.ts tests/integration/*.test.ts tests/recovery/*.test.ts tests/stress/*.test.ts
```
