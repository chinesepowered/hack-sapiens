"""Feed the sample day's photos and notes to a running DataCapy server, the same way the UI does.

    python -m demo.feed http://localhost:8000

With a Databricks workspace connected, the vision model captions each photo for real and the
moments land in Delta. Use --extra to also send the demo-table photo.
"""
import argparse
import json
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx

DAY = Path(__file__).resolve().parent / "sample_day"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("url", nargs="?", default="http://localhost:8000")
    ap.add_argument("--date", help="Day to file the moments under (YYYY-MM-DD). Default: today.")
    ap.add_argument("--tz", default="America/Los_Angeles")
    ap.add_argument("--extra", action="store_true")
    args = ap.parse_args()
    day = args.date or datetime.now(ZoneInfo(args.tz)).date().isoformat()
    sample = json.loads((DAY / "day.json").read_text())
    items = sample["moments"] + ([sample["extra"]] if args.extra else [])
    with httpx.Client(base_url=args.url.rstrip("/"), timeout=180) as client:
        for item in items:
            with open(DAY / item["photo"], "rb") as f:
                r = client.post("/api/moments", files={"photo": (item["photo"], f, "image/jpeg")},
                                data={"note": item["note"], "happened_at": f"{day}T{item['time']}"})
            r.raise_for_status()
            body = r.json()
            print(f"{item['time']}  {body['moment']['caption']}" + (f"  ({body['warning']})" if body.get("warning") else ""))


if __name__ == "__main__":
    main()
