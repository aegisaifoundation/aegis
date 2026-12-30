# Aegis Desktop with Core · Windows x64

The build creates the per-user installer at release/Aegis-Desktop-Setup-x64.exe. For startup and the second-PC test, see Quick-start.txt. This build uses the repository Core and the same Aegis SDK as the browser and CLI. The separate developer installation and global PATH are preserved.

The Rust app uses Tao and Wry. It launches the bundled Node runtime directly with the current installation's workspace and config. The installed app starts Core automatically on launch. It checks the local runtime channel and workspace identity, and refuses to take over another workspace or a busy port. An explicit Stop persists until you open Desktop again. No Windows startup service is installed. An existing daemon for another workspace must be stopped separately. The optional original Core dashboard opens in a dedicated WebView2 window without the desktop command bridge. It uses the loopback dashboard server on port 5001. Core uses port 3005. Use trusted commands and packages. All users have the same local Windows permissions as the launching process. The interface does not implement account isolation.

## Rebuild

Use Rust MSVC, Windows SDK and Visual Studio Build Tools, .NET Framework, Python 3.11+, Node 24 and the Core checkout. AEGIS_SOURCE defaults to the repository root. Run npm ci in the repository root first to populate the dependency cache. The build uses npm ci --offline with the lockfile and expects an available npm cache. The embedded Python zip and Node license are cached under the Core release directory. The setup builder includes only the Core packaging allowlist and the desktop executable. Run these from the project directory.

    cargo fmt --check
    cargo test --release --locked
    cargo build --release --locked
    node tests/bridge.mjs
    node tests/operator.mjs
    node tests/launch-guards.mjs
    python -B installer/build.py

Run tests/ui.cjs, tests/commands.cjs, tests/operator.cjs, tests/interactions.cjs and tests/waves.cjs with Node, Edge and playwright-core. Test the packaged executable with --self-test using Start-Process -Wait -PassThru. Exit code 0 indicates a pass. The local release check tests/installed.cjs expects qa-dir.txt naming a fresh temporary AegisQA-xxxxxxxx directory made with --silent --no-shortcut --no-path --install-dir. It writes synthetic sessions only in that directory, uses an isolated runtime pipe and requires ports 3005 and 5001 to be free. Its LAN fixture disables outbound discovery.

The command reference is a snapshot of docs/AEGIS-COMMANDS.md. Use aegis commands for the runtime index. New commands can be typed directly. The console passes an argument array without a shell and returns output at completion. Use Terminal for interactive prompts, long operations and live output. Stop runtime before installing updates. The app is unsigned and intended for local testing.

## Efficiency mode

Enabled by default in Control Center > Appearance. This uses translucent surfaces and reduces large-panel effects. Turn it off for full backdrop blur and pointer highlights. Efficiency mode keeps the background still after the opening reveal. Turn it off to enable live blur and continuous Halo and Silk motion. Animations and Background waves must also be enabled. Three cached layers move independently and pause when the page is hidden. Run node tests/waves.cjs to check both themes, motion and blur. The chat panel appends new turns and updates replies in place.

Performance checks use temporary Edge profiles with fixture data. With playwright-core available, run node tests/interactions.cjs and node tests/perf.cjs . from this folder. For a simulated slow CPU, set CPU_RATE to 4 for the benchmark. It reports the number of canvas strokes, frame intervals (p95 in ms), intervals above 50 ms, renderer task time and layouts for each 3.2-second sample.

## Operator workspace

Open Control Center > Overview. All users of this desktop build have the same operator interface. It does not create website accounts, grant permissions or enforce client and organizer roles.

- Engines includes every engine from the local registry and loaded runtime. Learning and Distributed are filtered views. Expand an entry for dependency and version details. Health can also report round, peer, strategy or leader information when provided by the engine. Start, stop and reload affect the shared runtime and require confirmation.
- Devices shows known peers when discovery is available. A recorded peer is not necessarily online.
- Library links to Skills, Tools, Plugins and Functions. Active status and activation controls depend on the local Core API. The function list uses declared tool actions. Ask agent fills the composer without sending or executing anything.
- Shared screen mode hides names and controls. It is a display setting, not an authorization mechanism.
- Offline snapshots use %LOCALAPPDATA%\AEGIS\app. The installed engine registry is workspace\registry\engines.json. Runtime controls require the standard local Aegis pipe and a matching workspace. The HTTP client uses the configured local Core port. Refresh updates the snapshot.
- The federated and swarm engines contain simulated learning steps. Starting an engine does not initiate a training job. Core commands are available in Commands. Training offers one-session submission. Function entries prepare a draft for review. Only tools supported by the Core CLI can be run with aegis tool run. Federated learning rounds and multi-PC jobs depend on the existing engine implementation and connected peers.

Run node tests/operator.mjs for the isolated pipe and API fixture. With playwright-core and Edge installed, node tests/operator.cjs verifies UI actions and cancellation.


## Startup and model verification

The package builder compiles missing JavaScript companions for the tracked TypeScript skills, tools and plugins. It preserves existing JavaScript implementations. Building requires TypeScript installed in the source checkout.

Run node tests/auto-core.cjs smollm2:135m or node tests/auto-core.cjs qwen2.5:0.5b with a disposable installation and qa-dir.txt as above. The test uses the installed executable and modifies only the disposable config and two port constants to use loopback port 33375. It uses a private named pipe, synthetic notes, CLI tools and a local Ollama server. Run one test at a time. It starts and shuts down its own test runtime and requires the chosen model to be installed locally.

The two additional auto-started engines are the Hello World demo and Knowledge Sync placeholder. Their health checks indicate lifecycle readiness. They do not provide production knowledge replication. Unified monitoring uses the federated service's registered name and also recognizes the legacy service name.
