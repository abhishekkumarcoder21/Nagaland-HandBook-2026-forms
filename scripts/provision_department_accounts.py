"""
Provision individual login accounts for all active departments that do not yet have a user.
Generates cryptographically random initial passwords (never hardcoded), stores only Argon2id hashes
in PostgreSQL, and writes a one-time distribution sheet to reports/initial_department_credentials.csv
for the administrator (delete the CSV after distributing credentials).

Usage:
  python scripts/provision_department_accounts.py
"""

from __future__ import annotations

import csv
import re
import secrets
import sys
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import joinedload

PROJECT_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = PROJECT_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.security import hash_password  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.models import AuditLog, Department, DepartmentAccount, Role, User  # noqa: E402
from app.services.excel_ingestion import ensure_seed_roles_and_period  # noqa: E402


def make_username(dept_code: str) -> str:
    # e.g. DEPT_04_AGRICULTURE -> dept_04_agriculture
    slug = re.sub(r"[^a-z0-9_]+", "_", dept_code.lower()).strip("_")
    return slug[:60]


def main() -> None:
    out_csv = PROJECT_ROOT / "reports" / "initial_department_credentials.csv"
    out_csv.parent.mkdir(parents=True, exist_ok=True)

    created_rows: list[list[str]] = []
    skipped = 0

    with SessionLocal() as db:
        ensure_seed_roles_and_period(db)
        dept_role = db.scalar(select(Role).where(Role.name == "DEPARTMENT_USER"))
        departments = db.scalars(
            select(Department)
            .options(joinedload(Department.accounts))
            .where(Department.is_active == True)  # noqa: E712
            .order_by(Department.chapter_ref, Department.name)
        ).unique().all()

        for dept in departments:
            if dept.accounts:
                skipped += 1
                continue

            base_uname = make_username(dept.code)
            uname = base_uname
            suffix = 2
            while db.scalar(select(User).where(User.username == uname)):
                uname = f"{base_uname}_{suffix}"
                suffix += 1

            raw_password = f"Nhb26!{secrets.token_urlsafe(8)}"
            user = User(
                username=uname,
                full_name=f"Nodal Officer — {dept.name}"[:200],
                password_hash=hash_password(raw_password),
                role_id=dept_role.id,
                is_active=True,
                must_reset_password=True,
            )
            db.add(user)
            db.flush()

            db.add(
                DepartmentAccount(
                    department_id=dept.id,
                    user_id=user.id,
                    is_primary=True,
                    is_active=True,
                )
            )
            db.add(
                AuditLog(
                    username="SYSTEM_PROVISION",
                    role_name="SUPER_ADMIN",
                    department_id=dept.id,
                    action="PROVISION_DEPARTMENT_ACCOUNT",
                    resource_type="user",
                    resource_id=str(user.id),
                    details_json={"username": uname, "department_code": dept.code},
                )
            )
            created_rows.append([dept.chapter_ref, dept.code, dept.name, uname, raw_password])

        db.commit()

    if created_rows:
        with out_csv.open("w", newline="", encoding="utf-8-sig") as f:
            writer = csv.writer(f)
            writer.writerow(["Chapter", "Department Code", "Department Name", "Username", "Initial Password (Must Reset on First Login)"])
            writer.writerows(created_rows)
        print(f"Created {len(created_rows)} department login account(s). Skipped {skipped} already provisioned.")
        print(f"One-time distribution file saved to: {out_csv}")
        print("IMPORTANT: Distribute credentials securely and delete this CSV file afterwards.")
    else:
        print(f"All {skipped} active departments already have login accounts. No changes made.")


if __name__ == "__main__":
    main()
