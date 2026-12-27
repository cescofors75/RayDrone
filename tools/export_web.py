"""Export Grainray or refresh the shared runtime of an existing Pulso checkout."""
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
parser.add_argument("--pulso", action="store_true", help="preserve and verify the Pulso 2027 interface")
args = parser.parse_args()
dest = args.destination.resolve()
if dest == root or root in dest.parents:
    parser.error("Choose a directory outside RayDrone")

# Never take file paths or hashes of shared assets from the receiving site.
shared = """i18n.js studio.css labs-2026.css acoustic.js raytrace_buffer.js
processor.js lab-worker.js raydrone.wasm sdk/raydrone-sdk.js SDK.md data/default.mp3 vercel.json""".split()
interface = {
    "name": "Pulso 2027",
    "repository": "cescofors75/wasm",
    "branch": "pulso-2027",
    "base": "9193056851e8bf2c817b9451a702046284e625eb",
}
local_files = ["index.html", "pulso.js", "pulso-midi.js", "pulso.css"]
lock = dest / "raydrone-source.json"
previous = json.loads(lock.read_text()) if lock.exists() else {}
# --check also accepts the existing invocation in the distribution workflow.
pulso = args.pulso or (args.check and "interface" in previous)
if pulso:
    if previous.get("interface") != interface:
        parser.error("Missing or unexpected Pulso interface metadata")
    for name in local_files:
        path = dest / name
        if not path.is_file() or not path.stat().st_size:
            parser.error(f"Missing Pulso interface file: {name}")
elif "interface" in previous or (dest / "pulso.js").exists():
    parser.error("Refusing to overwrite a custom interface. Use --pulso for Pulso 2027.")


def git(*args):
    return subprocess.check_output(["git", "-C", root, *args], text=True).strip()


def checksum(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


if git("status", "--porcelain", "--", "core", "wasm", "tools/export_web.py"):
    parser.error("Commit source changes before exporting")
subprocess.run(["bash", src / "build.sh"], cwd=root, check=True)
manifest = {"repository": "cescofors75/RayDrone", "revision": git("rev-parse", "HEAD"), "sha256": {}}
for name in shared if pulso else ["index.html", *shared]:
    path, target = src / name, dest / name
    manifest["sha256"][name] = checksum(path)
    if args.check:
        if not target.is_file() or checksum(target) != manifest["sha256"][name]:
            raise SystemExit(f"Runtime mismatch in {name}")
    else:
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, target)
if pulso:
    manifest["interface"] = interface
    for name in local_files:
        digest = checksum(dest / name)
        if args.check and previous.get("sha256", {}).get(name) != digest:
            raise SystemExit(f"Pulso interface mismatch in {name}")
        manifest["sha256"][name] = digest
if args.check:
    if previous != manifest:
        raise SystemExit("Incorrect source revision or file hashes")
else:
    lock.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n")
print(f"{len(manifest['sha256'])} files verified for {manifest['revision']}")
