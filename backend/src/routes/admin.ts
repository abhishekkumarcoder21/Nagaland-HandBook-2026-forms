import { Router } from "express";
import { z } from "zod";
import { pool, withTransaction } from "../db/pool.js";
import { requireAuth, requireSuperAdmin, writeAuditLog } from "../middleware/auth.js";
import { loadTemplateDetail } from "../services/templateQueries.js";
import {
  HttpError,
  adminTransitionBatch,
  getBatchWithDetails,
  serializeBatch,
} from "../services/workflowService.js";
import { hashPassword } from "../utils/security.js";

const router = Router();
router.use(requireAuth, requireSuperAdmin);

const createDeptSchema = z.object({
  code: z.string().trim().min(2).max(80),
  name: z.string().trim().min(2).max(255),
  chapter_ref: z.string().trim().min(1).max(40),
  description: z.string().nullish(),
  nodal_officer_name: z.string().nullish(),
  nodal_officer_email: z.string().nullish(),
  nodal_officer_phone: z.string().nullish(),
});

const createDeptUserSchema = z.object({
  username: z.string().trim().min(3).max(100),
  password: z.string().min(8).max(200),
  full_name: z.string().trim().min(2).max(200),
  email: z.string().trim().nullish(),
  must_reset_password: z.boolean().default(true),
});

const resetPasswordSchema = z.object({
  new_password: z.string().min(8).max(200),
  must_reset_password: z.boolean().default(true),
});

const assignTemplateSchema = z.object({
  template_id: z.number(),
});

const reasonSchema = z.object({
  reason: z.string().trim().min(3).max(2000),
  field_feedback_json: z.record(z.unknown()).nullish(),
});

const periodSchema = z.object({
  code: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(200),
  fiscal_year: z.string().trim().min(4).max(40),
  start_date: z.string(),
  end_date: z.string(),
  submission_deadline: z.string(),
  is_active: z.boolean().default(true),
  is_locked: z.boolean().default(false),
});

router.get("/dashboard", async (_req, res, next) => {
  try {
    const [deptsRes, acctsRes, tmplsRes, batchesRes] = await Promise.all([
      pool.query(`SELECT * FROM departments ORDER BY chapter_ref ASC, name ASC`),
      pool.query(
        `SELECT da.department_id, da.is_active AS acct_active, u.is_active AS user_active
         FROM department_accounts da JOIN users u ON u.id = da.user_id`
      ),
      pool.query(`SELECT id, department_id, filename FROM excel_templates WHERE is_active = TRUE ORDER BY id ASC`),
      pool.query(
        `SELECT b.*, d.name AS department_name,
                (SELECT COUNT(*)::int FROM submission_records sr WHERE sr.batch_id = b.id) AS record_count
         FROM submission_batches b
         JOIN departments d ON d.id = b.department_id
         ORDER BY b.updated_at DESC`
      ),
    ]);

    const depts = deptsRes.rows;
    const acctsByDept = new Map<number, Array<{ acct_active: boolean; user_active: boolean }>>();
    for (const a of acctsRes.rows) {
      const list = acctsByDept.get(a.department_id) || [];
      list.push(a);
      acctsByDept.set(a.department_id, list);
    }

    const tmplByDept = new Map<number, { id: number; filename: string }>();
    for (const t of tmplsRes.rows) {
      if (t.department_id && !tmplByDept.has(t.department_id)) {
        tmplByDept.set(t.department_id, { id: t.id, filename: t.filename });
      }
    }

    const batches = batchesRes.rows;
    const batchesByDept = new Map<number, typeof batches>();
    for (const b of batches) {
      const list = batchesByDept.get(b.department_id) || [];
      list.push(b);
      batchesByDept.set(b.department_id, list);
    }

    let activeAccounts = 0;
    let deptsWithSub = 0;
    const deptTable = depts.map((d) => {
      const dAccts = acctsByDept.get(d.id) || [];
      const hasActiveUser = dAccts.some((a) => a.acct_active && a.user_active);
      if (d.is_active && hasActiveUser) activeAccounts += 1;

      const dBatches = batchesByDept.get(d.id) || [];
      if (dBatches.some((b) => b.status !== "DRAFT")) deptsWithSub += 1;
      const latest = dBatches[0];
      const tmpl = tmplByDept.get(d.id);

      return {
        id: d.id,
        code: d.code,
        name: d.name,
        chapter_ref: d.chapter_ref,
        is_active: d.is_active,
        account_status: hasActiveUser ? "ACTIVE" : "NO_ACTIVE_USER",
        submission_status: latest ? latest.status : "NOT_SUBMITTED",
        last_submitted: latest?.submitted_at ? new Date(latest.submitted_at).toISOString() : null,
        template_filename: tmpl ? tmpl.filename : null,
        template_id: tmpl ? tmpl.id : null,
      };
    });

    res.json({
      stats: {
        total_departments: depts.length,
        active_departmental_accounts: activeAccounts,
        departments_with_submissions: deptsWithSub,
        departments_yet_to_submit: depts.length - deptsWithSub,
        pending_approvals: batches.filter((b) =>
          ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"].includes(b.status)
        ).length,
        approved_submissions: batches.filter((b) => b.status === "APPROVED").length,
        correction_requests: batches.filter((b) => b.status === "CORRECTION_REQUESTED").length,
      },
      department_table: deptTable,
      recent_activity: batches.slice(0, 12).map((b) => ({
        id: b.id,
        batch_code: b.batch_code,
        department_id: b.department_id,
        department_name: b.department_name,
        status: b.status,
        record_count: b.record_count,
        updated_at: b.updated_at ? new Date(b.updated_at).toISOString() : null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get("/departments", async (_req, res, next) => {
  try {
    const [deptsRes, usersRes, tmplsRes, batchesRes] = await Promise.all([
      pool.query(`SELECT * FROM departments ORDER BY chapter_ref ASC, name ASC`),
      pool.query(
        `SELECT da.department_id, da.is_active AS acct_active, u.id, u.username, u.full_name, u.email, u.is_active AS user_active
         FROM department_accounts da JOIN users u ON u.id = da.user_id`
      ),
      pool.query(`SELECT id, department_id, filename, mapping_confidence FROM excel_templates`),
      pool.query(`SELECT id, department_id, status, updated_at FROM submission_batches ORDER BY updated_at DESC`),
    ]);

    const usersByDept = new Map<number, unknown[]>();
    for (const u of usersRes.rows) {
      const list = usersByDept.get(u.department_id) || [];
      list.push({
        id: u.id,
        username: u.username,
        full_name: u.full_name,
        email: u.email,
        is_active: Boolean(u.user_active && u.acct_active),
      });
      usersByDept.set(u.department_id, list);
    }

    const tmplsByDept = new Map<number, unknown[]>();
    for (const t of tmplsRes.rows) {
      if (!t.department_id) continue;
      const list = tmplsByDept.get(t.department_id) || [];
      list.push({ id: t.id, filename: t.filename, mapping_confidence: t.mapping_confidence });
      tmplsByDept.set(t.department_id, list);
    }

    const batchesByDept = new Map<number, Array<{ status: string }>>();
    for (const b of batchesRes.rows) {
      const list = batchesByDept.get(b.department_id) || [];
      list.push(b);
      batchesByDept.set(b.department_id, list);
    }

    res.json(
      deptsRes.rows.map((d) => {
        const dBatches = batchesByDept.get(d.id) || [];
        return {
          id: d.id,
          code: d.code,
          name: d.name,
          chapter_ref: d.chapter_ref,
          is_active: d.is_active,
          users: usersByDept.get(d.id) || [],
          templates: tmplsByDept.get(d.id) || [],
          submission_count: dBatches.length,
          latest_status: dBatches[0] ? dBatches[0].status : "NOT_SUBMITTED",
        };
      })
    );
  } catch (err) {
    next(err);
  }
});

router.post("/departments", async (req, res, next) => {
  try {
    const parsed = createDeptSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ detail: parsed.error.flatten() });
      return;
    }
    const p = parsed.data;
    const existing = await pool.query(`SELECT id FROM departments WHERE code = $1`, [p.code]);
    if (existing.rows[0]) {
      res.status(409).json({ detail: `Department code '${p.code}' already exists.` });
      return;
    }
    const ins = await pool.query(
      `INSERT INTO departments (code, name, chapter_ref, description, nodal_officer_name, nodal_officer_email, nodal_officer_phone, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE) RETURNING *`,
      [
        p.code,
        p.name,
        p.chapter_ref,
        p.description ?? null,
        p.nodal_officer_name ?? null,
        p.nodal_officer_email ?? null,
        p.nodal_officer_phone ?? null,
      ]
    );
    const dept = ins.rows[0];
    await writeAuditLog(pool, {
      action: "CREATE_DEPARTMENT",
      resourceType: "department",
      resourceId: String(dept.id),
      user: req.authUser!,
      departmentId: dept.id,
      req,
      details: { code: dept.code, name: dept.name },
    });
    res.status(201).json({
      id: dept.id,
      code: dept.code,
      name: dept.name,
      chapter_ref: dept.chapter_ref,
      is_active: dept.is_active,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/departments/:departmentId", async (req, res, next) => {
  try {
    const deptId = Number(req.params.departmentId);
    const dRes = await pool.query(`SELECT * FROM departments WHERE id = $1`, [deptId]);
    const dept = dRes.rows[0];
    if (!dept) {
      res.status(404).json({ detail: "Department not found." });
      return;
    }

    const [usersRes, tmplsRes, batchesRes] = await Promise.all([
      pool.query(
        `SELECT u.id, u.username, u.full_name, u.email, u.is_active, u.last_login_at
         FROM department_accounts da JOIN users u ON u.id = da.user_id
         WHERE da.department_id = $1`,
        [deptId]
      ),
      pool.query(
        `SELECT id, filename, mapping_confidence, is_active FROM excel_templates WHERE department_id = $1`,
        [deptId]
      ),
      pool.query(
        `SELECT b.*, (SELECT COUNT(*)::int FROM submission_records sr WHERE sr.batch_id = b.id) AS record_count
         FROM submission_batches b WHERE b.department_id = $1 ORDER BY b.updated_at DESC`,
        [deptId]
      ),
    ]);

    res.json({
      id: dept.id,
      code: dept.code,
      name: dept.name,
      chapter_ref: dept.chapter_ref,
      description: dept.description,
      nodal_officer_name: dept.nodal_officer_name,
      nodal_officer_email: dept.nodal_officer_email,
      nodal_officer_phone: dept.nodal_officer_phone,
      is_active: dept.is_active,
      users: usersRes.rows.map((u) => ({
        ...u,
        last_login_at: u.last_login_at ? new Date(u.last_login_at).toISOString() : null,
      })),
      templates: tmplsRes.rows,
      submissions: batchesRes.rows.map((b) => ({
        id: b.id,
        batch_code: b.batch_code,
        title: b.title,
        status: b.status,
        version_number: b.version_number,
        record_count: b.record_count,
        submitted_at: b.submitted_at ? new Date(b.submitted_at).toISOString() : null,
        approved_at: b.approved_at ? new Date(b.approved_at).toISOString() : null,
        remarks: b.remarks,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/departments/:departmentId/toggle-active", async (req, res, next) => {
  try {
    const deptId = Number(req.params.departmentId);
    const upd = await pool.query(
      `UPDATE departments SET is_active = NOT is_active, updated_at = NOW() WHERE id = $1 RETURNING id, is_active`,
      [deptId]
    );
    if (!upd.rows[0]) {
      res.status(404).json({ detail: "Department not found." });
      return;
    }
    await writeAuditLog(pool, {
      action: "TOGGLE_DEPARTMENT_ACTIVE",
      resourceType: "department",
      resourceId: String(deptId),
      user: req.authUser!,
      departmentId: deptId,
      req,
      details: { is_active: upd.rows[0].is_active },
    });
    res.json(upd.rows[0]);
  } catch (err) {
    next(err);
  }
});

router.post("/departments/:departmentId/users", async (req, res, next) => {
  try {
    const deptId = Number(req.params.departmentId);
    const parsed = createDeptUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ detail: parsed.error.flatten() });
      return;
    }
    const p = parsed.data;

    const created = await withTransaction(async (client) => {
      const dRes = await client.query(`SELECT id, code FROM departments WHERE id = $1`, [deptId]);
      const dept = dRes.rows[0];
      if (!dept) throw new HttpError(404, "Department not found.");

      if ((await client.query(`SELECT 1 FROM users WHERE username = $1`, [p.username])).rows[0]) {
        throw new HttpError(409, `Username '${p.username}' already exists.`);
      }
      if (p.email && (await client.query(`SELECT 1 FROM users WHERE email = $1`, [p.email])).rows[0]) {
        throw new HttpError(409, `Email '${p.email}' is already registered.`);
      }

      const rRes = await client.query(`SELECT id FROM roles WHERE name = 'DEPARTMENT_USER'`);
      if (!rRes.rows[0]) throw new HttpError(500, "DEPARTMENT_USER role not seeded.");
      const roleId = rRes.rows[0].id as number;

      const pwHash = await hashPassword(p.password);
      const uIns = await client.query(
        `INSERT INTO users (username, email, full_name, password_hash, role_id, is_active, must_reset_password, failed_login_attempts)
         VALUES ($1, $2, $3, $4, $5, TRUE, $6, 0) RETURNING id, username, full_name, email, is_active`,
        [p.username, p.email || null, p.full_name, pwHash, roleId, p.must_reset_password]
      );
      const newUser = uIns.rows[0];

      await client.query(
        `INSERT INTO department_accounts (department_id, user_id, is_primary, is_active) VALUES ($1, $2, TRUE, TRUE)`,
        [deptId, newUser.id]
      );

      await writeAuditLog(client, {
        action: "CREATE_DEPARTMENT_USER",
        resourceType: "user",
        resourceId: String(newUser.id),
        user: req.authUser!,
        departmentId: deptId,
        req,
        details: { username: newUser.username, department_code: dept.code },
      });

      return { ...newUser, department_id: deptId };
    });

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.post("/users/:userId/toggle-active", async (req, res, next) => {
  try {
    const userId = Number(req.params.userId);
    if (userId === req.authUser!.id) {
      res.status(400).json({ detail: "You cannot deactivate your own Super Admin account." });
      return;
    }
    const upd = await pool.query(
      `UPDATE users SET is_active = NOT is_active, updated_at = NOW() WHERE id = $1 RETURNING id, is_active`,
      [userId]
    );
    if (!upd.rows[0]) {
      res.status(404).json({ detail: "User not found." });
      return;
    }
    const acctRes = await pool.query(`SELECT department_id FROM department_accounts WHERE user_id = $1`, [userId]);
    await writeAuditLog(pool, {
      action: "TOGGLE_USER_ACTIVE",
      resourceType: "user",
      resourceId: String(userId),
      user: req.authUser!,
      departmentId: acctRes.rows[0]?.department_id ?? null,
      req,
      details: { is_active: upd.rows[0].is_active },
    });
    res.json(upd.rows[0]);
  } catch (err) {
    next(err);
  }
});

router.post("/users/:userId/reset-password", async (req, res, next) => {
  try {
    const userId = Number(req.params.userId);
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ detail: "New password (min 8 chars) is required." });
      return;
    }
    const pwHash = await hashPassword(parsed.data.new_password);
    const upd = await pool.query(
      `UPDATE users SET password_hash = $1, must_reset_password = $2, failed_login_attempts = 0, updated_at = NOW()
       WHERE id = $3 RETURNING username`,
      [pwHash, parsed.data.must_reset_password, userId]
    );
    if (!upd.rows[0]) {
      res.status(404).json({ detail: "User not found." });
      return;
    }
    const acctRes = await pool.query(`SELECT department_id FROM department_accounts WHERE user_id = $1`, [userId]);
    await writeAuditLog(pool, {
      action: "ADMIN_RESET_PASSWORD",
      resourceType: "user",
      resourceId: String(userId),
      user: req.authUser!,
      departmentId: acctRes.rows[0]?.department_id ?? null,
      req,
    });
    res.json({ message: `Password reset for user '${upd.rows[0].username}'.` });
  } catch (err) {
    next(err);
  }
});

router.post("/departments/:departmentId/assign-template", async (req, res, next) => {
  try {
    const deptId = Number(req.params.departmentId);
    const parsed = assignTemplateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ detail: "template_id is required." });
      return;
    }
    const dRes = await pool.query(`SELECT id, code FROM departments WHERE id = $1`, [deptId]);
    const tRes = await pool.query(`SELECT id, filename FROM excel_templates WHERE id = $1`, [
      parsed.data.template_id,
    ]);
    if (!dRes.rows[0] || !tRes.rows[0]) {
      res.status(404).json({ detail: "Department or template not found." });
      return;
    }
    await pool.query(
      `UPDATE excel_templates SET department_id = $1, is_departmental_template = TRUE, mapping_confidence = 'ADMIN_CONFIRMED' WHERE id = $2`,
      [deptId, parsed.data.template_id]
    );
    await writeAuditLog(pool, {
      action: "ASSIGN_TEMPLATE",
      resourceType: "excel_template",
      resourceId: String(parsed.data.template_id),
      user: req.authUser!,
      departmentId: deptId,
      req,
      details: { filename: tRes.rows[0].filename, department_code: dRes.rows[0].code },
    });
    res.json({
      department_id: deptId,
      template_id: parsed.data.template_id,
      filename: tRes.rows[0].filename,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/submissions", async (req, res, next) => {
  try {
    const statusFilter = req.query.status_filter ? String(req.query.status_filter) : null;
    const deptFilter = req.query.department_id ? Number(req.query.department_id) : null;

    let sql = `
      SELECT b.id, b.batch_code, b.title, b.status, b.version_number, b.department_id,
             d.name AS department_name, d.chapter_ref, rp.name AS reporting_period_name,
             b.submitted_at, b.approved_at, b.remarks, b.updated_at,
             (SELECT COUNT(*)::int FROM submission_records sr WHERE sr.batch_id = b.id) AS record_count
      FROM submission_batches b
      JOIN departments d ON d.id = b.department_id
      LEFT JOIN reporting_periods rp ON rp.id = b.reporting_period_id
      WHERE 1=1
    `;
    const params: unknown[] = [];
    if (statusFilter) {
      params.push(statusFilter);
      sql += ` AND b.status = $${params.length}`;
    }
    if (deptFilter) {
      params.push(deptFilter);
      sql += ` AND b.department_id = $${params.length}`;
    }
    sql += ` ORDER BY b.updated_at DESC`;

    const { rows } = await pool.query(sql, params);
    res.json(
      rows.map((b) => ({
        ...b,
        submitted_at: b.submitted_at ? new Date(b.submitted_at).toISOString() : null,
        approved_at: b.approved_at ? new Date(b.approved_at).toISOString() : null,
        updated_at: b.updated_at ? new Date(b.updated_at).toISOString() : null,
      }))
    );
  } catch (err) {
    next(err);
  }
});

router.get("/submissions/:batchId", async (req, res, next) => {
  try {
    const details = await getBatchWithDetails(Number(req.params.batchId));
    const template = await loadTemplateDetail(
      details.batch.template_id,
      details.batch.template_version_id
    );
    res.json({ ...serializeBatch(details), template });
  } catch (err) {
    next(err);
  }
});

router.post("/submissions/:batchId/start-review", async (req, res, next) => {
  try {
    const batchId = Number(req.params.batchId);
    const updated = await adminTransitionBatch(batchId, req.authUser!, "START_REVIEW");
    await writeAuditLog(pool, {
      action: "START_REVIEW",
      resourceType: "submission_batch",
      resourceId: String(batchId),
      user: req.authUser!,
      departmentId: updated.department_id,
      req,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/submissions/:batchId/approve", async (req, res, next) => {
  try {
    const batchId = Number(req.params.batchId);
    const reason = req.body?.reason ? String(req.body.reason) : null;
    const updated = await adminTransitionBatch(batchId, req.authUser!, "APPROVE", reason);
    await writeAuditLog(pool, {
      action: "APPROVE_SUBMISSION",
      resourceType: "submission_batch",
      resourceId: String(batchId),
      user: req.authUser!,
      departmentId: updated.department_id,
      req,
      details: { batch_code: updated.batch_code, version: updated.version_number },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/submissions/:batchId/request-correction", async (req, res, next) => {
  try {
    const parsed = reasonSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ detail: "A clear reason (min 3 chars) is required when requesting corrections." });
      return;
    }
    const batchId = Number(req.params.batchId);
    const updated = await adminTransitionBatch(
      batchId,
      req.authUser!,
      "REQUEST_CORRECTION",
      parsed.data.reason,
      parsed.data.field_feedback_json ?? null
    );
    await writeAuditLog(pool, {
      action: "REQUEST_CORRECTION",
      resourceType: "submission_batch",
      resourceId: String(batchId),
      user: req.authUser!,
      departmentId: updated.department_id,
      req,
      details: { reason: parsed.data.reason },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/submissions/:batchId/reject", async (req, res, next) => {
  try {
    const parsed = reasonSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ detail: "A clear reason (min 3 chars) is required when rejecting a submission." });
      return;
    }
    const batchId = Number(req.params.batchId);
    const updated = await adminTransitionBatch(
      batchId,
      req.authUser!,
      "REJECT",
      parsed.data.reason,
      parsed.data.field_feedback_json ?? null
    );
    await writeAuditLog(pool, {
      action: "REJECT_SUBMISSION",
      resourceType: "submission_batch",
      resourceId: String(batchId),
      user: req.authUser!,
      departmentId: updated.department_id,
      req,
      details: { reason: parsed.data.reason },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get("/periods", async (_req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT * FROM reporting_periods ORDER BY id DESC`);
    res.json(
      rows.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        fiscal_year: p.fiscal_year,
        start_date: p.start_date instanceof Date ? p.start_date.toISOString().slice(0, 10) : String(p.start_date),
        end_date: p.end_date instanceof Date ? p.end_date.toISOString().slice(0, 10) : String(p.end_date),
        submission_deadline: new Date(p.submission_deadline).toISOString(),
        is_active: p.is_active,
        is_locked: p.is_locked,
      }))
    );
  } catch (err) {
    next(err);
  }
});

router.post("/periods", async (req, res, next) => {
  try {
    const parsed = periodSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ detail: parsed.error.flatten() });
      return;
    }
    const p = parsed.data;
    if ((await pool.query(`SELECT 1 FROM reporting_periods WHERE code = $1`, [p.code])).rows[0]) {
      res.status(409).json({ detail: "Reporting period code already exists." });
      return;
    }
    const ins = await pool.query(
      `INSERT INTO reporting_periods (code, name, fiscal_year, start_date, end_date, submission_deadline, is_active, is_locked)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, code, name`,
      [p.code, p.name, p.fiscal_year, p.start_date, p.end_date, p.submission_deadline, p.is_active, p.is_locked]
    );
    await writeAuditLog(pool, {
      action: "CREATE_REPORTING_PERIOD",
      resourceType: "reporting_period",
      resourceId: String(ins.rows[0].id),
      user: req.authUser!,
      req,
      details: { code: p.code },
    });
    res.status(201).json(ins.rows[0]);
  } catch (err) {
    next(err);
  }
});

router.post("/periods/:periodId/toggle-lock", async (req, res, next) => {
  try {
    const periodId = Number(req.params.periodId);
    const upd = await pool.query(
      `UPDATE reporting_periods SET is_locked = NOT is_locked WHERE id = $1 RETURNING id, is_locked`,
      [periodId]
    );
    if (!upd.rows[0]) {
      res.status(404).json({ detail: "Reporting period not found." });
      return;
    }
    await writeAuditLog(pool, {
      action: "TOGGLE_PERIOD_LOCK",
      resourceType: "reporting_period",
      resourceId: String(periodId),
      user: req.authUser!,
      req,
      details: { is_locked: upd.rows[0].is_locked },
    });
    res.json(upd.rows[0]);
  } catch (err) {
    next(err);
  }
});

router.get("/audit-logs", async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query.limit || 100), 500);
    const deptId = req.query.department_id ? Number(req.query.department_id) : null;
    const action = req.query.action ? String(req.query.action) : null;

    let sql = `SELECT * FROM audit_logs WHERE 1=1`;
    const params: unknown[] = [];
    if (deptId) {
      params.push(deptId);
      sql += ` AND department_id = $${params.length}`;
    }
    if (action) {
      params.push(action);
      sql += ` AND action = $${params.length}`;
    }
    params.push(limit);
    sql += ` ORDER BY created_at DESC LIMIT $${params.length}`;

    const { rows } = await pool.query(sql, params);
    res.json(
      rows.map((lg) => ({
        id: lg.id,
        username: lg.username,
        role_name: lg.role_name,
        department_id: lg.department_id,
        action: lg.action,
        resource_type: lg.resource_type,
        resource_id: lg.resource_id,
        ip_address: lg.ip_address,
        details_json: lg.details_json,
        created_at: lg.created_at ? new Date(lg.created_at).toISOString() : null,
      }))
    );
  } catch (err) {
    next(err);
  }
});

export default router;
