"""Smoke-test the built plug-ins on the native runner before packaging."""
import ctypes
from pathlib import Path
import subprocess
import sys

root = Path("target/bundled").resolve()
for kind, symbol in [("vst3", "GetPluginFactory"), ("clap", "clap_entry")]:
    bundle = root / ("RayDrone." + kind)
    if sys.platform == "darwin":
        binaries = list((bundle / "Contents/MacOS").glob("*"))
    elif bundle.is_dir():
        binaries = list(bundle.rglob("*.so" if sys.platform == "linux" else "*.vst3"))
    else:
        binaries = [bundle]
    if len(binaries) != 1 or not binaries[0].is_file():
        raise RuntimeError(f"Missing or ambiguous {kind} binary: {binaries}")
    binary = binaries[0]
    if sys.platform == "darwin":
        subprocess.run(["lipo", str(binary), "-verify_arch", "arm64", "x86_64"], check=True)
    library = ctypes.CDLL(str(binary))
    if kind == "vst3":
        getattr(library, symbol)
    else:
        # clap_entry is an exported structure, starting with a version triplet.
        version = (ctypes.c_uint32 * 3).in_dll(library, symbol)
        if version[0] != 1:
            raise RuntimeError(f"Unexpected CLAP major version {version[0]}")
    print(f"Loaded {binary.relative_to(root)} and found {symbol}")
