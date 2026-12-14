"""
CLI script to ingest all departmental Excel templates into the database (read-only on source files).
Usage:
  python scripts/ingest_templates.py
"""

from __future__ import annotations

import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = PROJECT_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.db.session import SessionLocal  # noqa: E402
from app.services.excel_ingestion import ingest_all_source_templates  # noqa: E402


def main() -> None:
    with SessionLocal() as db:
        stats = ingest_all_source_templates(db)
        print("Excel Template Ingestion Complete:")
        for k, v in stats.items():
            print(f"  {k}: {v}")


if __name__ == "__main__":
    main()
