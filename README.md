# Mini-Board

A classroom whiteboard for writing by hand, selecting equations, editing recognized LaTeX, graphing and solving. The board runs in the browser. A local FastAPI service reads pen strokes with a PyTorch model.

## Phase 1.1 · Offline desktop setup

Install Python with pip and Node.js with npm. Run these commands from the repository root once while online to install dependencies and package the board. Repeat the frontend build after changing the UI.

```sh
python -m pip install fastapi uvicorn torch numpy
cd classroom-board
npm ci
npm run build
cd ..
```

**Start a lecture offline** with one command from the repository root. Keep this terminal open.

```sh
python -m uvicorn server:app --app-dir ink-server --host 127.0.0.1 --port 8011
```

Open [Mini-Board](http://127.0.0.1:8011/) on the same computer. No second server, internet connection or preloaded browser cache is needed. If the root returns 404, build the frontend and restart the server. Check [health](http://127.0.0.1:8011/health) to verify that the included model loaded. To use an alternate compatible checkpoint, set `INK_MODEL` before starting the server.

Write an equation, choose **Select**, circle the strokes and choose **Read equation**. Check the transcription before using it. **Read again** runs the same local model. **Type equation** lets you enter LaTeX for a selection without a recognition request. **Confirm sample** stores the selected writing and transcription for export. Confirm only what is visibly written, even if you later correct the math.

See the [frontend guide](classroom-board/README.md) for live development and the offline browser test.

## Phase 1 board controls

The right toolbar keeps **Erase**, **Select**, **Pan** and **Undo** one tap away. Tap a category to open its settings. Tap it again or press Escape to close.

- **Pen** offers Classic for writing, Marker for bold lines, Highlighter for transparent annotations and Dashed for guides. Choose a type, adjust the width, then tap a color or start writing. Each type remembers its width. The highlighter has its own color palette and sits behind the writing. Select skips highlights when reading math. Saved lessons and PDF exports preserve the stroke styles.
- Scroll the mouse wheel over the board to zoom in or out at the pointer. The **Zoom** buttons use the center. Tap the percentage to return to 85% and clear pan.
- **Board** switches between white, green and black, toggles the grid or clears the current slide. The background applies to all slides in the current session. Existing strokes and typed equations adjust for contrast.
- **Slides** moves between slides, adds a slide and opens the handwriting collection and review tools. **Export samples** downloads the whole local collection, including older samples that may not have been checked.

## Phase 1.2 · Handwriting review

1. Choose **Slides → Review handwriting**. Review the samples on this device or choose **Open JSON** to load a `board-samples-v1` export. The repository example is `ink-server/data/board-samples-cleaned.json`. Open it explicitly to run the ten-example check.
2. **Run check** sends one sample at a time to the local recognizer. **Next difference** jumps to a reading that differs from the label. The model score is a decoder statistic, not a probability that the equation is correct.
3. Compare the original strokes and the transcription. Write exactly what the pen recorded, including mistakes. In particular, check the sign in board-7 and the numerator in board-8. **Verify transcription** marks the entry reviewed. Device edits persist in this browser. If you opened a file, choose **Export verified** before leaving to download a separate copy of the reviewed entries. The source file is unchanged.
4. **Save results** downloads the last evaluation with its original comparison labels. Run the check again after edits to get new scores. Exact match compares LaTeX strings. Token error rate divides total token edit distance by the number of reference tokens after normalizing function names. A blank prediction counts as missing tokens. Network failures stop the check and are excluded from the scored count.

Confirmations do not update model weights. When circling the same strokes again, **Use verified text** recalls an explicitly verified transcription if the entire ordered point sequence matches at the board's export precision. **Read equation** and the review check still use the model directly. The local collection holds up to 200 samples and no longer silently evicts older samples.

## Phase 1.3 · Repeated variables and guided handwriting collection

When a single line of plain algebra comes back with one repeated letter pair, check it before plotting, solving, replacing the ink or saving a label. For `xx+1=y`, choose **Use x+1=y** for a single x or **Keep xx** for a product. You can also edit the text directly. The check leaves numbers, words, LaTeX commands, manual entries and verified text alone. It does not change the model or the scores in **Review handwriting**.

1. Open **Slides → Collect handwriting**. The separate pad keeps practice ink off the current slide. The first examples contrast a single x, two adjacent x's, a squared x and repeated digits.
2. Copy the example and choose **Check writing**. Compare the local model's reading with the ink. If you copied the example accurately, choose **Save & next** even if the model misread it. That saves the example as the verified label with your strokes. If you wrote something else, undo a stroke or clear the pad and try again.
3. **Skip** moves an example to the end for this session. Skipping or closing discards the current unsaved ink. Progress counts distinct examples among the 50 with an exact verified label in this browser, including ones confirmed on the board. Reopening starts with the first remaining example.
4. Choose **Slides → Review handwriting → Run check** to evaluate the saved samples. Use **Export verified** to back up the checked handwriting as `board-samples-v1` JSON. Keep examples used to measure improvements separate from later training data.

## Phase 1.5 · Board autosave and recovery

Mini-Board reopens your last lesson in the same browser profile at the same address. Open **Board** and wait for **Saved on this device** before closing. Autosave covers all slides, the active slide, pen colors, original handwriting behind typed equations, answers placed on the board, background, grid, zoom and pan.

- **Board → Save a copy** downloads a dated `mini-board-v1` JSON backup. Save a copy before clearing a lesson, changing devices or clearing browser data.
- **Board → Open board** reads a backup and asks before replacing existing work. **Undo** immediately after opening restores the previous lesson. Invalid files leave the open lesson unchanged.
- If another tab saved a newer board, download the work in this tab before reloading. If a write fails, use **Retry** or download a copy. If the saved lesson cannot be read, the app opens a blank canvas with autosave disabled to protect the stored data.

Opening a lesson does not change the handwriting collection. Use **Slides → Review handwriting → Export verified** for a separate backup of practice samples. Keep both kinds of files private when they contain classroom writing.

## Phase 1.6 · PDF notes and offline Wi-Fi sharing

After the one-time install and build, start the local board as above. Use **Board → Export PDF & share** and give the lesson a title. Preview all slides or the current slide on A4 paper. Choose landscape or portrait, white paper or the board colors, and an optional grid. Each slide fits on one page, including ink outside the current view. An open graph can be appended as its own page.

- **Download PDF** works without a network. Strokes stay vector paths. Equations and the graph are embedded as images. The PDF contains the visible lesson content and title. Board backups and handwriting samples remain separate.
- **Share by QR** needs a trusted classroom network that lets student devices reach the teacher's computer. Internet is unnecessary. Choose the classroom IPv4 address if several appear. Students join the same network, scan and tap **Download PDF**. On networks with client isolation, ask the school network administrator about classroom access to TCP port 8765. Keep the board server on localhost.
- The PDF stays in RAM for 15 minutes, up to 25 MB. The QR opens a temporary HTTP link. Anyone able to reach the address with the link can download the notes during that time. Use it for material intended for the class. Keep the teacher service running. **Hide QR** leaves sharing active. Reopen the export dialog to see the count, regenerate the code or stop sharing.
- **Regenerate QR** invalidates the previous link and resets the download count without extending the timer. **Stop sharing** or expiry closes the student listener and releases the PDF. Existing downloads remain on students' devices. The count measures PDF transfers, so one student can count more than once.

## Phase 1.7 · Check written steps

Circle the working for one problem, choose **Read equation** or **Type equation**, verify the transcription and tap **Check work**. Arithmetic equalities are checked with fractions. Consecutive linear equations in the same variable are compared with the solution of the first equation in that group. Put a blank line between unrelated problems.

For example, `x+5=1` followed by `x=4` flags the second line because the first gives `x=-4`. Tap **Line 2** to select the transcription, edit it and check again. Checking runs on the device and leaves the ink unchanged. A matching solution does not prove that every intermediate operation was valid. Nonlinear equations, variable denominators, large values and unsupported notation are marked as unchecked.

## Phase 1.8 · Portable offline board for Android testing

The portable build is a single Python application archive called `mini-board.pyz`. It is designed for a device with a Python 3 runtime that can run local servers and a modern browser with WebAssembly SIMD, web workers and IndexedDB. This is a prototype for compatible devices. It has been tested in desktop Chrome, including touch-sized viewports. A physical Android board and its school network still need validation.

1. Copy the built `mini-board.pyz` to the target device. In its Python terminal, run `python mini-board.pyz` from the folder containing the file. Keep the process running.
2. Open [the portable board](http://127.0.0.1:8030/) in a browser on that same device. Assets, model and vocabulary are inside the archive. No laptop or internet is required after setup. The portable build uses a separate browser origin. To move a lesson, use **Board → Save a copy** on the old board and **Board → Open board** here.
3. Test with internet disconnected. Write and read an equation, solve it, then reload and confirm your slides return. Export a PDF. For QR downloads, connect both devices to the same trusted Wi-Fi, check the network address and keep the Python runtime awake.
4. Stop the launcher with Ctrl+C after the board reports that it is saved. The archive contains the classroom model and is intended for private testing under the dataset terms.

### Build a device archive

Use the regular Node and Python setup above on the build computer, then install the ONNX exporter and build the device variant.

```sh
python -m pip install onnx
cd classroom-board
npm run build:device
cd ..
python -I -S mini-board.pyz
```

The output file is in the repository root. Run `npm run test:device` in `classroom-board` with the archive running to replay the ten reference samples with desktop recognition requests blocked. Only the builder needs PyTorch and ONNX. On the target, the Python standard library serves local assets and manages QR sessions. A browser worker runs the model locally.

## Phase 1.9 · Mini-Board APK

The standalone Android edition bundles the board and handwriting model, uses Android’s file picker for backups and PDF export, and shares notes over classroom Wi-Fi. There is no separate Python, Node, FastAPI or browser installation on the board. See the [Android setup and test guide](android/README.md).

## Phase 2.1 · Handwriting accuracy

1. On the device used for writing, choose **Slides → Review handwriting**. Use your saved samples or **Open JSON**. Reading a file leaves the device collection untouched. New sample exports preserve the verified flag. Older files have no such marker, so review their labels before treating them as verified.
2. Choose **Run check**. **Accuracy by topic** shows exact matches, notation differences and token error by the expected expression type. It also shows the totals for verified labels alone. Topics are estimates based on the reference text. One expression belongs to one topic.
3. Pick a difference type and use **Next difference** to cycle through the matching samples. **Beyond notation** skips spacing and recognized notation variants. **Score ≥ 0.90** finds disagreements with high decoder scores. This threshold helps prioritize review. It cannot tell you whether the model or label is right.
4. Compare the pen strokes with the two readings. The small edit labels describe differences from the saved transcription. Check the visible writing before confirming. For example, if a teacher wrote `2−3=1`, transcribe that line as written and leave correction to **Check work**. Run the check again after changing or verifying a label.
5. **Save results** exports `board-check.json`. It preserves the existing `board-check-v1` counts and adds the run time, recognizer, completion flag, verified subset, topic summaries, issue counts and token edits. Stopped runs score only completed readings. Labels and predictions can contain private information even though the report omits ink. **Export verified** is still the separate backup of labels with strokes.

Exact match compares entire LaTeX strings. Token error rate is the sum of token edit distances divided by the number of expected tokens, with math function names normalized as before. The diagnostic comparison additionally recognizes single-character script braces and equivalent determinant delimiters. It never changes the strict score, corrects the equation or retrains the model. Several issues may apply to the same expression.

### Reproduce the validation check

Download the [Google MathWriting 2024 excerpt](https://storage.googleapis.com/mathwriting_data/mathwriting-2024-excerpt.tgz) and follow its [dataset terms](https://github.com/google-research/google-research/tree/master/mathwriting). With the desktop dependencies installed, run this from the repository root.

```sh
python ink-server/prepare_review.py mathwriting-2024-excerpt.tgz board-samples-mathwriting-valid.json
```

Open the resulting JSON in **Review handwriting**. This reads only the 100 validation items, preserves stroke order and uses the normalized labels in board notation. Keep these samples separate from training data. The archive, converted examples and reports stay outside Git and the Android package.

| Reference collection | Exact | Notation only | Token errors |
|---|---:|---:|---:|
| Ten bundled board labels before manual verification | 7/10 | 0 | 16/168 |
| MathWriting excerpt, validation split | 40/100 | 7 | 130/1,744 |

These are reference runs with the existing checkpoint. They do not measure a particular classroom's accuracy. Keep a separate verified set from the actual device for that purpose.

## Project layout

- `classroom-board/src/App.jsx` contains the canvas, selection tools, slides and math controls.
- `ink-server/server.py` receives strokes at `POST /read`. `ink-server/inkmodel.py` processes the strokes and returns LaTeX and confidence for each line.
- `classroom-board/ml/` contains the training notebook, utilities and copies of the recognition code.
- `ink-server/data/board-samples-cleaned.json` contains ten sample expressions. The server does not read this file during inference. Review the labels against the original ink before training, especially board-7 and board-8.

## Current limits

Autosave keeps one current board per browser origin. Changing the port or hostname opens separate board and handwriting storage. Undo history, open graphs, uncommitted edits and unfinished practice attempts stay in memory. Clearing browser storage can remove both the saved board and the samples. Confirming a sample does not retrain the model.

MathJax, math.js and Nerdamer ship with the build. Generated solution steps are unavailable. The standard desktop app still uses FastAPI for recognition. The portable Python archive needs Python on the target. The APK uses Android System WebView and includes an independent copy of the model. Lessons do not automatically synchronize between devices.

The included checkpoint is for inference. The training notebook uses MathWriting, identified there as CC BY-NC-SA 4.0. Review the dataset terms before redistribution or commercial use. Keep new classroom handwriting exports private.
