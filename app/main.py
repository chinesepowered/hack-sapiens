"""DataCapy web server: the API plus the static onsen UI.

Run locally:  python -m app.main   (then open http://localhost:8000)
On Databricks Apps the same command runs from app.yaml.
"""
import io
import logging
import os
import re
from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import capy, config, dbx, llm, store, voice

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("datacapy")

app = FastAPI(title=config.APP_NAME)
STORE = store.make_store()
TRACING = llm.setup_tracing()
config.PHOTO_CACHE.mkdir(parents=True, exist_ok=True)


def now_local() -> datetime:
    return datetime.now(ZoneInfo(config.TZ)).replace(tzinfo=None, microsecond=0)


def public(m: dict) -> dict:
    out = dict(m)
    out["photo_url"] = f"/api/photo/{m['id']}" if m.get("image_path") else None
    return out


def shrink(raw: bytes) -> bytes:
    from PIL import Image, ImageOps

    try:
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw)))
    except Exception:
        raise HTTPException(415, "Capy can only read JPEG or PNG photos")
    img = img.convert("RGB")
    img.thumbnail((1280, 1280))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=85)
    return buf.getvalue()


def exif_time(raw: bytes) -> datetime | None:
    try:
        from PIL import Image

        ex = Image.open(io.BytesIO(raw)).getexif()
        s = ex.get_ifd(0x8769).get(36867) or ex.get(306)
        return datetime.strptime(s, "%Y:%m:%d %H:%M:%S") if s else None
    except Exception:
        return None


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    log.exception("Unhandled error on %s", request.url.path)
    return JSONResponse({"detail": str(exc)[:400]}, status_code=500)


@app.get("/api/health")
def health():
    info = {"app": config.APP_NAME, "store": STORE.kind, "table": STORE.where(), "databricks": dbx.enabled(),
            "offline": config.OFFLINE,
            "genie": bool(config.GENIE_SPACE_ID) and dbx.enabled(), "tracing": TRACING,
            "voice": "elevenlabs" if config.ELEVENLABS_API_KEY else "browser", "errors": []}
    try:
        STORE.ensure()
    except Exception as e:
        info["errors"].append(f"store: {str(e)[:200]}")
    if llm.available():
        try:
            info["models"] = {"vision": llm.candidates("vision")[:3], "text": llm.candidates("text")[:3]}
        except Exception as e:
            info["errors"].append(f"models: {str(e)[:200]}")
    info["model_status"] = llm.status()
    return info


@app.get("/api/moments")
def list_moments():
    return {"moments": [public(m) for m in STORE.list_moments()]}


@app.post("/api/moments")
def add_moment(photo: UploadFile | None = File(None), note: str = Form(""), happened_at: str = Form("")):
    STORE.ensure()
    mid, note = store.new_id(), note.strip()
    raw = photo.file.read() if photo is not None and photo.filename else b""
    when = store.parse_ts(happened_at) or (exif_time(raw) if raw else None) or now_local()
    jpeg, image_path = None, ""
    if raw:
        jpeg = shrink(raw)
        (config.PHOTO_CACHE / f"{mid}.jpg").write_bytes(jpeg)
        if dbx.enabled():
            image_path = f"{dbx.volume_dir()}/{when:%Y-%m-%d}/{mid}.jpg"
            dbx.upload(image_path, jpeg)
        else:
            image_path = f"local:{mid}.jpg"
    if not jpeg and not note:
        raise HTTPException(400, "Send a photo or a note")
    warning = None
    try:
        rec = capy.caption(jpeg, note, when.strftime("%A %H:%M"))
    except Exception as e:  # keep the memory even if the model is down
        log.exception("Caption failed")
        warning = f"Capy couldn't look closely ({str(e)[:120]}), so it kept your note."
        rec = {"caption": note or "A moment from your day.", "people": "", "place": "", "objects": "", "details": note}
    m = {"id": mid, "happened_at": store.fmt_ts(when), "image_path": image_path, "note": note, **rec}
    STORE.add_moment(m)
    return {"moment": public(m), "warning": warning}


@app.delete("/api/moments/{mid}")
def delete_moment(mid: str):
    if not re.fullmatch(r"[0-9a-f]{12}", mid):
        raise HTTPException(404, "No such memory")
    m = STORE.get_moment(mid)
    STORE.delete_moment(mid)
    (config.PHOTO_CACHE / f"{mid}.jpg").unlink(missing_ok=True)
    path = str((m or {}).get("image_path") or "")
    if path.startswith("/Volumes/") and dbx.enabled():
        try:  # forget the photo too, so the captioning job doesn't bring it back
            dbx.delete(path)
        except Exception as e:
            log.warning("Could not delete %s: %s", path, e)
    return {"ok": True}


@app.get("/api/photo/{mid}")
def get_photo(mid: str):
    if not re.fullmatch(r"[0-9a-f]{12}", mid):
        raise HTTPException(404, "No such photo")
    path = config.PHOTO_CACHE / f"{mid}.jpg"
    if not path.exists():
        m = STORE.get_moment(mid)
        if not m or not str(m.get("image_path", "")).startswith("/Volumes/") or not dbx.enabled():
            raise HTTPException(404, "No such photo")
        path.write_bytes(dbx.download(m["image_path"]))
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "max-age=86400"})


class ReplayReq(BaseModel):
    count: int = 5


@app.post("/api/replay")
def replay(req: ReplayReq):
    moments = STORE.list_moments()
    today = now_local().date().isoformat()
    pool = [m for m in moments if m["happened_at"].startswith(today)] or moments
    if not pool:
        return {"questions": [], "capy_line": "My onsen is empty. Feed me a few photos from your day first."}
    questions = capy.replay(pool, max(1, min(req.count, 10)))
    by_id = {m["id"]: m for m in pool}
    for q in questions:
        q["photo_url"] = public(by_id[q["moment_id"]])["photo_url"]
    return {"questions": questions}


class CheckReq(BaseModel):
    question: str
    answer: str
    attempt: str


@app.post("/api/check")
def check(req: CheckReq):
    return capy.grade(req.question, req.answer, req.attempt)


class RecallReq(BaseModel):
    moment_id: str = ""
    question: str
    answer: str
    attempt: str = ""
    hints_used: int = 0
    correct: bool = False
    mode: str = "replay"


@app.post("/api/recall")
def recall(req: RecallReq):
    STORE.add_recall({**req.model_dump(), "id": store.new_id(), "recalled_at": store.fmt_ts(now_local())})
    return stats()


class AskReq(BaseModel):
    question: str
    genie: dict | None = None


@app.post("/api/genie")
def genie(req: AskReq):
    if not (dbx.enabled() and config.GENIE_SPACE_ID):
        raise HTTPException(404, "No Genie space is set up")
    return dbx.genie_ask(req.question.strip())


@app.post("/api/ask")
def ask(req: AskReq):
    q = req.question.strip()
    if not q:
        raise HTTPException(400, "Ask Capy something")
    moments = STORE.list_moments()
    if not moments:
        return {"found": False, "capy_line": "My onsen is empty. Feed me a few photos first."}
    res = capy.ask(q, moments, req.genie)
    m = STORE.get_moment(res.get("moment_id") or "")
    res["photo_url"] = public(m)["photo_url"] if m else None
    res["happened_at"] = m["happened_at"] if m else ""
    return res


@app.get("/api/stats")
def stats():
    try:
        return STORE.stats(now_local().date())
    except Exception as e:
        return {"yuzus_today": 0, "yuzus_total": 0, "attempts_today": 0, "recall_rate": None, "error": str(e)[:200]}


class SayReq(BaseModel):
    text: str


@app.post("/api/tts")
def tts(req: SayReq):
    try:
        audio = voice.tts(req.text)
    except Exception as e:  # e.g. outbound internet blocked: the browser voice takes over
        log.warning("TTS unavailable: %s", e)
        audio = None
    if not audio:
        return Response(status_code=204)
    return Response(content=audio, media_type="audio/mpeg")


app.mount("/", StaticFiles(directory=config.ROOT / "static", html=True), name="static")


def run():
    import uvicorn

    port = int(os.getenv("DATABRICKS_APP_PORT") or os.getenv("PORT") or 8000)
    uvicorn.run(app, host="0.0.0.0", port=port)


if __name__ == "__main__":
    run()
