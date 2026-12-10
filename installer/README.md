# AEGIS Windows setup

Run `setup.exe` on 64-bit Windows with Node.js 24 or later, npm, and Python 3.8 or later on `PATH`. Setup uses the npm package sources in the lockfile and needs access to them. It installs AEGIS for the current user in `%LOCALAPPDATA%\AEGIS\app` by default.

Open a new terminal and run `aegis --version` or `aegis agent start`. You can also launch **AEGIS Agent** from the Start menu. For local chat, install and start Ollama and pull the configured default model with `ollama pull qwen2.5:0.5b`.

To install elsewhere or control user integration, use `setup.exe --help`. For example, `setup.exe --install-dir "D:\AEGIS" --no-path --no-shortcut` installs AEGIS and its command launcher at `D:\AEGIS\bin\aegis.cmd`. To unregister PATH and Start menu integration while retaining the installation and workspace, run the installed `install.ps1` with `-Uninstall -InstallDir` and the installation directory.

## Build from the checkout

Run `python installer/build_setup.py` from the repository root on 64-bit Windows with Git, Python 3.9 or later, and the .NET Framework C# compiler. The output is `release/setup.exe`. The build packages the tracked applications, compiled CLI and runtime, and Windows engine files. User memory, logs, credentials, and downloaded model weights stay outside the package.
