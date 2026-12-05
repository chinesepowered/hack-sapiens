"""Settings, read from environment variables (and a local .env file, if present)."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _load_dotenv() -> None:
    path = ROOT / ".env"
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_dotenv()

APP_NAME = os.getenv("APP_NAME", "DataCapy")

# Unity Catalog locations (Free Edition ships a catalog called "workspace").
CATALOG = os.getenv("DATACAPY_CATALOG", "workspace")
SCHEMA = os.getenv("DATACAPY_SCHEMA", "datacapy")
VOLUME = os.getenv("DATACAPY_VOLUME", "photos")

WAREHOUSE_ID = os.getenv("DATABRICKS_WAREHOUSE_ID", "")
GENIE_SPACE_ID = os.getenv("DATACAPY_GENIE_SPACE_ID", "")

# Leave empty to pick the best endpoint the workspace has (see app/llm.py).
TEXT_MODEL = os.getenv("DATACAPY_TEXT_MODEL", "")
VISION_MODEL = os.getenv("DATACAPY_VISION_MODEL", "")

MLFLOW_EXPERIMENT = os.getenv("DATACAPY_MLFLOW_EXPERIMENT", "/Shared/datacapy")

ELEVENLABS_API_KEY = os.getenv("ELEVENLABS_API_KEY", "")
ELEVENLABS_VOICE_ID = os.getenv("ELEVENLABS_VOICE_ID", "JBFqnCBsd6RMkjVDRZzb")
ELEVENLABS_MODEL = os.getenv("ELEVENLABS_MODEL", "eleven_flash_v2_5")

# DATACAPY_OFFLINE=1: no Databricks calls; a local JSON store and rule-based stand-ins for the models
# (demo mode, and for working on the UI without a workspace).
OFFLINE = os.getenv("DATACAPY_OFFLINE", "") == "1"

TZ = os.getenv("DATACAPY_TZ", "America/Los_Angeles")
DATA_DIR = Path(os.getenv("DATACAPY_DATA_DIR") or ROOT / "data").resolve()
PHOTO_CACHE = DATA_DIR / "photos"
