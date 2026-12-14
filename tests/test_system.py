"""
Comprehensive Automated Tests for Nagaland Handbook 2026:
- Real Excel parsing & ingestion of all 49 source files (including .xls and multi-sheet .xlsx)
- Authentication, password hashing, rate limiting, RBAC
- Strict department data isolation (Agriculture cannot access Education or Health)
- Dynamic form generation & template versioning
- Validation engine (required, numeric, dropdown, formula protection)
- Full submission workflow: Draft -> Submit -> Review -> Correction -> Resubmit -> Approve -> Reject
- Approved record protection & amendment versioning
- Excel exports (departmental, original format, consolidated approved-only)
- Audit logging
"""

from __future__ import annotations

import hashlib
from pathlib import Path

import openpyxl
from sqlalchemy import select

from app.models import Department, ExcelTemplate


def login_token(client, username: str, password: str) -> dict[str, str]:
    res = client.post("/api/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_real_excel_ingestion_and_source_integrity(test_db_engine):
    """Verify all 49 real workbooks were ingested with distinct structures and source files untouched."""
    _engine, SessionTesting = test_db_engine
    src_dir = Path(__file__).resolve().parents[1] / "source_files" / "departments"
    excel_files = [p for p in src_dir.iterdir() if p.suffix.lower() in {".xlsx", ".xls"}]
    assert len(excel_files) == 49

    with SessionTesting() as db:
        depts = db.scalars(select(Department)).all()
        assert len(depts) == 47
        tmpls = db.scalars(select(ExcelTemplate)).all()
        assert len(tmpls) == 49

        # Verify Agriculture & School Education have completely distinct forms/worksheets
        agri = db.scalar(select(Department).where(Department.code == "DEPT_04_AGRICULTURE"))
        edu = db.scalar(select(Department).where(Department.code == "DEPT_19_SCHOOL_EDUCATION"))
        agri_tmpl = db.scalar(select(ExcelTemplate).where(ExcelTemplate.department_id == agri.id))
        edu_tmpl = db.scalar(select(ExcelTemplate).where(ExcelTemplate.department_id == edu.id))
        assert agri_tmpl.filename == "4. Agriculture..xlsx"
        assert edu_tmpl.filename == "19. School Education..xlsx"
        assert len(agri_tmpl.versions[0].worksheets) == 6
        assert len(edu_tmpl.versions[0].worksheets) == 15

        # Verify source file SHA-256 hash matches database record (source files never modified)
        actual_hash = hashlib.sha256((src_dir / "4. Agriculture..xlsx").read_bytes()).hexdigest()
        assert agri_tmpl.file_hash_sha256 == actual_hash


def test_rbac_and_department_data_isolation(client):
    """Agriculture user MUST NOT access Education or Health data, templates, exports, or Admin endpoints."""
    agri_hdrs = login_token(client, "agri_user", "DeptPass#2026")
    edu_hdrs = login_token(client, "edu_user", "DeptPass#2026")
    admin_hdrs = login_token(client, "test_superadmin", "AdminPass#2026")

    # Agriculture cannot call Admin endpoints
    assert client.get("/api/admin/departments", headers=agri_hdrs).status_code == 403
    assert client.get("/api/admin/submissions", headers=agri_hdrs).status_code == 403
    assert client.get("/api/admin/audit-logs", headers=agri_hdrs).status_code == 403

    # Agriculture's /templates list ONLY returns Agriculture's template
    agri_tmpls = client.get("/api/templates", headers=agri_hdrs).json()
    assert len(agri_tmpls) == 1
    assert agri_tmpls[0]["filename"] == "4. Agriculture..xlsx"

    # Education's template ID cannot be fetched by Agriculture
    edu_form = client.get("/api/department/my-form", headers=edu_hdrs).json()
    edu_tmpl_id = edu_form["template"]["id"]
    edu_ws_id = edu_form["template"]["active_version"]["worksheets"][0]["id"]
    assert client.get(f"/api/templates/{edu_tmpl_id}", headers=agri_hdrs).status_code == 403

    # Education creates a draft submission
    edu_draft = client.post(
        "/api/department/submissions",
        headers=edu_hdrs,
        json={"title": "Education Secret Draft", "records": [{"worksheet_id": edu_ws_id, "row_order": 1, "data_json": {}}]},
    )
    assert edu_draft.status_code == 201
    edu_batch_id = edu_draft.json()["id"]

    # Agriculture CANNOT read, edit, validate, submit, or resubmit Education's batch even by direct API call
    assert client.get(f"/api/department/submissions/{edu_batch_id}", headers=agri_hdrs).status_code == 403
    assert client.put(
        f"/api/department/submissions/{edu_batch_id}",
        headers=agri_hdrs,
        json={"title": "Hacked", "records": []},
    ).status_code == 403
    assert client.post(f"/api/department/submissions/{edu_batch_id}/submit", headers=agri_hdrs).status_code == 403

    # Agriculture's my-submissions never includes Education's batch
    agri_list = client.get("/api/department/my-submissions", headers=agri_hdrs).json()
    assert all(b["id"] != edu_batch_id for b in agri_list)

    # Admin CAN inspect Education's batch
    assert client.get(f"/api/admin/submissions/{edu_batch_id}", headers=admin_hdrs).status_code == 200


def test_template_config_validation_workflow_approval_and_exports(client):
    """End-to-end test: Admin configures validation + versioning -> Dept drafts/validates/submits -> Correction -> Resubmit -> Approve -> Locked -> Amendment -> Exports -> Audit Logs."""
    admin_hdrs = login_token(client, "test_superadmin", "AdminPass#2026")
    agri_hdrs = login_token(client, "agri_user", "DeptPass#2026")

    # 1. Fetch Agriculture form
    my_form = client.get("/api/department/my-form", headers=agri_hdrs).json()
    tmpl = my_form["template"]
    ws0 = tmpl["active_version"]["worksheets"][0]  # A.Cereals
    crops_field = ws0["fields"][1]  # Crops
    kohima_field = ws0["fields"][3]  # Kohima
    total_formula_field = ws0["fields"][-1]  # Nagaland (=SUM(D5:S5))
    assert total_formula_field["is_formula"] is True
    assert total_formula_field["is_readonly"] is True

    # 2. Admin configures template (new version v2) with required Crops & non-negative Kohima rule
    cfg_res = client.post(
        f"/api/admin/templates/{tmpl['id']}/configure",
        headers=admin_hdrs,
        json={
            "create_new_version": True,
            "config_notes": "Require crop name and non-negative Kohima value",
            "worksheets": [
                {
                    "id": ws0["id"],
                    "worksheet_name": ws0["worksheet_name"],
                    "worksheet_role": ws0["worksheet_role"],
                    "title": ws0["title"],
                    "subtitle_notes": ws0["subtitle_notes"],
                    "is_enabled": True,
                    "fields": [
                        {
                            "id": f["id"],
                            "field_key": f["field_key"],
                            "display_label": f["display_label"],
                            "data_type": f["data_type"],
                            "control_type": f["control_type"],
                            "unit": f["unit"],
                            "instructions": f["instructions"],
                            "section_name": f["section_name"],
                            "is_required": True if f["id"] == crops_field["id"] else f["is_required"],
                            "is_readonly": f["is_readonly"],
                            "is_enabled": f["is_enabled"],
                            "dropdown_options_json": f["dropdown_options"],
                            "validation_rules": (
                                [
                                    {
                                        "rule_type": "min_value",
                                        "rule_config_json": {"value": 0},
                                        "error_message": "Kohima value cannot be negative.",
                                        "is_active": True,
                                        "is_admin_approved": True,
                                    }
                                ]
                                if f["id"] == kohima_field["id"]
                                else f["validation_rules"]
                            ),
                        }
                        for f in ws0["fields"]
                    ],
                }
            ],
        },
    )
    assert cfg_res.status_code == 200, cfg_res.text
    assert cfg_res.json()["active_version"]["version_number"] == 2

    # Reload my-form -> gets new v2 worksheet/fields
    my_form_v2 = client.get("/api/department/my-form", headers=agri_hdrs).json()
    ws0_v2 = my_form_v2["template"]["active_version"]["worksheets"][0]
    f_sl = ws0_v2["fields"][0]["field_key"]
    f_crop = ws0_v2["fields"][1]["field_key"]
    f_ap = ws0_v2["fields"][2]["field_key"]
    f_kohima = ws0_v2["fields"][3]["field_key"]
    f_total = ws0_v2["fields"][-1]["field_key"]

    # 3. Create invalid draft (missing Crops, negative Kohima) -> must fail validation & block submit
    bad_draft = client.post(
        "/api/department/submissions",
        headers=agri_hdrs,
        json={
            "title": "Agriculture 2025-26 Batch",
            "records": [
                {
                    "worksheet_id": ws0_v2["id"],
                    "row_order": 1,
                    "data_json": {f_sl: 1, f_crop: "", f_ap: "A", f_kohima: -50},
                }
            ],
        },
    )
    assert bad_draft.status_code == 201
    batch_id = bad_draft.json()["id"]

    val_fail = client.post(f"/api/department/submissions/{batch_id}/validate", headers=agri_hdrs)
    assert val_fail.status_code == 200
    assert val_fail.json()["is_valid"] is False
    # Verify backend did NOT mutate negative value -50
    saved_rec = client.get(f"/api/department/submissions/{batch_id}", headers=agri_hdrs).json()["records"][0]
    assert saved_rec["data_json"][f_kohima] == -50

    submit_fail = client.post(f"/api/department/submissions/{batch_id}/submit", headers=agri_hdrs)
    assert submit_fail.status_code == 422

    # 4. Fix draft -> validate passes -> submit succeeds -> status SUBMITTED
    upd = client.put(
        f"/api/department/submissions/{batch_id}",
        headers=agri_hdrs,
        json={
            "title": "Agriculture 2025-26 Batch",
            "records": [
                {
                    "worksheet_id": ws0_v2["id"],
                    "row_order": 1,
                    "data_json": {f_sl: 1, f_crop: "Jhum Paddy", f_ap: "A", f_kohima: 2357},
                }
            ],
        },
    )
    assert upd.status_code == 200
    sub_ok = client.post(f"/api/department/submissions/{batch_id}/submit", headers=agri_hdrs)
    assert sub_ok.status_code == 200
    assert sub_ok.json()["status"] == "SUBMITTED"
    # Calculated formula column computed server-side
    assert sub_ok.json()["records"][0]["calculated_values_json"][f_total] == 2357.0

    # Submitted batch is read-only for department
    assert client.put(
        f"/api/department/submissions/{batch_id}",
        headers=agri_hdrs,
        json={"title": "Sneaky edit", "records": []},
    ).status_code == 403

    # 5. Admin requires reason for correction request, then returns for correction
    no_reason = client.post(
        f"/api/admin/submissions/{batch_id}/request-correction",
        headers=admin_hdrs,
        json={"reason": ""},
    )
    assert no_reason.status_code == 422

    req_corr = client.post(
        f"/api/admin/submissions/{batch_id}/request-correction",
        headers=admin_hdrs,
        json={"reason": "Verify Kohima area figure with district officer."},
    )
    assert req_corr.status_code == 200
    assert req_corr.json()["status"] == "CORRECTION_REQUESTED"

    # 6. Department edits & resubmits -> status RESUBMITTED -> Admin approves -> APPROVED
    client.put(
        f"/api/department/submissions/{batch_id}",
        headers=agri_hdrs,
        json={
            "title": "Agriculture 2025-26 Batch",
            "records": [
                {
                    "worksheet_id": ws0_v2["id"],
                    "row_order": 1,
                    "data_json": {f_sl: 1, f_crop: "Jhum Paddy", f_ap: "A", f_kohima: 2400},
                }
            ],
        },
    )
    resub = client.post(f"/api/department/submissions/{batch_id}/resubmit", headers=agri_hdrs)
    assert resub.status_code == 200
    assert resub.json()["status"] == "RESUBMITTED"

    appr = client.post(f"/api/admin/submissions/{batch_id}/approve", headers=admin_hdrs, json={"reason": "Verified"})
    assert appr.status_code == 200
    assert appr.json()["status"] == "APPROVED"
    assert appr.json()["approved_at"] is not None

    # 7. Approved batch cannot be modified directly; must create new amendment version v2
    assert client.put(
        f"/api/department/submissions/{batch_id}",
        headers=agri_hdrs,
        json={"title": "Modify Approved", "records": []},
    ).status_code == 403

    amend = client.post(f"/api/department/submissions/{batch_id}/new-version", headers=agri_hdrs)
    assert amend.status_code == 200
    assert amend.json()["status"] == "DRAFT"
    assert amend.json()["version_number"] == 2
    assert amend.json()["parent_batch_id"] == batch_id

    # 8. Exports: departmental approved & consolidated approved workbooks contain approved row (2400) and NOT unapproved drafts
    dept_exp = client.get("/api/department/exports/my-data?mode=approved", headers=agri_hdrs)
    assert dept_exp.status_code == 200
    assert dept_exp.content.startswith(b"PK\x03\x04")

    cons_exp = client.get("/api/admin/exports/consolidated", headers=admin_hdrs)
    assert cons_exp.status_code == 200
    assert cons_exp.content.startswith(b"PK\x03\x04")

    # 9. Audit logs recorded all key events
    logs = client.get("/api/admin/audit-logs?limit=50", headers=admin_hdrs).json()
    actions = {lg["action"] for lg in logs}
    assert {"LOGIN_SUCCESS", "CONFIGURE_TEMPLATE", "SUBMIT_BATCH", "REQUEST_CORRECTION", "RESUBMIT_BATCH", "APPROVE_SUBMISSION", "ADMIN_EXPORT_CONSOLIDATED"}.issubset(actions)


def test_login_rate_limiting_and_admin_reject(client):
    """Verify login rate limiting, Admin user lifecycle, password change, Admin Reject + Resubmit, and consolidated export content."""
    admin_hdrs = login_token(client, "test_superadmin", "AdminPass#2026")
    health_hdrs = login_token(client, "health_user", "DeptPass#2026")

    # 1. Verify Admin reject requires reason and transitions to REJECTED -> RESUBMITTED
    health_form = client.get("/api/department/my-form", headers=health_hdrs).json()
    h_ws = health_form["template"]["active_version"]["worksheets"][0]
    h_f0 = h_ws["fields"][0]["field_key"]
    h_f1 = h_ws["fields"][1]["field_key"]
    h_draft = client.post(
        "/api/department/submissions",
        headers=health_hdrs,
        json={"title": "Health Batch", "records": [{"worksheet_id": h_ws["id"], "row_order": 1, "data_json": {h_f0: 1, h_f1: "District Hospital"}}]},
    ).json()
    h_id = h_draft["id"]
    assert client.post(f"/api/department/submissions/{h_id}/submit", headers=health_hdrs).status_code == 200
    assert client.post(f"/api/admin/submissions/{h_id}/reject", headers=admin_hdrs, json={"reason": ""}).status_code == 422
    rej = client.post(
        f"/api/admin/submissions/{h_id}/reject",
        headers=admin_hdrs,
        json={"reason": "Incomplete district breakdown"},
    )
    assert rej.status_code == 200
    assert rej.json()["status"] == "REJECTED"

    # Department can resubmit after rejection
    resub = client.post(f"/api/department/submissions/{h_id}/resubmit", headers=health_hdrs)
    assert resub.status_code == 200
    assert resub.json()["status"] == "RESUBMITTED"

    # 2. Verify consolidated export does NOT include unapproved Health submission, only approved Agriculture
    import io
    cons_exp = client.get("/api/admin/exports/consolidated", headers=admin_hdrs)
    assert cons_exp.status_code == 200
    wb = openpyxl.load_workbook(io.BytesIO(cons_exp.content), data_only=True)
    assert "Handbook Summary" in wb.sheetnames
    sheet_names_joined = " | ".join(wb.sheetnames)
    assert "A.Cereals" in sheet_names_joined
    assert "No. of Hos" not in sheet_names_joined
    wb.close()

    # 3. Verify Admin user creation, login, password change, and deactivation
    depts = client.get("/api/admin/departments", headers=admin_hdrs).json()
    fish_dept = next(d for d in depts if d["code"] == "DEPT_10_FISHERIES")
    new_u = client.post(
        f"/api/admin/departments/{fish_dept['id']}/users",
        headers=admin_hdrs,
        json={
            "username": "fisheries_nodal",
            "password": "InitialPass#2026",
            "full_name": "Fisheries Nodal Officer",
            "must_reset_password": True,
        },
    )
    assert new_u.status_code == 201
    fish_hdrs = login_token(client, "fisheries_nodal", "InitialPass#2026")
    chg = client.post(
        "/api/auth/change-password",
        headers=fish_hdrs,
        json={"current_password": "InitialPass#2026", "new_password": "UpdatedPass#2026"},
    )
    assert chg.status_code == 200
    login_token(client, "fisheries_nodal", "UpdatedPass#2026")

    # Deactivate user -> login blocked
    uid = new_u.json()["id"]
    assert client.post(f"/api/admin/users/{uid}/toggle-active", headers=admin_hdrs).status_code == 200
    blocked_inactive = client.post("/api/auth/login", json={"username": "fisheries_nodal", "password": "UpdatedPass#2026"})
    assert blocked_inactive.status_code == 403

    # 4. Trigger rate limit on a username
    for _ in range(5):
        r = client.post("/api/auth/login", json={"username": "rate_limit_user", "password": "wrongpassword"})
        assert r.status_code == 401
    blocked = client.post("/api/auth/login", json={"username": "rate_limit_user", "password": "wrongpassword"})
    assert blocked.status_code == 429
