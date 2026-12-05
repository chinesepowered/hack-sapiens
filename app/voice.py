"""Capy's voice through ElevenLabs text-to-speech. The browser speaks instead when this is off."""
import httpx

from . import config

_cache: dict[str, bytes] = {}


def tts(text: str) -> bytes | None:
    if not config.ELEVENLABS_API_KEY:
        return None
    text = text.strip()[:600]
    if text in _cache:
        return _cache[text]
    r = httpx.post(
        f"https://api.elevenlabs.io/v1/text-to-speech/{config.ELEVENLABS_VOICE_ID}",
        params={"output_format": "mp3_44100_128"},
        headers={"xi-api-key": config.ELEVENLABS_API_KEY, "accept": "audio/mpeg"},
        json={"text": text, "model_id": config.ELEVENLABS_MODEL,
              "voice_settings": {"stability": 0.6, "similarity_boost": 0.75}},
        timeout=20,
    )
    r.raise_for_status()
    if len(_cache) > 200:
        _cache.clear()
    _cache[text] = r.content
    return r.content
