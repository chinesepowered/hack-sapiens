# Databricks notebook source
# MAGIC %md
# MAGIC # DataCapy: caption photos dropped into the Volume
# MAGIC
# MAGIC Photos don't have to go through the app. Drop JPEG or PNG files anywhere under
# MAGIC `/Volumes/<catalog>/<schema>/<volume>` (for example straight from your phone's camera roll), and this
# MAGIC notebook turns each new one into a moment Capy can quiz you on.
# MAGIC
# MAGIC It reuses the app's own code: `app.capy.caption` for the vision model call (traced to MLflow) and
# MAGIC `app.store.DeltaStore` for the insert, so rows look exactly like the ones the app writes.
# MAGIC Photos whose path is already in `moments` are skipped, so it is safe to run again and again.
# MAGIC
# MAGIC **Run it as a Lakeflow Job**: open this notebook from a Git folder of the DataCapy repo, then
# MAGIC create a job with one notebook task on serverless compute. Schedule it (say, every evening before
# MAGIC replay time) or give it a file arrival trigger on the Volume path.

# COMMAND ----------

# MAGIC %pip install -q "openai>=1.40" "databricks-sdk>=0.60" "pillow>=10.0"

# COMMAND ----------

dbutils.library.restartPython()

# COMMAND ----------

dbutils.widgets.text("catalog", "workspace", "Catalog")
dbutils.widgets.text("schema", "datacapy", "Schema")
dbutils.widgets.text("volume", "photos", "Volume")
dbutils.widgets.text("warehouse_id", "", "SQL warehouse ID (blank: the first one)")
dbutils.widgets.text("timezone", "America/Los_Angeles", "Your time zone")
dbutils.widgets.text("max_photos", "50", "Most photos per run")

# COMMAND ----------

import os
import sys

from databricks.sdk import WorkspaceClient

w = WorkspaceClient()  # notebook auth: runs as you, or as the job's run-as identity
warehouse_id = dbutils.widgets.get("warehouse_id").strip() or next(iter(w.warehouses.list())).id

# app/config.py reads these at import time, so set them before importing the app.
os.environ.update({
    "DATABRICKS_HOST": w.config.host,
    "DATABRICKS_WAREHOUSE_ID": warehouse_id,
    "DATACAPY_CATALOG": dbutils.widgets.get("catalog").strip(),
    "DATACAPY_SCHEMA": dbutils.widgets.get("schema").strip(),
    "DATACAPY_VOLUME": dbutils.widgets.get("volume").strip(),
    "DATACAPY_TZ": dbutils.widgets.get("timezone").strip(),
})
os.environ.pop("DATACAPY_OFFLINE", None)

# This notebook lives in <repo>/notebooks, so the repo root (with the app package) is one folder up.
repo_root = os.path.abspath(os.path.join(os.getcwd(), ".."))
if repo_root not in sys.path:
    sys.path.insert(0, repo_root)

from app import capy, config, dbx, llm, store  # noqa: E402

STORE = store.make_store()
assert STORE.kind == "delta", "Expected the Delta store: check DATABRICKS_HOST and the warehouse ID"
print("Tracing to MLflow:", llm.setup_tracing())
print("Volume:", dbx.volume_dir(), "| table:", STORE.where(), "| warehouse:", warehouse_id)

# COMMAND ----------

import io
import time
from datetime import datetime
from zoneinfo import ZoneInfo

from PIL import Image, ImageOps

PHOTO_TYPES = (".jpg", ".jpeg", ".png")


def photos(directory: str):
    """Every JPEG/PNG under the Volume, including date folders like 2026-12-05/."""
    for entry in w.files.list_directory_contents(directory):
        if entry.is_directory:
            yield from photos(entry.path.rstrip("/"))
        elif (entry.path or "").lower().endswith(PHOTO_TYPES):
            yield entry


def shrink(raw: bytes) -> bytes:
    """Same as the app: upright, at most 1280 px, JPEG."""
    img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
    img.thumbnail((1280, 1280))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=85)
    return buf.getvalue()


def taken_at(raw: bytes, modified_ms) -> datetime:
    """When the photo was taken (EXIF), else when the file was written; local wall-clock time."""
    try:
        exif = Image.open(io.BytesIO(raw)).getexif()
        stamp = exif.get_ifd(0x8769).get(36867) or exif.get(306)  # DateTimeOriginal, then DateTime
        if stamp:
            return datetime.strptime(str(stamp).strip(), "%Y:%m:%d %H:%M:%S")
    except Exception:
        pass
    seconds = (modified_ms or time.time() * 1000) / 1000
    return datetime.fromtimestamp(seconds, ZoneInfo(config.TZ)).replace(tzinfo=None, microsecond=0)


# COMMAND ----------

known = {m["image_path"] for m in STORE.list_moments()}
limit = int(dbutils.widgets.get("max_photos") or 50)
new = [e for e in photos(dbx.volume_dir()) if e.path not in known][:limit]
print(f"{len(new)} new photo(s) to caption ({len(known)} moments already stored)")

done, failed = 0, []
for entry in new:
    try:
        raw = dbx.download(entry.path)
        when = taken_at(raw, entry.last_modified)
        record = capy.caption(shrink(raw), "", when.strftime("%A %H:%M"))
        moment = {"id": store.new_id(), "happened_at": store.fmt_ts(when), "image_path": entry.path,
                  "note": "", **record}
        STORE.add_moment(moment)
        done += 1
        print(f"{moment['happened_at']}  {entry.path}\n    {record['caption']}")
    except Exception as e:  # keep going; report at the end
        failed.append((entry.path, str(e)[:300]))
        print(f"FAILED {entry.path}: {str(e)[:300]}")

print(f"Captioned {done} photo(s); {len(failed)} failed.")

# COMMAND ----------

display(spark.sql(
    f"SELECT happened_at, caption, people, place, details, image_path FROM {STORE.where()} "
    "ORDER BY happened_at DESC LIMIT 20"
))

# COMMAND ----------

if failed:  # make the job run show as failed so someone looks
    raise RuntimeError(f"{len(failed)} photo(s) could not be captioned: {failed[:3]}")
