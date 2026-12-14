"""
Pytest configuration using an isolated temporary SQLite database and real Excel source templates.
Never modifies original source files in source_files/departments/.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import sessionmaker

PROJECT_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = PROJECT_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.security import hash_password  # noqa: E402
from app.db.session import get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Base, Department, DepartmentAccount, Role, User  # noqa: E402
from app.services.excel_ingestion import ingest_all_source_templates  # noqa: E402


@pytest.fixture(scope="session")
def test_db_engine(tmp_path_factory):
    db_file = tmp_path_factory.mktemp("db") / "test_handbook.db"
    engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )

    @event.listens_for(engine, "connect")
    def _fk(dbapi_conn, _rec):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    Base.metadata.create_all(bind=engine)
    SessionTesting = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    with SessionTesting() as db:
        # Real ingestion of all actual Excel source templates
        ingest_all_source_templates(db)
        admin_role = db.scalar(select(Role).where(Role.name == "SUPER_ADMIN"))
        dept_role = db.scalar(select(Role).where(Role.name == "DEPARTMENT_USER"))

        admin_user = User(
            username="test_superadmin",
            email="admin@nagaland.gov.in",
            full_name="Test Super Admin",
            password_hash=hash_password("AdminPass#2026"),
            role_id=admin_role.id,
            is_active=True,
        )
        db.add(admin_user)

        agri_dept = db.scalar(select(Department).where(Department.code == "DEPT_04_AGRICULTURE"))
        edu_dept = db.scalar(select(Department).where(Department.code == "DEPT_19_SCHOOL_EDUCATION"))
        health_dept = db.scalar(select(Department).where(Department.code == "DEPT_18_HEALTH"))

        for uname, dept in [("agri_user", agri_dept), ("edu_user", edu_dept), ("health_user", health_dept)]:
            u = User(
                username=uname,
                full_name=f"Nodal Officer {dept.name}",
                password_hash=hash_password("DeptPass#2026"),
                role_id=dept_role.id,
                is_active=True,
            )
            db.add(u)
            db.flush()
            db.add(DepartmentAccount(department_id=dept.id, user_id=u.id, is_primary=True, is_active=True))

        db.commit()

    yield engine, SessionTesting
    engine.dispose()


@pytest.fixture()
def client(test_db_engine, tmp_path, monkeypatch):
    _engine, SessionTesting = test_db_engine
    monkeypatch.setenv("EXPORTS_DIR", str(tmp_path / "exports"))
    monkeypatch.setenv("UPLOADS_DIR", str(tmp_path / "uploads"))

    def override_get_db():
        db = SessionTesting()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as tc:
        yield tc
    app.dependency_overrides.clear()
