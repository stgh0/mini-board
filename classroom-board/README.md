# Classroom board

A handwriting whiteboard for teachers. Write equations with a finger, stylus or
mouse, circle them to read them, solve them, plot their graphs, and swap your
handwriting for neat typed equations.

## Run the board offline

Follow [the one-time setup and lecture instructions](../README.md). Vite bundles the browser builds of MathJax, math.js and Nerdamer into `dist/assets`. Start the FastAPI server after the build so it can serve the UI and `/read` from the same origin.

## Development

For live editing, start the recognizer on port 8000 from the repository root:

    python -m uvicorn server:app --app-dir ink-server --host 127.0.0.1 --port 8000

In a second terminal, run `npm ci` once and `npm run dev` in `classroom-board`. Open the URL printed by Vite. Both development and preview proxy `/read` to the local recognizer. If you opt into LAN access with `npm run dev -- --host`, the proxy also exposes recognition to devices on that network.

## Offline regression tests

Run `npm test` for board backup round trips, file validation, scoring, repeated-variable suggestions, practice progress and sample storage tests.

With the built board running and Chrome installed, run from this folder:

    npm run test:offline -- http://127.0.0.1:8011
    npm run test:recovery -- http://127.0.0.1:8011

The check uses a new browser profile, disables caching and blocks requests outside the local origin. It exercises zoom reset, the real recognizer, typesetting, graphing, solving, a simulated read failure and verified sample export. It also checks all ten repository samples and confirms that reviewing a file does not overwrite the device collection. A simulated `xx+1=y` response then exercises both correction choices, practice collection and raw evaluation independently of the installed checkpoint. To test live development, pass the Vite URL instead. Set `BOARD_BROWSER=msedge` to use an installed Edge browser.

The recovery test uses a disposable Chrome profile. It checks reload, close and reopen, original strokes and equations, file import, undo, stale tabs, storage failure and damaged records. In IndexedDB, the `mini-board` database stores the current lesson in the `lesson` object store. Each save updates the revision, settings and changed slides in one transaction. Practice samples remain in local storage under `board-samples`.

For sharing, use the repository's `ink-server/server.py`. The training notebook's standalone server only supports recognition. Vite proxies both routes to port 8000 by default. Set `BOARD_API` to the local backend URL to use another port. Keep Vite and the teacher API on localhost. Only the temporary download listener needs a classroom address.

Run `python -B ../ink-server/test_notes.py` for teacher access and expiration tests. For an isolated QR check, build the frontend, run `python -B tests/notes_server.py` and run `npm run test:notes` from another terminal. The test only uses loopback, decodes the generated QR, checks the PDF on a separate browser profile, and verifies old links stop working.

## Train your own recognizer (folder `ml/`)

1. Upload `ml/train_ink_model.ipynb` to Google Colab (Runtime, T4 GPU).
2. First run it as is (`FULL_DATA = False`) to check every step works.
3. Set `FULL_DATA = True` and run all cells. It downloads MathWriting
   (2.9 GB, licence CC BY-NC-SA 4.0, non-commercial) and trains for hours.
   A checkpoint is saved after every epoch.
4. Optionally use **Slides → Export samples** to save your collected
   handwriting as `board-samples.json`, then set `UPLOAD_OWN_SAMPLES = True`
   in the notebook.
5. Download the checkpoint as `ink_ctc.pt`. Put it with `ml/inkmodel.py` and
   `ml/server.py`, then:

       pip install fastapi uvicorn torch numpy
       cd ml
       uvicorn server:app --port 8000

6. Run the Vite development server as described above. Its proxy uses the recognizer on port 8000.

`ml/mathwriting_loader.py` reads MathWriting InkML files into the same stroke
format the board uses.
