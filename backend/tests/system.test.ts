import crypto from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { env } from "../src/config/env.js";
import { pool } from "../src/db/pool.js";
import { hashPassword } from "../src/utils/security.js";

const app = createApp();
const runSuffix = crypto.randomBytes(3).toString("hex");
const createdUserIds: number[] = [];
const createdBatchIds: number[] = [];

async function login(username: string, password: string): Promise<string> {
  const res = await request(app).post("/api/auth/login").send({ username, password });
  expect(res.status).toBe(200);
  return res.body.access_token as string;
}

describe("Nagaland Handbook 2026 — Express + TypeScript + PostgreSQL Integration", () => {
  const agriUsername = `vitest_agri_${runSuffix}`;
  const eduUsername = `vitest_edu_${runSuffix}`;
  const testDeptPass = "DeptTestPass#2026";
  let agriDeptId = 0;
  let eduDeptId = 0;

  beforeAll(async () => {
    const deptRoleRes = await pool.query(`SELECT id FROM roles WHERE name = 'DEPARTMENT_USER'`);
    const deptRoleId = deptRoleRes.rows[0].id as number;

    const agriRes = await pool.query(`SELECT id FROM departments WHERE code = 'DEPT_04_AGRICULTURE'`);
    const eduRes = await pool.query(`SELECT id FROM departments WHERE code = 'DEPT_19_SCHOOL_EDUCATION'`);
    agriDeptId = agriRes.rows[0].id;
    eduDeptId = eduRes.rows[0].id;

    const pwHash = await hashPassword(testDeptPass);
    for (const [uname, deptId] of [
      [agriUsername, agriDeptId],
      [eduUsername, eduDeptId],
    ] as const) {
      const ins = await pool.query(
        `INSERT INTO users (username, full_name, password_hash, role_id, is_active, must_reset_password, failed_login_attempts)
         VALUES ($1, $2, $3, $4, TRUE, FALSE, 0) RETURNING id`,
        [uname, `Test Officer ${uname}`, pwHash, deptRoleId]
      );
      const uid = ins.rows[0].id as number;
      createdUserIds.push(uid);
      await pool.query(
        `INSERT INTO department_accounts (department_id, user_id, is_primary, is_active) VALUES ($1, $2, TRUE, TRUE)`,
        [deptId, uid]
      );
    }
  });

  afterAll(async () => {
    if (createdBatchIds.length > 0) {
      await pool.query(`DELETE FROM submission_batches WHERE id = ANY($1::int[])`, [createdBatchIds]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE user_id = ANY($1::int[])`, [createdUserIds]);
      await pool.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdUserIds]);
    }
    await pool.end();
  });

  it("verifies PostgreSQL health and real ingested templates", async () => {
    const health = await request(app).get("/api/health");
    expect(health.status).toBe(200);
    expect(health.body.database).toBe("connected");

    const adminToken = await login(env.initialSuperadminUsername, env.initialSuperadminPassword);
    const depts = await request(app)
      .get("/api/admin/departments")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(depts.status).toBe(200);
    expect(depts.body.length).toBeGreaterThanOrEqual(47);
  });

  it("enforces strict RBAC and department data isolation", async () => {
    const agriToken = await login(agriUsername, testDeptPass);
    const eduToken = await login(eduUsername, testDeptPass);
    const adminToken = await login(env.initialSuperadminUsername, env.initialSuperadminPassword);

    expect((await request(app).get("/api/admin/departments").set("Authorization", `Bearer ${agriToken}`)).status).toBe(403);
    expect((await request(app).get("/api/admin/submissions").set("Authorization", `Bearer ${agriToken}`)).status).toBe(403);

    const agriTmpls = await request(app).get("/api/templates").set("Authorization", `Bearer ${agriToken}`);
    expect(agriTmpls.status).toBe(200);
    expect(agriTmpls.body.length).toBe(1);
    expect(agriTmpls.body[0].filename).toBe("4. Agriculture..xlsx");

    const eduForm = await request(app).get("/api/department/my-form").set("Authorization", `Bearer ${eduToken}`);
    expect(eduForm.status).toBe(200);
    const eduTmplId = eduForm.body.template.id;
    const eduWsId = eduForm.body.template.active_version.worksheets[0].id;

    expect((await request(app).get(`/api/templates/${eduTmplId}`).set("Authorization", `Bearer ${agriToken}`)).status).toBe(403);

    const eduDraft = await request(app)
      .post("/api/department/submissions")
      .set("Authorization", `Bearer ${eduToken}`)
      .send({
        title: "Vitest Education Isolation Draft",
        records: [{ worksheet_id: eduWsId, row_order: 1, data_json: {} }],
      });
    expect(eduDraft.status).toBe(201);
    const eduBatchId = eduDraft.body.id as number;
    createdBatchIds.push(eduBatchId);

    expect((await request(app).get(`/api/department/submissions/${eduBatchId}`).set("Authorization", `Bearer ${agriToken}`)).status).toBe(403);
    expect((await request(app).put(`/api/department/submissions/${eduBatchId}`).set("Authorization", `Bearer ${agriToken}`).send({ title: "x", records: [] })).status).toBe(403);
    expect((await request(app).post(`/api/department/submissions/${eduBatchId}/submit`).set("Authorization", `Bearer ${agriToken}`)).status).toBe(403);
    expect((await request(app).get(`/api/admin/submissions/${eduBatchId}`).set("Authorization", `Bearer ${adminToken}`)).status).toBe(200);
  });

  it("supports validation, draft, submit, correction, resubmit, approve, amendment lock, and Excel export", async () => {
    const agriToken = await login(agriUsername, testDeptPass);
    const adminToken = await login(env.initialSuperadminUsername, env.initialSuperadminPassword);

    const myForm = await request(app).get("/api/department/my-form").set("Authorization", `Bearer ${agriToken}`);
    expect(myForm.status).toBe(200);
    const ws0 = myForm.body.template.active_version.worksheets[0];
    const fSl = ws0.fields[0].field_key;
    const fCrop = ws0.fields[1].field_key;
    const fAp = ws0.fields[2].field_key;
    const fKohima = ws0.fields[3].field_key;
    const fTotal = ws0.fields[ws0.fields.length - 1].field_key;

    const draftRes = await request(app)
      .post("/api/department/submissions")
      .set("Authorization", `Bearer ${agriToken}`)
      .send({
        title: "Vitest Agriculture Submission",
        records: [
          {
            worksheet_id: ws0.id,
            row_order: 1,
            data_json: { [fSl]: 1, [fCrop]: "Jhum Paddy", [fAp]: "A", [fKohima]: 2357 },
          },
        ],
      });
    expect(draftRes.status).toBe(201);
    const batchId = draftRes.body.id as number;
    createdBatchIds.push(batchId);

    const valRes = await request(app)
      .post(`/api/department/submissions/${batchId}/validate`)
      .set("Authorization", `Bearer ${agriToken}`);
    expect(valRes.status).toBe(200);
    expect(valRes.body.is_valid).toBe(true);

    const subRes = await request(app)
      .post(`/api/department/submissions/${batchId}/submit`)
      .set("Authorization", `Bearer ${agriToken}`);
    expect(subRes.status).toBe(200);
    expect(subRes.body.status).toBe("SUBMITTED");
    expect(subRes.body.records[0].calculated_values_json[fTotal]).toBe(2357);

    // Submitted batch is read-only for department
    const blockedEdit = await request(app)
      .put(`/api/department/submissions/${batchId}`)
      .set("Authorization", `Bearer ${agriToken}`)
      .send({ title: "Blocked", records: [] });
    expect(blockedEdit.status).toBe(403);

    // Correction requires reason
    const noReason = await request(app)
      .post(`/api/admin/submissions/${batchId}/request-correction`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "" });
    expect(noReason.status).toBe(422);

    const corrRes = await request(app)
      .post(`/api/admin/submissions/${batchId}/request-correction`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Recheck Kohima figure" });
    expect(corrRes.status).toBe(200);
    expect(corrRes.body.status).toBe("CORRECTION_REQUESTED");

    // Department edits & resubmits
    await request(app)
      .put(`/api/department/submissions/${batchId}`)
      .set("Authorization", `Bearer ${agriToken}`)
      .send({
        title: "Vitest Agriculture Submission",
        records: [
          {
            worksheet_id: ws0.id,
            row_order: 1,
            data_json: { [fSl]: 1, [fCrop]: "Jhum Paddy", [fAp]: "A", [fKohima]: 2400 },
          },
        ],
      });

    const resub = await request(app)
      .post(`/api/department/submissions/${batchId}/resubmit`)
      .set("Authorization", `Bearer ${agriToken}`);
    expect(resub.status).toBe(200);
    expect(resub.body.status).toBe("RESUBMITTED");

    const appr = await request(app)
      .post(`/api/admin/submissions/${batchId}/approve`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Verified" });
    expect(appr.status).toBe(200);
    expect(appr.body.status).toBe("APPROVED");

    // Approved cannot be modified directly; new-version creates v2 draft
    const modApproved = await request(app)
      .put(`/api/department/submissions/${batchId}`)
      .set("Authorization", `Bearer ${agriToken}`)
      .send({ title: "Blocked", records: [] });
    expect(modApproved.status).toBe(403);

    const amend = await request(app)
      .post(`/api/department/submissions/${batchId}/new-version`)
      .set("Authorization", `Bearer ${agriToken}`);
    expect(amend.status).toBe(200);
    expect(amend.body.version_number).toBe(2);
    expect(amend.body.status).toBe("DRAFT");
    createdBatchIds.push(amend.body.id as number);

    // Export check (returns valid .xlsx ZIP header PK\x03\x04)
    const expRes = await request(app)
      .get("/api/department/exports/my-data?mode=approved")
      .set("Authorization", `Bearer ${agriToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(expRes.status).toBe(200);
    expect((expRes.body as Buffer).subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  });

  it("enforces login rate limiting", async () => {
    const target = `rate_user_${runSuffix}`;
    for (let i = 0; i < 5; i++) {
      const r = await request(app).post("/api/auth/login").send({ username: target, password: "wrongpassword" });
      expect(r.status).toBe(401);
    }
    const blocked = await request(app).post("/api/auth/login").send({ username: target, password: "wrongpassword" });
    expect(blocked.status).toBe(429);
  });
});
