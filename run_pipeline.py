"""Run the whole pipeline end to end: ingest (bronze) -> dbt build (silver, gold, tests) -> export.

Run from this folder:  python run_pipeline.py
Exits non-zero if any step fails, so a scheduled run never publishes untested data.
"""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PY = sys.executable
DBT = Path(PY).with_name("dbt.exe" if sys.platform == "win32" else "dbt")

STEPS = [
    ("Ingest WHO", [PY, "ingest/fetch_who.py"], ROOT),
    ("Ingest World Bank", [PY, "ingest/fetch_worldbank.py"], ROOT),
    ("dbt build (models + tests)", [str(DBT), "build", "--profiles-dir", "."], ROOT / "dbt"),
    ("Export JSON + CSV", [PY, "export_json.py"], ROOT),
]

for name, cmd, cwd in STEPS:
    print(f"\n=== {name} ===", flush=True)
    if subprocess.run(cmd, cwd=cwd).returncode != 0:
        sys.exit(f"Step failed: {name}")
print("\nPipeline finished.")
