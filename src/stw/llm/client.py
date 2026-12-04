"""Ollama structured-output client (SPEC 6.1, 6.3, 3.4).

Validate → repair → retry (≤ 3) → fallback. Every call logs model, prompt,
raw output, repairs and a cache key; re-runs load the cached validated
object instead of re-asking the model (SPEC 3.4).
"""

import hashlib
import json
from pathlib import Path
from typing import Optional

import ollama
from pydantic import BaseModel, ValidationError

from .config import DEFAULT_MODEL, DEFAULT_OPTIONS, MAX_RETRIES, THINK
from .context import estimate_tokens


class LLMCallError(RuntimeError):
    pass


def _cache_key(model, schema_cls, system, user):
    payload = f"{model}|{schema_cls.__name__}|{system}|{user}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]


def ask(schema_cls, system, user, model=DEFAULT_MODEL, seed=0, temp=None,
        num_predict=None, think=THINK, retries=MAX_RETRIES, cache_dir=None,
        fallback=None, client=None, keep_alive="30m"):
    """Return (validated object, log dict). `client` overrides ollama.chat
    for offline tests. Raises LLMCallError if no fallback is provided."""
    cache_dir = Path(cache_dir) if cache_dir else None
    if cache_dir:
        cache_dir.mkdir(parents=True, exist_ok=True)
    key = _cache_key(model, schema_cls, system, user)
    cached = cache_dir / f"{key}.json" if cache_dir else None
    if cached and cached.exists():
        return schema_cls.model_validate_json(cached.read_text(encoding="utf-8")), {
            "cache": "hit", "key": key, "repairs": [],
        }

    options = dict(DEFAULT_OPTIONS)
    if temp is not None:
        options["temperature"] = temp
    if num_predict is not None:
        options["num_predict"] = num_predict
    options["seed"] = seed
    chat = client or ollama.chat
    messages = [
        {"role": "system", "content": system},
        {"role": "user", "content": user},
    ]
    log = {
        "model": model, "key": key, "repairs": [], "cache": "miss",
        "est_tokens": estimate_tokens(system + "\n" + user),
    }
    for attempt in range(retries + 1):
        try:
            response = chat(
                model=model, messages=messages,
                format=schema_cls.model_json_schema(),
                options=options, think=think, keep_alive=keep_alive,
            )
            raw = response.message.content
            log["raw"] = raw
            obj = schema_cls.model_validate_json(raw)
            log["attempts"] = attempt + 1
            if cached:
                cached.write_text(obj.model_dump_json(indent=2), encoding="utf-8")
            return obj, log
        except (ValidationError, ValueError, AttributeError) as exc:
            log["repairs"].append(str(exc)[:300])
            messages.append({"role": "user", "content":
                f"Your last output failed validation: {exc}\nReturn corrected JSON only."})
    if fallback is not None:
        log["fallback"] = True
        return fallback, log
    raise LLMCallError(f"{schema_cls.__name__} invalid after {retries + 1} attempts: {log['repairs'][-1]}")


def write_call_log(path, log, system, user):
    """Append one audit line per LLM call (SPEC 3.4)."""
    line = {
        "key": log.get("key"), "model": log.get("model"),
        "prompt": {"system": system[:1000], "user": user[:2000]},
        "raw": log.get("raw", "")[:2000], "repairs": log.get("repairs", []),
        "attempts": log.get("attempts"), "cache": log.get("cache"),
        "est_tokens": log.get("est_tokens"), "context": log.get("context"),
    }
    with open(path, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(line, ensure_ascii=False) + "\n")
