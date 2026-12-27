"""Build and verify a sideloadable Mini-Board APK. No Python runtime is shipped."""
from hashlib import sha256
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

HERE = Path(__file__).resolve().parent
FRONTEND = HERE.parent / "classroom-board"
RUNTIME = FRONTEND / "node_modules" / "onnxruntime-web" / "dist"
OUT = HERE / "build"
SIGNING = HERE / ".signing"
SDK = Path(os.environ.get("ANDROID_HOME", os.environ.get("ANDROID_SDK_ROOT", "")))
TOOLS = Path(os.environ.get("ANDROID_BUILD_TOOLS", SDK / "build-tools/35.0.0"))
ANDROID = Path(os.environ.get("ANDROID_JAR", SDK / "platforms/android-35/android.jar"))
APK = OUT / "Mini-Board-2.1.0.apk"
EXE = ".exe" if os.name == "nt" else ""


def run(*args, cwd=HERE):
    subprocess.run([str(arg) for arg in args], cwd=cwd, check=True)


def assets(folder):
    run("node", "node_modules/vite/bin/vite.js", "build", "--mode", "device",
        "--outDir", folder, cwd=FRONTEND)
    sys.path.insert(0, str(HERE.parent / "ink-server"))
    from export_device import export
    export(folder / "device")
    for ext in ("mjs", "wasm"):
        name = "ort-wasm-simd-threaded." + ext
        shutil.copyfile(RUNTIME / name, folder / "device" / name)


def sign(aligned, signed):
    # Reuse this private development key so local updates retain app data.
    SIGNING.mkdir(exist_ok=True, mode=0o700)
    key, password = SIGNING / "classroom.p12", SIGNING / "password"
    if not key.exists():
        if not password.exists():
            password.write_text(secrets.token_hex(32), encoding="ascii")
            password.chmod(0o600)
        run("keytool", "-genkeypair", "-keystore", key, "-storetype", "PKCS12",
            "-storepass:file", password, "-keypass:file", password, "-alias", "classroom",
            "-keyalg", "RSA", "-keysize", "3072", "-validity", "10000",
            "-dname", "CN=Mini-Board Classroom Test")
    signer = TOOLS / "lib/apksigner.jar"
    run("java", "-jar", signer, "sign", "--ks", key, "--ks-pass", "file:" + str(password),
        "--v4-signing-enabled", "false", "--out", signed, aligned)
    run("java", "-jar", signer, "verify", "--verbose", "--print-certs", signed)


def build(folder):
    aapt = TOOLS / ("aapt2" + EXE)
    align = TOOLS / ("zipalign" + EXE)
    if not ANDROID.is_file() or not aapt.is_file():
        raise SystemExit("Set ANDROID_HOME to an SDK with Platform 35 and Build Tools 35.0.0.")
    classes, dex = folder / "classes", folder / "dex"
    classes.mkdir()
    dex.mkdir()
    boot = os.pathsep.join(map(str, (ANDROID, TOOLS / "core-lambda-stubs.jar")))
    run("javac", "-encoding", "UTF-8", "-source", "8", "-target", "8",
        "-bootclasspath", boot, "-d", classes, *sorted((HERE / "src").rglob("*.java")))
    run("java", "-cp", TOOLS / "lib/d8.jar", "com.android.tools.r8.D8", "--release",
        "--lib", ANDROID, "--min-api", "26", "--output", dex, *sorted(classes.rglob("*.class")))
    res = folder / "res.zip"
    run(aapt, "compile", "--dir", HERE / "res", "-o", res)
    unsigned, aligned, signed = [folder / (name + ".apk") for name in ("unsigned", "aligned", "signed")]
    run(aapt, "link", "-I", ANDROID, "--manifest", HERE / "AndroidManifest.xml", "-o", unsigned, res)
    web = folder / "assets"
    assets(web)
    with ZipFile(unsigned, "a", compression=ZIP_DEFLATED) as apk:
        apk.write(dex / "classes.dex", "classes.dex")
        for item in sorted(web.rglob("*")):
            if item.is_file():
                apk.write(item, item.relative_to(folder).as_posix())
    run(align, "4", unsigned, aligned)
    sign(aligned, signed)
    run(align, "-c", "4", signed)
    with ZipFile(signed) as apk:
        expected = {"classes.dex", "assets/index.html", "assets/assets/inter.css", "assets/device/ink.onnx",
                    "assets/device/ort-wasm-simd-threaded.mjs",
                    "assets/device/ort-wasm-simd-threaded.wasm", "assets/device/vocab.json"}
        if not expected.issubset(apk.namelist()) or apk.testzip() is not None:
            raise SystemExit("Incomplete APK.")
    signed.replace(APK)
    print("APK:", APK, "\nSHA-256:", sha256(APK.read_bytes()).hexdigest())


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=OUT) as work:
        build(Path(work))
