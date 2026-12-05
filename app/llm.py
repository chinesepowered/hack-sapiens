"""Foundation Model API calls with automatic endpoint choice, fallback and MLflow tracing."""
import base64
import json
import logging
import re
import threading

from . import config, dbx

log = logging.getLogger("datacapy")

# First match wins; later ones are fallbacks if an endpoint refuses (Free Edition limits).
VISION_PREFS = [r"claude-sonnet", r"claude-haiku", r"gemini-.*flash", r"claude-opus", r"gemini",
                r"llama-4", r"gemma-3", r"gpt-5", r"kimi", r"glm"]
TEXT_PREFS = [r"claude-haiku", r"claude-sonnet", r"gemini-.*flash", r"gpt-oss-120b", r"llama-3-3-70b",
              r"llama-4", r"gpt-5", r"claude-opus", r"gemini", r"qwen"]

_lock = threading.Lock()
_cands: dict[str, list[str]] = {}
_client = None
_last_error: str | None = None


def available() -> bool:
    return dbx.enabled()


def _rank(names: list[str], prefs: list[str]) -> list[str]:
    out: list[str] = []
    for pat in prefs:
        for name in sorted(names, reverse=True):  # newer versions sort first
            if re.search(pat, name) and name not in out:
                out.append(name)
    return out


def candidates(kind: str) -> list[str]:
    with _lock:
        if kind not in _cands:
            forced = config.VISION_MODEL if kind == "vision" else config.TEXT_MODEL
            try:
                names = dbx.chat_endpoints()
            except Exception as e:
                log.warning("Could not list serving endpoints: %s", e)
                names = []
            ranked = _rank(names, VISION_PREFS if kind == "vision" else TEXT_PREFS)
            _cands[kind] = ([forced] if forced else []) + [n for n in ranked if n != forced]
        return list(_cands[kind])


def _oai():
    global _client
    if _client is None:
        _client = dbx.client().serving_endpoints.get_open_ai_client()
    return _client


def _text_of(message) -> str:
    content = message.content
    if isinstance(content, str):
        return content
    if isinstance(content, list):  # some endpoints return reasoning + text parts
        parts = []
        for p in content:
            kind = p.get("type") if isinstance(p, dict) else getattr(p, "type", None)
            text = p.get("text") if isinstance(p, dict) else getattr(p, "text", None)
            if text and kind in (None, "text", "output_text"):
                parts.append(text)
        return "".join(parts)
    return str(content or "")


def complete(messages: list[dict], kind: str = "text", max_tokens: int = 900, temperature: float = 0.4) -> str:
    global _last_error
    cands = candidates(kind)
    if not cands:
        raise RuntimeError("No chat model endpoints found in this workspace (check the Serving page)")
    last = None
    for model in cands:
        try:
            resp = _oai().chat.completions.create(
                model=model, messages=messages, max_tokens=max_tokens, temperature=temperature
            )
            text = _text_of(resp.choices[0].message)
            if not text.strip():
                raise RuntimeError("empty response")
            with _lock:  # remember the endpoint that works
                lst = _cands[kind]
                if lst[0] != model:
                    lst.remove(model)
                    lst.insert(0, model)
            _last_error = None
            return text
        except Exception as e:
            last = e
            log.warning("Model %s failed: %s", model, str(e)[:300])
    _last_error = str(last)[:300]
    raise RuntimeError(f"All model endpoints failed. Last error: {last}")


def parse_json(text: str) -> dict:
    t = text.strip()
    t = re.sub(r"^```(?:json)?\s*", "", t)
    t = re.sub(r"\s*```$", "", t)
    try:
        return json.loads(t)
    except json.JSONDecodeError:
        pass
    m = re.search(r"\{.*\}", t, re.S)
    if m:
        try:
            return json.loads(m.group(0))
        except json.JSONDecodeError:
            pass
    raise ValueError("The model did not return JSON")


def complete_json(system: str, user, kind: str = "text", max_tokens: int = 900) -> dict:
    messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
    text = complete(messages, kind=kind, max_tokens=max_tokens)
    try:
        return parse_json(text)
    except ValueError:
        messages += [{"role": "assistant", "content": text},
                     {"role": "user", "content": "Reply again with only the JSON object."}]
        return parse_json(complete(messages, kind=kind, max_tokens=max_tokens))


def image_part(jpeg: bytes) -> dict:
    return {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + base64.b64encode(jpeg).decode()}}


def status() -> dict:
    return {"text": (_cands.get("text") or [None])[0], "vision": (_cands.get("vision") or [None])[0],
            "error": _last_error}


# ---------- MLflow tracing: every model call shows up in the Databricks experiment ----------

def setup_tracing() -> bool:
    if not dbx.enabled():
        return False
    try:
        import mlflow

        mlflow.set_tracking_uri("databricks")
        mlflow.set_experiment(config.MLFLOW_EXPERIMENT)
        mlflow.openai.autolog()
        return True
    except Exception as e:
        log.warning("MLflow tracing is off: %s", e)
        return False


def traced(name: str):
    def deco(fn):
        try:
            import mlflow

            return mlflow.trace(name=name)(fn)
        except Exception:
            return fn

    return deco
