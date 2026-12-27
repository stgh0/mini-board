"""Local FastAPI controls for the temporary classroom notes server."""
from urllib.parse import unquote

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from notes_core import MAX_BYTES, Notes, lan_addresses, local_teacher


def teacher_only(request: Request, response: Response):
    if not request.client or not local_teacher(request.client.host, request.headers):
        raise HTTPException(403, "Open sharing on the teacher's local board.")
    response.headers["Cache-Control"] = "no-store"


notes = Notes(HTTPException)
router = APIRouter(prefix="/api/notes", dependencies=[Depends(teacher_only)])


@router.get("")
def state():
    return {"addresses": lan_addresses(), "active": notes.status()}


@router.post("")
async def start(request: Request, address: str):
    title = unquote(request.headers.get("x-notes-title", ""))
    if address not in lan_addresses():
        raise HTTPException(400, "Choose an available classroom Wi-Fi address.")
    if not title.strip() or len(title) > 80 or not title.isprintable():
        raise HTTPException(400, "Use a lesson title of 1 to 80 characters.")
    if request.headers.get("content-type") != "application/pdf":
        raise HTTPException(415, "Choose a PDF.")
    pdf = bytearray()
    async for chunk in request.stream():
        if len(pdf) + len(chunk) > MAX_BYTES:
            raise HTTPException(413, "PDF exceeds 25 MB. Share fewer slides or download a copy.")
        pdf.extend(chunk)
    if not pdf.startswith(b"%PDF-") or b"%%EOF" not in pdf[-1024:]:
        raise HTTPException(400, "The PDF is incomplete.")
    return notes.start(address, title.strip(), bytes(pdf))


@router.post("/renew")
def renew(session: str):
    return notes.renew(session)


@router.delete("")
def stop(session: str):
    notes.stop(session)
    return {"active": None}
