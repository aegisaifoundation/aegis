"""Build identity and installer checksums without user workspace data."""
import hashlib
import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path


def build_info(root: Path, product: str) -> dict:
    commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
    branch = subprocess.check_output(["git", "branch", "--show-current"], cwd=root, text=True).strip()
    return {
        "version": json.loads((root / "apps/aegis-cli/package.json").read_text(encoding="utf-8-sig"))["version"],
        "revision": commit,
        "channel": "main" if branch == "main" else "test",
        "product": product,
        "built": datetime.now(timezone.utc).isoformat(),
    }


def publish_info(output: Path, info: dict) -> None:
    digest = hashlib.sha256(output.read_bytes()).hexdigest()
    Path(str(output) + ".sha256").write_text(f"{digest}  {output.name}\n", encoding="ascii")
    Path(str(output) + ".json").write_text(json.dumps({**info, "sha256": digest}, indent=2) + "\n", encoding="utf-8")
