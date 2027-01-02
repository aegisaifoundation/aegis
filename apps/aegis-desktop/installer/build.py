"""Build the Windows self-extracting installer from the tracked checkout files."""

import argparse
import hashlib
import json
import shutil
import urllib.request
import os
from pathlib import Path, PurePosixPath
import subprocess
import tempfile
import zipfile


DESKTOP=Path(__file__).resolve().parents[1]
ROOT=Path(os.environ.get('AEGIS_SOURCE',DESKTOP.parents[1])).resolve()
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
    # The native app ships as a compiled executable only in Desktop setup.
    if path.parts[:2] == ("apps", "aegis-desktop"):
        return False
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


def add_python(archive: zipfile.ZipFile) -> None:
    name = "python-3.13.12-embed-amd64.zip"
    source = ROOT / "release" / name
    source.parent.mkdir(parents=True, exist_ok=True)
    if not source.exists():
        urllib.request.urlretrieve(f"https://www.python.org/ftp/python/3.13.12/{name}", source)
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    if digest != "76f238f606250c87c6beac75dccd35ee99070a13490555936abb6cb64ecce3d0":
        raise ValueError("Embedded Python archive failed its SHA-256 check")
    with zipfile.ZipFile(source) as python:
        for item in python.namelist():
            data = python.read(item)
            if item == "python313._pth":
                data += b"\naegis_inference\n"
            archive.writestr("bundled/python/" + item, data)
    import runpy
    runpy.run_path(str(ROOT / "installer/inference_runtime.py"))["add_runtime"](archive)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=DESKTOP / "release" / "Aegis-Desktop-Setup-x64.exe")
    args = parser.parse_args()
    output = args.output.resolve()
    import runpy
    metadata = runpy.run_path(str(ROOT / "installer/build_metadata.py"))
    info = metadata["build_info"](ROOT, "desktop")
    csc = Path(os.environ["WINDIR"]) / r"Microsoft.NET\Framework64\v4.0.30319\csc.exe"
    if not csc.is_file():
        parser.error("The Windows .NET Framework C# compiler is required.")

    tracked = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode("utf-8").split("\0")
    files = set(name for name in tracked if name and included(name) and (ROOT / name).is_file())
    for module in ("lan", "training"):
        for folder, extension in (("src","ts"), ("dist","js"), ("dist","d.ts")):
            files.add(f"apps/aegis-cli/{folder}/{module}.{extension}")
    for module in ("SessionRpc", "EngineCommunication"):
        for folder, extension in (("src","ts"), ("dist","js"), ("dist","d.ts")):
            files.add(f"packages/aegis-runtime/{folder}/communication/{module}.{extension}")
    files.add("docs/LAN.md")
    if missing := REQUIRED - files:
        parser.error("Required build files are missing: " + ", ".join(sorted(missing)))

    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="aegis-setup-build-", dir=None) as scratch:
        work = Path(scratch).resolve()
        payload = work / "payload.zip"
        executable = work / "setup.exe"
        # Stage a clean dependency tree. Never ship the developer's node_modules.
        for name in files:
            if name == "package-lock.json" or name.endswith("package.json"):
                (work / name).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, work / name)
        subprocess.run([shutil.which("npm.cmd"), "ci", "--offline", "--omit=dev", "--ignore-scripts",
                        "--no-audit", "--no-fund"], cwd=work, check=True)
        node = shutil.which("node.exe")
        version = subprocess.check_output([node, "-p", "process.version"], text=True).strip()
        if int(version[1:].split(".")[0]) < 24:
            parser.error("Build with Node 24+")
        license_file = ROOT / "release" / "node-LICENSE.txt"
        if version != "v24.13.0" or not license_file.exists():
            license_file = work / "node-LICENSE.txt"
            urllib.request.urlretrieve(f"https://raw.githubusercontent.com/nodejs/node/{version}/LICENSE", license_file)
        lock = json.loads((work / "package-lock.json").read_text(encoding="utf8"))
        links = {k:v["resolved"] for k,v in lock["packages"].items() if v.get("link")}
        extensions = work / "extensions"
        subprocess.run([node, str(DESKTOP / "installer/compile-extensions.cjs"), str(extensions)],check=True)
        with zipfile.ZipFile(payload, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("build-info.json", json.dumps(info))
            add_python(archive)
            for module in sorted(extensions.rglob("*.js")):
                archive.write(module, module.relative_to(extensions).as_posix())
            archive.write(node, "bundled/node.exe")
            archive.write(license_file, "bundled/node-LICENSE.txt")
            archive.writestr("workspace-links.json",json.dumps(links))
            for base, dirs, names in os.walk(work / "node_modules"):
                dirs[:] = [d for d in dirs if (Path(base) / d).relative_to(work).as_posix() not in links]
                for name in names:
                    source = Path(base) / name
                    if not source.resolve().is_relative_to(work):
                        raise ValueError(f"Dependency outside staging directory {source} -> {source.resolve()}")
                    archive.write(source, source.relative_to(work).as_posix())
            for name in sorted(files):
                source = ROOT / name
                if not source.resolve().is_relative_to(ROOT):
                    raise ValueError(f"Payload path escapes checkout: {name}")
                if name=='install.ps1':
                    source=DESKTOP/'installer/install.ps1'
                archive.write(source, name)
            archive.write(DESKTOP/'target/release/aegis-desktop.exe','Aegis Desktop.exe')
        subprocess.run([
            str(csc), "/nologo", "/target:winexe", "/codepage:65001", "/reference:System.Windows.Forms.dll", "/reference:System.Drawing.dll", "/reference:System.IO.Compression.dll", "/platform:x64", "/optimize+",
            f"/out:{executable}", "/reference:System.IO.Compression.FileSystem.dll",
            f"/resource:{payload},AEGIS.Setup.Payload.zip", str(DESKTOP / "installer" / "Setup.cs"), f"/win32icon:{DESKTOP / 'assets/aegis.ico'}" ,
        ], check=True)
        executable.replace(output)
        metadata["publish_info"](output, info)

    print(f"Built {output} with {len(files)} payload files ({output.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
