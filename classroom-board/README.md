# Classroom board

A handwriting whiteboard for teachers. Write equations with a finger, stylus or
mouse, circle them to read them, solve them, plot their graphs, and swap your
handwriting for neat typed equations.

## Run the board

    npm install
    npm run dev

Vite prints a Local and a Network address. Open the Network address on your
phone (same Wi-Fi) to try it with a finger or stylus.

## What works where

| Feature | Needs |
|---|---|
| Write, erase, colours, slides, zoom, pan, grid, undo | nothing |
| Typed equations, Plot graph, Solve | internet (loads MathJax, math.js, nerdamer from a CDN) |
| Read equation | your own model (`ml/server.py`), see below |
| Show steps, Read again | only work on the hosted claude.ai version of the board |
| Slides → Export samples | nothing (downloads `board-samples.json` when samples are available) |

The hosted version on claude.ai reads handwriting with Claude. In this local
project there is no Claude, so **Read equation needs your own model** until you
train one.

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

6. In `index.html`, remove the comment markers around the `BOARD_MODEL_URL` line.

`ml/mathwriting_loader.py` reads MathWriting InkML files into the same stroke
format the board uses.
