"""
Secure Initial Super Admin Bootstrap Script.
Reads credentials from environment / root .env via Settings — never hardcodes passwords.
Usage:
  python scripts/bootstrap_admin.py
"""

from __future__ import annotations

import sys
from pathlib import Path

from sqlalchemy import select

PROJECT_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = PROJECT_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.models import AuditLog, Role, User  # noqa: E402
from app.services.excel_ingestion import ensure_seed_roles_and_period  # noqa: E402


def main() -> None:
    settings = get_settings()
    username = (settings.INITIAL_SUPERADMIN_USERNAME or "").strip()
    email = (settings.INITIAL_SUPERADMIN_EMAIL or "").strip()
    password = settings.INITIAL_SUPERADMIN_PASSWORD or ""

    if not username or not password:
        print(
            "ERROR: INITIAL_SUPERADMIN_USERNAME and INITIAL_SUPERADMIN_PASSWORD must be set "
            "in environment variables or root .env before running bootstrap_admin.py."
        )
        sys.exit(1)

    if "CHANGE_ME" in password or len(password) < 10:
        print("ERROR: Please set a strong INITIAL_SUPERADMIN_PASSWORD (at least 10 characters, not placeholder).")
        sys.exit(1)

    with SessionLocal() as db:
        ensure_seed_roles_and_period(db)
        admin_role = db.scalar(select(Role).where(Role.name == "SUPER_ADMIN"))
        existing = db.scalar(select(User).where(User.username == username))
        if existing:
            print(f"Super Admin user '{username}' already exists (id={existing.id}). No changes made.")
            return

        user = User(
            username=username,
            email=email or None,
            full_name="Central Handbook Super Administrator",
            password_hash=hash_password(password),
            role_id=admin_role.id,
            is_active=True,
            must_reset_password=False,
        )
        db.add(user)
        db.flush()
        db.add(
            AuditLog(
                user_id=user.id,
                username=user.username,
                role_name="SUPER_ADMIN",
                action="BOOTSTRAP_SUPER_ADMIN",
                resource_type="user",
                resource_id=str(user.id),
                details_json={"email": email},
            )
        )
        db.commit()
        print(f"Successfully bootstrapped Super Admin '{username}' (id={user.id}).")


if __name__ == "__main__":
    main()
