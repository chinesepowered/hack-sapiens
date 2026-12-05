"""Load the illustrated sample hackathon day into the local store, for offline demo mode.

    DATACAPY_OFFLINE=1 python -m demo.seed --reset
    DATACAPY_OFFLINE=1 python -m app.main          # then open http://localhost:8000

The moment records come from demo/sample_day/day.json (hand-written, not model output), so this
only writes to the local JSON store. With a Databricks workspace, use demo/feed.py instead.
"""
import argparse
import json
import shutil
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from app import config, store

DAY = Path(__file__).resolve().parent / "sample_day"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--date", help="Day to file the moments under (YYYY-MM-DD). Default: today.")
    ap.add_argument("--reset", action="store_true", help="Forget all local moments and recalls first.")
    args = ap.parse_args()

    st = store.make_store()
    if st.kind != "local":
        raise SystemExit("demo.seed only writes to the local store. Set DATACAPY_OFFLINE=1, "
                         "or use `python -m demo.feed` to caption the sample photos with your workspace's models.")
    day = args.date or datetime.now(ZoneInfo(config.TZ)).date().isoformat()
    if args.reset:
        st.data = {"moments": [], "recalls": []}
        st._save()
    config.PHOTO_CACHE.mkdir(parents=True, exist_ok=True)
    sample = json.loads((DAY / "day.json").read_text())
    for item in sample["moments"]:
        mid = store.new_id()
        shutil.copyfile(DAY / item["photo"], config.PHOTO_CACHE / f"{mid}.jpg")
        st.add_moment({"id": mid, "happened_at": f"{day}T{item['time']}:00", "image_path": f"local:{mid}.jpg",
                       "note": item["note"], **item["record"]})
    print(f"Seeded {len(sample['moments'])} sample moments on {day} into {st.where()}")


if __name__ == "__main__":
    main()
