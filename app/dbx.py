"""Thin helpers over the Databricks SDK: SQL warehouse, UC Volumes, Genie, serving endpoints.

Auth comes from the environment: DATABRICKS_HOST + DATABRICKS_TOKEN locally, and the
app's service principal when it runs as a Databricks App.
"""
import io
import logging
import os
import time
from datetime import date, datetime, timedelta
from functools import lru_cache

from . import config

log = logging.getLogger("datacapy")


def enabled() -> bool:
    return bool(os.getenv("DATABRICKS_HOST")) and not config.OFFLINE


@lru_cache(maxsize=1)
def client():
    from databricks.sdk import WorkspaceClient

    return WorkspaceClient()


# ---------- SQL warehouse ----------

def _param(name, value):
    from databricks.sdk.service.sql import StatementParameterListItem as P

    if value is None:
        return P(name=name, type="STRING")  # no value means NULL
    if isinstance(value, bool):
        return P(name=name, value="true" if value else "false", type="BOOLEAN")
    if isinstance(value, int):
        return P(name=name, value=str(value), type="INT")
    if isinstance(value, float):
        return P(name=name, value=repr(value), type="DOUBLE")
    if isinstance(value, datetime):
        return P(name=name, value=value.strftime("%Y-%m-%d %H:%M:%S"), type="TIMESTAMP")
    if isinstance(value, date):
        return P(name=name, value=value.isoformat(), type="DATE")
    return P(name=name, value=str(value), type="STRING")


def sql(statement: str, params: dict | None = None, timeout: float = 120) -> list[dict]:
    """Run one statement on the SQL warehouse; return rows as dicts of strings."""
    from databricks.sdk.service.sql import StatementState

    if not config.WAREHOUSE_ID:
        raise RuntimeError("DATABRICKS_WAREHOUSE_ID is not set")
    w = client()
    resp = w.statement_execution.execute_statement(
        statement=statement,
        warehouse_id=config.WAREHOUSE_ID,
        parameters=[_param(k, v) for k, v in (params or {}).items()] or None,
        wait_timeout="30s",
    )
    deadline = time.time() + timeout
    while resp.status and resp.status.state in (StatementState.PENDING, StatementState.RUNNING):
        if time.time() > deadline:
            raise TimeoutError("The SQL warehouse took too long to answer")
        time.sleep(1)
        resp = w.statement_execution.get_statement(resp.statement_id)
    if not resp.status or resp.status.state != StatementState.SUCCEEDED:
        err = resp.status.error.message if resp.status and resp.status.error else resp.status
        raise RuntimeError(f"SQL failed: {err}")
    if not resp.manifest or not resp.manifest.schema or not resp.manifest.schema.columns:
        return []
    cols = [c.name for c in resp.manifest.schema.columns]
    rows = list((resp.result.data_array if resp.result else None) or [])
    chunk = resp.result.next_chunk_index if resp.result else None
    while chunk:
        part = w.statement_execution.get_statement_result_chunk_n(resp.statement_id, chunk)
        rows += part.data_array or []
        chunk = part.next_chunk_index
    return [dict(zip(cols, r)) for r in rows]


# ---------- Unity Catalog volume ----------

def volume_dir() -> str:
    return f"/Volumes/{config.CATALOG}/{config.SCHEMA}/{config.VOLUME}"


def upload(path: str, data: bytes) -> None:
    client().files.upload(path, io.BytesIO(data), overwrite=True)


def download(path: str) -> bytes:
    return client().files.download(path).contents.read()


def delete(path: str) -> None:
    client().files.delete(path)


# ---------- Model serving ----------

_SKIP = ("embed", "gte", "bge", "image", "banana", "jev", "rerank", "whisper", "tts")


def chat_endpoints() -> list[str]:
    """Names of the pay-per-token chat endpoints this workspace offers."""
    names = []
    for ep in client().serving_endpoints.list():
        name = ep.name or ""
        if name.startswith("databricks-") and not any(s in name for s in _SKIP):
            names.append(name)
    return names


# ---------- Genie ----------

def genie_ask(question: str, timeout_s: int = 40) -> dict | None:
    """Ask the Genie space; return its text, SQL and up to 25 result rows."""
    if not config.GENIE_SPACE_ID:
        return None
    w = client()
    space = config.GENIE_SPACE_ID
    msg = w.genie.start_conversation_and_wait(space, question, timeout=timedelta(seconds=timeout_s))
    out = {"text": "", "sql": "", "description": "", "columns": [], "rows": []}
    message_id = msg.message_id or msg.id
    for att in msg.attachments or []:
        if att.text and att.text.content:
            out["text"] += att.text.content.strip() + "\n"
        if att.query and att.query.query:
            out["sql"] = att.query.query
            out["description"] = att.query.description or ""
            try:
                res = w.genie.get_message_attachment_query_result(
                    space, msg.conversation_id, message_id, att.attachment_id
                )
                sr = res.statement_response
                if sr and sr.manifest and sr.manifest.schema:
                    out["columns"] = [c.name for c in sr.manifest.schema.columns or []]
                    out["rows"] = ((sr.result.data_array if sr.result else None) or [])[:25]
            except Exception as e:  # the answer text is still useful without rows
                log.warning("Genie query result unavailable: %s", e)
    out["text"] = out["text"].strip()
    return out
