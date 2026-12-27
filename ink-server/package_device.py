"""Build a Python standard-library zipapp containing the device UI and runtime."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

from export_device import export

HERE = Path(__file__).resolve().parent
FRONTEND = HERE.parent / "classroom-board"
DIST = FRONTEND / "dist-device"
RUNTIME = FRONTEND / "node_modules" / "onnxruntime-web" / "dist"
TARGET = HERE.parent / "mini-board.pyz"


def package():
    if not (DIST / "index.html").is_file() or not list((DIST / "assets").glob("inkWorker-*.js")):
        raise SystemExit("Run the device-mode Vite build first.")
    export(DIST / "device")
    with ZipFile(TARGET, "w", compression=ZIP_DEFLATED) as bundle:
        bundle.write(HERE / "device_server.py", "__main__.py")
        bundle.write(HERE / "notes_core.py", "notes_core.py")
        for asset in DIST.rglob("*"):
            if asset.is_file():
                bundle.write(asset, "board/" + asset.relative_to(DIST).as_posix())
        for ext in ("mjs", "wasm"):
            name = "ort-wasm-simd-threaded." + ext
            bundle.write(RUNTIME / name, "board/device/" + name)
    print(f"Portable board ready at {TARGET} ({TARGET.stat().st_size / 1_000_000:.1f} MB)")


if __name__ == "__main__":
    package()
