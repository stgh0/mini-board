# Mini-Board

A classroom whiteboard for writing by hand, selecting equations, editing recognized LaTeX, graphing and solving. The board runs in the browser. A local FastAPI service reads pen strokes with a PyTorch model.

## Run locally

Use two terminals from the repository root. Install Python with pip and Node.js with npm first.

**1. Start the recognizer**

```sh
cd ink-server
python -m pip install fastapi uvicorn torch numpy
python -m uvicorn server:app --host 127.0.0.1 --port 8000
```

Check [health](http://127.0.0.1:8000/health) or open the [API docs](http://127.0.0.1:8000/docs). The server loads the included `ink_ctc.pt` on startup. Set `INK_MODEL` to use another compatible checkpoint.

**2. Start the board**

```sh
cd classroom-board
npm ci
npm run dev
```

Open the local address printed by Vite, normally [localhost:5173](http://localhost:5173). Write an equation, choose **Select**, circle the strokes and choose **Read equation**. Check the transcription before using it.

## Phase 1 board controls

The right toolbar keeps **Erase**, **Select**, **Pan** and **Undo** one tap away. Tap a category to open its settings. Tap it again or press Escape to close.

- **Pen** switches to writing and offers five ink colors.
- **Zoom** changes magnification. Tap the percentage to reset zoom and pan.
- **Board** switches between white, green and black, toggles the grid or clears the current slide. The background applies to all slides in the current session. Existing strokes and typed equations adjust for contrast.
- **Slides** moves between slides, adds a slide and offers sample export when handwriting samples are available.

## Project layout

- `classroom-board/src/App.jsx` contains the canvas, selection tools, slides and math controls.
- `ink-server/server.py` receives strokes at `POST /read`. `ink-server/inkmodel.py` processes the strokes and returns LaTeX and confidence for each line.
- `classroom-board/ml/` contains the training notebook, utilities and copies of the recognition code.
- `ink-server/data/board-samples-cleaned.json` contains ten sample expressions. The server does not read this file during inference. Review the labels against the original ink before training, especially board-7 and board-8.

## Current limits

Slides live in browser memory. Export downloads handwriting samples, not a saved lecture. The default recognition URL assumes the browser and API run on the same computer. Separate devices do not synchronize boards. MathJax, math.js and Nerdamer load from CDNs. Read again and Show steps require the hosted Claude integration.

The included checkpoint is for inference. The training notebook uses MathWriting, identified there as CC BY-NC-SA 4.0. Review the dataset terms before redistribution or commercial use. Keep new classroom handwriting exports private.
