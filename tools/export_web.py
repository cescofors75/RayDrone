"""Export the Grainray runtime from the tested RayDrone commit."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess

root = Path(__file__).resolve().parents[1]
src = root / "wasm"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("destination", type=Path)
parser.add_argument("--check", action="store_true", help="compare only")
args = parser.parse_args()
dest = args.destination.resolve()
if dest == root or root in dest.parents:
    parser.error("Choose a directory outside RayDrone")
files = """index.html i18n.js studio.css labs-2026.css acoustic.js raytrace_buffer.js
processor.js lab-worker.js raydrone.wasm sdk/raydrone-sdk.js SDK.md data/default.mp3 vercel.json""".split()
def git(*args):
    return subprocess.check_output(["git", "-C", root, *args], text=True).strip()

if git("status", "--porcelain", "--", "core", "wasm", "tools/export_web.py"):
    parser.error("Commit source changes before exporting")
subprocess.run(["bash", src / "build.sh"], cwd=root, check=True)
manifest = {"repository": "cescofors75/RayDrone", "revision": git("rev-parse", "HEAD"), "sha256": {}}
def checksum(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

for name in files:
    path, target = src / name, dest / name
    manifest["sha256"][name] = checksum(path)
    if args.check:
        if checksum(target) != manifest["sha256"][name]:
            raise SystemExit(f"Runtime mismatch in {name}")
    else:
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, target)
lock = dest / "raydrone-source.json"
if args.check:
    if json.loads(lock.read_text()) != manifest:
        raise SystemExit("Incorrect source revision or file hashes")
else:
    lock.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n")
print(f"{len(files)} files verified for {manifest['revision']}")
