"""Small server that lets the board read handwriting with your trained model.

    pip install fastapi uvicorn torch numpy
    # put ink_ctc.pt (from the Colab notebook) and inkmodel.py next to this file
    uvicorn server:app --port 8000

Then, in the board project's index.html, add before the app script:

    <script>window.BOARD_MODEL_URL = "http://localhost:8000/read";</script>

The board sends the circled strokes; the server answers one LaTeX line per
written line, each with a confidence between 0 and 1.
"""
import os

import torch
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

import inkmodel

CHECKPOINT = os.environ.get("INK_MODEL", "ink_ctc.pt")
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
model, vocab = inkmodel.load_checkpoint(CHECKPOINT, DEVICE)

app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


class Ink(BaseModel):
    strokes: list[list[list[float]]]  # strokes -> points -> [x, y]


@app.post("/read")
def read(ink: Ink):
    return {"lines": inkmodel.read_expression(model, vocab, ink.strokes, DEVICE)}


@app.get("/health")
def health():
    return {"ok": True, "tokens": len(vocab)}
