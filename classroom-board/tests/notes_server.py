"""Isolated classroom simulator. A test PDF cannot leave the loopback interface."""
from pathlib import Path
import sys

import uvicorn
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent / "ink-server"))
import notes
import notes_core

notes.lan_addresses = lambda: ["127.0.0.1"]
notes_core.PORT = 0
app = FastAPI()
app.include_router(notes.router)
app.mount("/", StaticFiles(directory=ROOT / "dist", html=True))

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8026, access_log=False)
