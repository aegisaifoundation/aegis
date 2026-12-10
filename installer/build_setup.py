"""Build the Windows self-extracting installer from the tracked checkout files."""

import argparse
import os
from pathlib import Path, PurePosixPath
import subprocess
import tempfile
import zipfile


ROOT = Path(__file__).resolve().parents[1]
DIRECTORIES = {
    "apps", "assets", "commands", "docs", "engines", "packages",
    "plugins", "providers", "schemas", "skills", "templates", "tools",
}
ROOT_FILES = {
    "README.md", "LICENSE", "package.json", "package-lock.json", "install.ps1",
    "connect_node.ts", "install-die.mjs", "register-default-engines.mjs",
}
REQUIRED = {
    "install.ps1", "package.json", "package-lock.json",
    "apps/aegis-boot/dist/index.js", "apps/aegis-cli/dist/index.js",
    "apps/desktop/main.py", "apps/desktop/index.html",
    "packages/aegis-runtime/dist/daemon.js", "workspace/registry/engines.json",
    "workspace/engines/distributed-intelligence/dist/die-service.exe",
}


def included(name: str) -> bool:
    path = PurePosixPath(name)
    if name in ROOT_FILES or name == "workspace/registry/engines.json":
        return True
    if path.parts[0] not in DIRECTORIES and path.parts[:2] != ("workspace", "engines"):
        return False
    if set(path.parts) & {"package-manager", "node_modules", "__pycache__", "logs"}:
        return False
    if path.name.startswith(".env") or path.suffix.lower() in {
        ".bak", ".log", ".pem", ".key", ".pfx", ".gguf", ".safetensors",
    }:
        return False
    return path.name != "die-tests.exe"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "release" / "setup.exe")
    args = parser.parse_args()
    output = args.output.resolve()
    csc = Path(os.environ["WINDIR"]) / r"Microsoft.NET\Framework64\v4.0.30319\csc.exe"
    if not csc.is_file():
        parser.error("The Windows .NET Framework C# compiler is required.")

    tracked = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode("utf-8").split("\0")
    files = set(name for name in tracked if name and included(name) and (ROOT / name).is_file())
    if missing := REQUIRED - files:
        parser.error("Required build files are missing: " + ", ".join(sorted(missing)))

    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="aegis-setup-build-", dir=output.parent) as scratch:
        work = Path(scratch)
        payload = work / "payload.zip"
        executable = work / "setup.exe"
        with zipfile.ZipFile(payload, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            for name in sorted(files):
                source = ROOT / name
                if not source.resolve().is_relative_to(ROOT):
                    raise ValueError(f"Payload path escapes checkout: {name}")
                archive.write(source, name)
        subprocess.run([
            str(csc), "/nologo", "/target:exe", "/platform:x64", "/optimize+",
            f"/out:{executable}", "/reference:System.IO.Compression.FileSystem.dll",
            f"/resource:{payload},AEGIS.Setup.Payload.zip", str(ROOT / "installer" / "Setup.cs"),
        ], check=True)
        executable.replace(output)

    print(f"Built {output} with {len(files)} payload files ({output.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
