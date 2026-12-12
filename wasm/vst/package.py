"""Bundle validated plugin files, notices and a reproducible source reference."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tomllib

root = Path(__file__).resolve().parents[2]
os.chdir(Path(__file__).parent)
version = tomllib.loads(Path("Cargo.toml").read_text())["package"]["version"]
ref = os.environ.get("GITHUB_REF", "")
if ref.startswith("refs/tags/") and ref != f"refs/tags/v{version}":
    sys.exit(f"Expected tag v{version}")
sha = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
dest = Path("target/bundled")
for path in [root / "LICENSE", Path("COPYING"), Path("THIRD_PARTY.md"), Path("Cargo.lock")]:
    shutil.copy2(path, dest / path.name)
(dest / "SOURCE.txt").write_text(
    f"RayDrone {version}\nhttps://github.com/cescofors75/RayDrone/tree/{sha}\n"
    f"https://github.com/cescofors75/RayDrone/archive/{sha}.zip\n"
    "Build instructions in .github/workflows/build-vst.yml and wasm/vst/README.md\n"
)
with (dest / "SHA256SUMS").open("w", encoding="utf-8", newline="\n") as out:
    for path in sorted(dest.rglob("*")):
        if path.is_file() and path != dest / "SHA256SUMS":
            print(hashlib.sha256(path.read_bytes()).hexdigest(), "  ", path.relative_to(dest).as_posix(), sep="", file=out)
