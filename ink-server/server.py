"""Small server that lets the board read handwriting with your trained model.

    pip install fastapi uvicorn torch numpy
    # put ink_ctc.pt (from the Colab notebook) and inkmodel.py next to this file
    uvicorn server:app --port 8000

Run npm ci and npm run build in classroom-board before starting the server
to serve the offline UI at the same address as the recognition API.

The board sends the circled strokes; the server answers one LaTeX line per
written line, each with a confidence between 0 and 1.
"""
import os
from pathlib import Path

import torch
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import inkmodel
from notes import router as notes_router

HERE = Path(__file__).resolve().parent
CHECKPOINT = os.environ.get("INK_MODEL", HERE / "ink_ctc.pt")
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
model, vocab = inkmodel.load_checkpoint(CHECKPOINT, DEVICE)

app = FastAPI()
app.include_router(notes_router)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


class Ink(BaseModel):
    strokes: list[list[list[float]]]  # strokes -> points -> [x, y]


@app.post("/read")
def read(ink: Ink):
    return {"lines": inkmodel.read_expression(model, vocab, ink.strokes, DEVICE)}


@app.get("/health")
def health():
    return {"ok": True, "tokens": len(vocab)}


# Keep the training template usable as an API alone. Mount the compiled UI
# last so that /read, /health and the API docs take precedence.
DIST = (HERE.parent if HERE.name == "ml" else HERE.parent / "classroom-board") / "dist"
if (DIST / "index.html").is_file():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="board")
