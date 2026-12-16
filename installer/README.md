# AEGIS Windows setup

Run AEGIS-1.0.0-win-x64.exe on x64 Windows. The installer includes Node.js and npm production dependencies and works offline. The default per-user location is %LOCALAPPDATA%\AEGIS\app. Choose a local NTFS volume for workspace junctions.

Open a new terminal, run `aegis --version` and follow the [two-computer LAN guide](../docs/LAN.md). The package includes embedded Python for the core engine services. For local chat, install and start Ollama and run `ollama pull qwen2.5:0.5b`.

Use `--install-dir "D:\AEGIS" --no-path --no-shortcut` to install without registering the launcher or shortcut. Run D:\AEGIS\bin\aegis.cmd directly. To unregister PATH and Start menu integration while retaining the installation and workspace, run the installed install.ps1 with -Uninstall -InstallDir and the installation directory.

## Build from the checkout

Use x64 Windows with Git, Python 3.9+, Node.js 24+ x64, npm, internet access and the .NET Framework C# compiler.

```powershell
npm.cmd ci
npm.cmd run build -w @aegis/sdk
npm.cmd run build -w @aegis/runtime
npm.cmd run build:ts -w @aegis/distributed-intelligence
node node_modules/typescript/bin/tsc -p workspace/engines/distributed-intelligence
npm.cmd run build -w aegis-boot
npm.cmd run build -w aegis-cli
node --test tests/lan.test.mjs
python installer/build_setup.py --output release/AEGIS-1.0.0-win-x64.exe
```

Builds include compiled workspace files, Windows engine binaries and a fresh production dependency tree. Keep local memory, credentials and downloaded model weights out of tracked application directories.
