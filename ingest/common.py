"""Shared helpers for the bronze (raw) layer: polite HTTP with retries, and raw file paths."""
import json
import time
from datetime import datetime, timezone
from pathlib import Path

import requests

BRONZE = Path(__file__).resolve().parents[1] / "data" / "bronze"
BRONZE.mkdir(parents=True, exist_ok=True)

SESSION = requests.Session()
SESSION.headers["User-Agent"] = "universal-health-dashboard/1.0 (open data pipeline)"


def get_json(url, params=None, tries=5, timeout=120):
    """GET a JSON document, retrying with backoff (the public APIs are sometimes slow)."""
    for attempt in range(1, tries + 1):
        try:
            r = SESSION.get(url, params=params, timeout=timeout)
            r.raise_for_status()
            return r.json()
        except (requests.RequestException, ValueError) as e:
            if attempt == tries:
                raise
            wait = 5 * attempt
            print(f"  retry {attempt}/{tries - 1} in {wait}s: {type(e).__name__}")
            time.sleep(wait)


def save_bronze(name, payload, source_url):
    """Write raw records with load metadata. Raw data is never edited after landing."""
    path = BRONZE / f"{name}.json"
    doc = {
        "source_url": source_url,
        "loaded_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "records": payload,
    }
    path.write_text(json.dumps(doc), encoding="utf-8")
    print(f"  saved {path.name}: {len(payload)} records")
