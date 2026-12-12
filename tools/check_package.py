"""Validate the actual archive after packaging, including every inner hash."""
from hashlib import sha256
from pathlib import Path
import subprocess
import sys
import tomllib
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
vst = root / "wasm/vst"
version = tomllib.loads((vst / "Cargo.toml").read_text())["package"]["version"]
sha = subprocess.check_output(["git", "-C", root, "rev-parse", "HEAD"], text=True).strip()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def verify(path):
    with ZipFile(path) as archive:
        files = [p for p in archive.namelist() if not p.endswith("/")]
        require(len(files) == len(set(files)), "duplicate archive entries")
        require({"SOURCE.txt", "LICENSE", "COPYING", "THIRD_PARTY.md", "Cargo.lock", "SHA256SUMS"}
                <= set(files), "missing distribution metadata")
        source = archive.read("SOURCE.txt").decode().splitlines()
        require(source[0] == f"RayDrone {version}", "wrong version")
        require(f"https://github.com/cescofors75/RayDrone/tree/{sha}" in source, "wrong commit")
        for kind in ("vst3", "clap"):
            prefix = "RayDrone." + kind
            require(any((p == prefix or p.startswith(prefix + "/")) and archive.getinfo(p).file_size > 65536
                        for p in files), f"missing {kind} binary")
        hashes = archive.read("SHA256SUMS").decode().splitlines()
        expected = {p: sha256(archive.read(p)).hexdigest() for p in files if p != "SHA256SUMS"}
        require(len(hashes) == len(expected), "incomplete manifest")
        require(set(hashes) == {f"{digest}  {path}" for path, digest in expected.items()}, "hash mismatch")
        print(f"{path.name} OK, version {version}, {len(hashes)} verified files")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit("Pass at least one archive")
    for arg in sys.argv[1:]:
        verify(Path(arg))
