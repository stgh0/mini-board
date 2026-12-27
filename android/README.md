# Mini-Board for Android

## Classroom trial

1. Transfer the signed `Mini-Board-2.1.0.apk` by USB or the school's approved device management process. Open it on the board and choose **Install** or **Update**. On managed devices, the administrator may need to install or approve the app.
2. Open **Mini-Board**. The app runs on the board itself, with no Python setup or login. The minimum Android version is 8.0 (API 26). A recent Android System WebView with JavaScript modules, workers, IndexedDB and WebAssembly SIMD is also needed. Check WebView updates first on older classroom boards.
3. Test with Wi-Fi disconnected. Write an equation, circle it with **Select**, tap **Read equation**, check the result and solve it. Add a slide, check **Board → Saved on this device**, close and reopen the app. Try **Board → Export PDF & share → Download PDF** and choose a local folder.
4. For a QR test, connect a phone and the board to the same trusted Wi-Fi with peer access. Tap **Share by QR**. Scan and download from the phone. Regenerate the link and check that the original stops working. Tap **Stop sharing**. The link expires after 15 minutes. Keep the app open during sharing.

**Before moving devices or uninstalling**, save the lesson with **Board → Save a copy** and export your handwriting collection separately under **Slides**. The APK has its own storage. Use **Board → Open board** to import a lesson JSON, and **Slides → Review handwriting → Open JSON** for samples. Updates signed by the same key can retain app data. Clearing app storage or uninstalling can remove the local copies.

## How it works

The app serves a bundled HTTPS origin inside Android WebView. The model, math libraries, QR generator and PDF renderer are all packaged with the app. An origin-scoped message port connects that page to Android file dialogs and a temporary PDF listener. The listener binds only to a selected private Wi-Fi or Ethernet IPv4 address on TCP port 8765. No teacher API is exposed. Android exports are limited to 25 MB per file.

The app requests network state and socket permissions for local sharing. No camera or general storage permission is needed. The student URL uses local HTTP and anyone who has it and can reach the board can download the snapshot while the session is active. Only share class materials suitable for that audience. A student who downloads a PDF keeps it after the session closes.

## Build on a development computer

Install the desktop project's Python, PyTorch, NumPy and ONNX dependencies, plus Node.js, JDK 21, Android SDK Platform 35 and Build Tools 35.0.0. Set `ANDROID_HOME` to the SDK directory. For a nonstandard SDK layout, set `ANDROID_BUILD_TOOLS` to the build tools folder and `ANDROID_JAR` to the platform's android.jar.

From the repository root run

```sh
cd classroom-board
npm ci
npm run build:apk
```

The build generates the model from the repository checkpoint, compiles the Java sources with the Android tools, aligns and signs the APK and verifies its contents and signature. The output is `android/build/Mini-Board-2.1.0.apk`. This is a private test package. The local test signing key and password in `android/.signing/` are excluded from Git. Keep them private and backed up together to sign compatible test updates. Never commit the key or publish the APK with the bundled model without reviewing the dataset terms.

To test the Java download server on loopback, from the repository root run

```sh
javac -encoding UTF-8 -d android/build/test android/src/in/miniboard/classroom/NotesServer.java android/tests/NotesServerTest.java
java -ea -cp android/build/test in.miniboard.classroom.NotesServerTest
```

## Phase 2.1 handwriting check

Open **Slides → Review handwriting → Run check**. Expand **Accuracy by topic** and inspect disagreements beside the original ink. Use **Save results** for the report and **Export verified** to back up the actual handwriting. See the [main guide](../README.md) for the public validation sample and score definitions. The recognition weights are unchanged.

## Phase 1.9 verification

The test APK installed on an Android 15 x86_64 emulator at 1280 × 800 with WebView 124. In airplane mode, the app reopened saved ink, read the ten reference samples through Android’s file picker and reproduced all ten desktop predictions. Seven matched their labels. The other three were board-5, board-7 and board-8. The sample set is too small to estimate classroom accuracy. In a separate touch test the recognizer mistook a short stroke for a prime mark. After correcting the reading to `x+1=1`, **Solve** returned `x=0`.

PDF export and saving the evaluation JSON worked offline. On the virtual Wi-Fi interface, a decoded QR link served a valid PDF. Regenerating the link returned HTTP 404 on the original URL. Stopping sharing closed the port. The JVM test also checks expiry and 36 concurrent or queued transfers. Physical ARM boards, their stylus input and phone access across school Wi-Fi still need a classroom trial.
