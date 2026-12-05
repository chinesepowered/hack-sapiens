"""Where memories live: Delta tables through the SQL warehouse, or a local JSON file offline."""
import json
import threading
import time
import uuid
from datetime import date, datetime
from pathlib import Path

from . import config, dbx

MOMENT_COLS = ["id", "happened_at", "image_path", "caption", "people", "place", "objects", "details", "note"]
RECALL_COLS = ["id", "moment_id", "question", "answer", "attempt", "hints_used", "correct", "mode", "recalled_at"]


def new_id() -> str:
    return uuid.uuid4().hex[:12]


def parse_ts(value) -> datetime | None:
    if not value:
        return None
    if isinstance(value, datetime):
        return value.replace(tzinfo=None)
    s = str(value).strip().replace("Z", "").replace("T", " ")
    for fmt in ("%Y-%m-%d %H:%M:%S.%f", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M"):
        try:
            return datetime.strptime(s[:26], fmt)
        except ValueError:
            pass
    return None


def fmt_ts(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%S")


def setup_sql(c: str, s: str, v: str) -> list[str]:
    """DDL for the schema, photo volume and two tables (also in notebooks/setup.sql)."""
    return [
        f"CREATE SCHEMA IF NOT EXISTS {c}.{s} COMMENT 'DataCapy: memories of my day'",
        f"CREATE VOLUME IF NOT EXISTS {c}.{s}.{v} COMMENT 'Photos fed to Capy'",
        f"""CREATE TABLE IF NOT EXISTS {c}.{s}.moments (
  id STRING COMMENT 'Moment id',
  happened_at TIMESTAMP COMMENT 'When it happened, in local wall-clock time',
  image_path STRING COMMENT 'Photo location in the Unity Catalog volume',
  caption STRING COMMENT 'One-sentence description of the moment',
  people STRING COMMENT 'Who was there: names if known, otherwise short descriptions',
  place STRING COMMENT 'Where it happened',
  objects STRING COMMENT 'Notable objects, comma-separated',
  details STRING COMMENT 'Quizzable details: visible text, numbers, colors, food, what was on screen',
  note STRING COMMENT 'Note the user typed or said',
  created_at TIMESTAMP COMMENT 'When Capy stored it'
) COMMENT 'One row per moment of the user''s day, captioned by a vision model'""",
        f"""CREATE TABLE IF NOT EXISTS {c}.{s}.recalls (
  id STRING COMMENT 'Recall attempt id',
  moment_id STRING COMMENT 'The moment being recalled (moments.id)',
  question STRING COMMENT 'What Capy asked',
  answer STRING COMMENT 'The true answer',
  attempt STRING COMMENT 'What the user answered',
  hints_used INT COMMENT 'Hints used before answering, 0 to 3',
  correct BOOLEAN COMMENT 'True when the user recalled it; each one is a yuzu in the onsen',
  mode STRING COMMENT 'replay (evening quiz) or ask (hint-first search)',
  recalled_at TIMESTAMP COMMENT 'When, in local wall-clock time'
) COMMENT 'Every recall attempt the user made with Capy'""",
    ]


def _stats(recalls: list[dict], today: date) -> dict:
    t = today.isoformat()
    todays = [r for r in recalls if str(r.get("recalled_at", "")).startswith(t)]
    ok_today = sum(1 for r in todays if r.get("correct"))
    return {
        "yuzus_today": ok_today,
        "yuzus_total": sum(1 for r in recalls if r.get("correct")),
        "attempts_today": len(todays),
        "recall_rate": round(ok_today / len(todays), 2) if todays else None,
    }


class LocalStore:
    kind = "local"

    def __init__(self, path: Path):
        self.path = path
        self.lock = threading.Lock()
        path.parent.mkdir(parents=True, exist_ok=True)
        self.data = json.loads(path.read_text()) if path.exists() else {"moments": [], "recalls": []}

    def where(self) -> str:
        try:
            return str(self.path.relative_to(config.ROOT))
        except ValueError:
            return str(self.path)

    def ensure(self) -> None:
        return None

    def _save(self) -> None:
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data, indent=1, ensure_ascii=False))
        tmp.replace(self.path)

    def add_moment(self, m: dict) -> dict:
        with self.lock:
            self.data["moments"].append({k: m.get(k, "") for k in MOMENT_COLS})
            self._save()
        return m

    def list_moments(self) -> list[dict]:
        return sorted(self.data["moments"], key=lambda m: m["happened_at"])

    def get_moment(self, mid: str) -> dict | None:
        return next((m for m in self.data["moments"] if m["id"] == mid), None)

    def delete_moment(self, mid: str) -> None:
        with self.lock:
            self.data["moments"] = [m for m in self.data["moments"] if m["id"] != mid]
            self._save()

    def add_recall(self, r: dict) -> None:
        with self.lock:
            self.data["recalls"].append({k: r.get(k) for k in RECALL_COLS})
            self._save()

    def stats(self, today: date) -> dict:
        return _stats(self.data["recalls"], today)


class DeltaStore:
    kind = "delta"

    def __init__(self):
        c, s = config.CATALOG, config.SCHEMA
        self.moments_t, self.recalls_t = f"{c}.{s}.moments", f"{c}.{s}.recalls"
        self.lock = threading.Lock()
        self._ready = False
        self._cache: list[dict] | None = None
        self._cache_at = 0.0

    def where(self) -> str:
        return self.moments_t

    def ensure(self) -> None:
        if self._ready:
            return
        with self.lock:
            if not self._ready:
                try:  # tables already there (e.g. made by notebooks/setup.sql): no DDL needed
                    dbx.sql(f"SELECT 1 FROM {self.moments_t} LIMIT 0")
                    dbx.sql(f"SELECT 1 FROM {self.recalls_t} LIMIT 0")
                except Exception:
                    for stmt in setup_sql(config.CATALOG, config.SCHEMA, config.VOLUME):
                        dbx.sql(stmt)
                self._ready = True

    @staticmethod
    def _row(r: dict) -> dict:
        out = {k: (r.get(k) or "") for k in MOMENT_COLS}
        ts = parse_ts(r.get("happened_at"))
        out["happened_at"] = fmt_ts(ts) if ts else ""
        return out

    def add_moment(self, m: dict) -> dict:
        self.ensure()
        params = {k: m.get(k, "") for k in MOMENT_COLS}
        params["happened_at"] = parse_ts(m["happened_at"])
        cols = ", ".join(MOMENT_COLS)
        vals = ", ".join(f":{k}" for k in MOMENT_COLS)
        dbx.sql(f"INSERT INTO {self.moments_t} ({cols}, created_at) VALUES ({vals}, current_timestamp())", params)
        if self._cache is not None:
            self._cache = sorted(self._cache + [self._row(params)], key=lambda x: x["happened_at"])
        return m

    def list_moments(self) -> list[dict]:
        if self._cache is not None and time.time() - self._cache_at < 30:
            return self._cache
        self.ensure()
        rows = dbx.sql(f"SELECT {', '.join(MOMENT_COLS)} FROM {self.moments_t} ORDER BY happened_at")
        self._cache, self._cache_at = [self._row(r) for r in rows], time.time()
        return self._cache

    def get_moment(self, mid: str) -> dict | None:
        return next((m for m in self.list_moments() if m["id"] == mid), None)

    def delete_moment(self, mid: str) -> None:
        dbx.sql(f"DELETE FROM {self.moments_t} WHERE id = :id", {"id": mid})
        if self._cache is not None:
            self._cache = [m for m in self._cache if m["id"] != mid]

    def add_recall(self, r: dict) -> None:
        self.ensure()
        p = {c: r.get(c) for c in RECALL_COLS}
        p["recalled_at"] = parse_ts(r["recalled_at"])
        p["hints_used"] = int(r.get("hints_used") or 0)
        p["correct"] = bool(r.get("correct"))
        dbx.sql(
            f"INSERT INTO {self.recalls_t} ({', '.join(RECALL_COLS)}) "
            f"VALUES ({', '.join(':' + c for c in RECALL_COLS)})",
            p,
        )

    def stats(self, today: date) -> dict:
        self.ensure()
        rows = dbx.sql(
            f"""SELECT count_if(correct) AS yuzus_total,
                       count_if(correct AND to_date(recalled_at) = :today) AS yuzus_today,
                       count_if(to_date(recalled_at) = :today) AS attempts_today
                FROM {self.recalls_t}""",
            {"today": today},
        )
        r = rows[0] if rows else {}
        n_today, ok_today = int(r.get("attempts_today") or 0), int(r.get("yuzus_today") or 0)
        return {
            "yuzus_today": ok_today,
            "yuzus_total": int(r.get("yuzus_total") or 0),
            "attempts_today": n_today,
            "recall_rate": round(ok_today / n_today, 2) if n_today else None,
        }


def make_store():
    if dbx.enabled() and config.WAREHOUSE_ID:
        return DeltaStore()
    return LocalStore(config.DATA_DIR / "store.json")
