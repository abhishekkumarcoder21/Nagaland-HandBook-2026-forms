import { Router } from "express";
import { z } from "zod";
import { pool, withTransaction } from "../db/pool.js";
import { requireAuth, requireDepartmentUser, writeAuditLog } from "../middleware/auth.js";
import { loadTemplateDetail } from "../services/templateQueries.js";
import {
  EDITABLE_STATUSES,
  HttpError,
  createAmendmentVersion,
  generateBatchCode,
  getBatchWithDetails,
  serializeBatch,
  submitBatch,
  validateBatch,
} from "../services/workflowService.js";

const router = Router();
router.use(requireAuth, requireDepartmentUser);

const recordPayloadSchema = z.object({
  id: z.number().optional(),
  worksheet_id: z.number(),
  row_order: z.number().default(1),
  data_json: z.record(z.unknown()).default({}),
});

const createSubmissionSchema = z.object({
  reporting_period_id: z.number().optional(),
  title: z.string().nullish(),
  remarks: z.string().nullish(),
  records: z.array(recordPayloadSchema).default([]),
});

const updateSubmissionSchema = z.object({
  title: z.string().nullish(),
  remarks: z.string().nullish(),
  records: z.array(recordPayloadSchema).default([]),
});

async function getDepartmentTemplate(departmentId: number) {
  const tmplRes = await pool.query(
    `SELECT id FROM excel_templates WHERE department_id = $1 AND is_active = TRUE ORDER BY id ASC LIMIT 1`,
    [departmentId]
  );
  if (!tmplRes.rows[0]) {
    throw new HttpError(404, "No active form template assigned to your department.");
  }
  const detail = await loadTemplateDetail(tmplRes.rows[0].id);
  if (!detail || !detail.active_version) {
    throw new HttpError(404, "No published form version available for your department.");
  }
  return detail;
}

async function getOwnedBatch(batchId: number, departmentId: number) {
  const details = await getBatchWithDetails(batchId);
  if (details.batch.department_id !== departmentId) {
    throw new HttpError(403, "Access denied: you cannot access another department's submission.");
  }
  return details;
}

router.get("/dashboard", async (req, res, next) => {
  try {
    const user = req.authUser!;
    const deptId = user.department_id!;

    const [batchesRes, periodRes, logsRes] = await Promise.all([
      pool.query(
        `SELECT b.id, b.status,
                (SELECT COUNT(*)::int FROM submission_records sr WHERE sr.batch_id = b.id) AS rec_count
         FROM submission_batches b
         WHERE b.department_id = $1
         ORDER BY b.updated_at DESC`,
        [deptId]
      ),
      pool.query(
        `SELECT id, code, name, fiscal_year, submission_deadline, is_locked
         FROM reporting_periods WHERE is_active = TRUE ORDER BY id DESC LIMIT 1`
      ),
      pool.query(
        `SELECT id, action, resource_type, resource_id, created_at
         FROM audit_logs WHERE department_id = $1 ORDER BY created_at DESC LIMIT 10`,
        [deptId]
      ),
    ]);

    const batches = batchesRes.rows;
    const period = periodRes.rows[0];
    const sumBy = (statuses: Set<string>) =>
      batches.filter((b) => statuses.has(b.status)).reduce((a, b) => a + Number(b.rec_count), 0);
    const countBatches = (statuses: Set<string>) =>
      batches.filter((b) => statuses.has(b.status)).length;

    res.json({
      department: {
        id: deptId,
        code: user.department_code,
        name: user.department_name,
        chapter_ref: user.department_chapter_ref,
      },
      counts: {
        total_batches: batches.length,
        total_records: batches.reduce((a, b) => a + Number(b.rec_count), 0),
        draft_records: sumBy(new Set(["DRAFT"])),
        submitted_records: sumBy(new Set(["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"])),
        approved_records: sumBy(new Set(["APPROVED"])),
        correction_or_rejected_records: sumBy(new Set(["CORRECTION_REQUESTED", "REJECTED"])),
        draft_batches: countBatches(new Set(["DRAFT"])),
        submitted_batches: countBatches(new Set(["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"])),
        approved_batches: countBatches(new Set(["APPROVED"])),
        correction_batches: countBatches(new Set(["CORRECTION_REQUESTED", "REJECTED"])),
      },
      reporting_period: period
        ? {
            id: period.id,
            code: period.code,
            name: period.name,
            fiscal_year: period.fiscal_year,
            submission_deadline: new Date(period.submission_deadline).toISOString(),
            is_locked: period.is_locked,
          }
        : null,
      recent_activity: logsRes.rows.map((lg) => ({
        id: lg.id,
        action: lg.action,
        resource_type: lg.resource_type,
        resource_id: lg.resource_id,
        created_at: lg.created_at ? new Date(lg.created_at).toISOString() : null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get("/my-form", async (req, res, next) => {
  try {
    const user = req.authUser!;
    const deptId = user.department_id!;
    const template = await getDepartmentTemplate(deptId);
    const periodRes = await pool.query(
      `SELECT id, name, fiscal_year, submission_deadline FROM reporting_periods WHERE is_active = TRUE ORDER BY id DESC LIMIT 1`
    );
    const period = periodRes.rows[0];

    res.json({
      department: {
        id: deptId,
        code: user.department_code,
        name: user.department_name,
        chapter_ref: user.department_chapter_ref,
      },
      reporting_period: period
        ? {
            id: period.id,
            name: period.name,
            fiscal_year: period.fiscal_year,
            submission_deadline: new Date(period.submission_deadline).toISOString(),
          }
        : null,
      template,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/my-submissions", async (req, res, next) => {
  try {
    const deptId = req.authUser!.department_id!;
    const statusFilter = req.query.status_filter ? String(req.query.status_filter) : null;

    let sql = `
      SELECT b.id, b.batch_code, b.title, b.status, b.version_number, b.parent_batch_id,
             rp.name AS reporting_period_name, b.submitted_at, b.approved_at, b.remarks, b.updated_at,
             (SELECT COUNT(*)::int FROM submission_records sr WHERE sr.batch_id = b.id) AS record_count
      FROM submission_batches b
      LEFT JOIN reporting_periods rp ON rp.id = b.reporting_period_id
      WHERE b.department_id = $1
    `;
    const params: unknown[] = [deptId];
    if (statusFilter) {
      sql += ` AND b.status = $2`;
      params.push(statusFilter);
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
    const details = await getOwnedBatch(Number(req.params.batchId), req.authUser!.department_id!);
    res.json(serializeBatch(details));
  } catch (err) {
    next(err);
  }
});

router.post("/submissions", async (req, res, next) => {
  try {
    const parsed = createSubmissionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ detail: parsed.error.flatten() });
      return;
    }
    const payload = parsed.data;
    const user = req.authUser!;
    const deptId = user.department_id!;
    const template = await getDepartmentTemplate(deptId);
    const pubVer = template.active_version!;

    const periodRes = payload.reporting_period_id
      ? await pool.query(`SELECT * FROM reporting_periods WHERE id = $1`, [payload.reporting_period_id])
      : await pool.query(`SELECT * FROM reporting_periods WHERE is_active = TRUE ORDER BY id DESC LIMIT 1`);
    const period = periodRes.rows[0];
    if (!period) {
      res.status(400).json({ detail: "No active reporting period configured." });
      return;
    }

    const validWs = new Map(
      (pubVer.worksheets as Array<{ id: number; worksheet_name: string; is_enabled: boolean }>)
        .filter((w) => w.is_enabled)
        .map((w) => [w.id, w])
    );

    const newBatchId = await withTransaction(async (client) => {
      const code = generateBatchCode(user.department_code!, 1);
      const ins = await client.query(
        `INSERT INTO submission_batches
         (department_id, template_id, template_version_id, reporting_period_id, batch_code, title, status, version_number, remarks)
         VALUES ($1, $2, $3, $4, $5, $6, 'DRAFT', 1, $7) RETURNING id`,
        [
          deptId,
          template.id,
          pubVer.id,
          period.id,
          code,
          payload.title || `${user.department_name} — ${period.name}`,
          payload.remarks ?? null,
        ]
      );
      const bId = ins.rows[0].id as number;

      for (let i = 0; i < payload.records.length; i++) {
        const r = payload.records[i];
        const ws = validWs.get(r.worksheet_id);
        if (!ws) {
          throw new HttpError(
            400,
            `Worksheet id ${r.worksheet_id} does not belong to your department template.`
          );
        }
        await client.query(
          `INSERT INTO submission_records
           (batch_id, department_id, template_id, template_version_id, reporting_period_id, worksheet_id, worksheet_name, row_order, data_json, record_status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'DRAFT')`,
          [
            bId,
            deptId,
            template.id,
            pubVer.id,
            period.id,
            ws.id,
            ws.worksheet_name,
            r.row_order || i + 1,
            JSON.stringify(r.data_json || {}),
          ]
        );
      }

      await client.query(
        `INSERT INTO submission_history (batch_id, department_id, actor_user_id, from_status, to_status, action, comment, snapshot_summary_json)
         VALUES ($1, $2, $3, NULL, 'DRAFT', 'CREATE_DRAFT', 'Created draft submission.', $4)`,
        [bId, deptId, user.id, JSON.stringify({ record_count: payload.records.length })]
      );

      await writeAuditLog(client, {
        action: "CREATE_SUBMISSION_DRAFT",
        resourceType: "submission_batch",
        resourceId: String(bId),
        user,
        departmentId: deptId,
        req,
      });

      return bId;
    });

    res.status(201).json(serializeBatch(await getBatchWithDetails(newBatchId)));
  } catch (err) {
    next(err);
  }
});

router.put("/submissions/:batchId", async (req, res, next) => {
  try {
    const parsed = updateSubmissionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ detail: parsed.error.flatten() });
      return;
    }
    const payload = parsed.data;
    const user = req.authUser!;
    const deptId = user.department_id!;
    const batchId = Number(req.params.batchId);

    await withTransaction(async (client) => {
      const details = await getBatchWithDetails(batchId, client);
      const { batch, records } = details;
      if (batch.department_id !== deptId) {
        throw new HttpError(403, "Access denied: you cannot access another department's submission.");
      }
      if (!EDITABLE_STATUSES.has(batch.status)) {
        throw new HttpError(
          403,
          `Submission in status '${batch.status}' is read-only and cannot be modified directly.`
        );
      }

      const wsRes = await client.query(
        `SELECT id, worksheet_name, is_enabled FROM worksheets WHERE template_version_id = $1 AND is_enabled = TRUE`,
        [batch.template_version_id]
      );
      const validWs = new Map(wsRes.rows.map((w) => [w.id, w]));

      if (payload.title !== undefined && payload.title !== null) {
        await client.query(`UPDATE submission_batches SET title = $1, updated_at = NOW() WHERE id = $2`, [
          payload.title,
          batchId,
        ]);
      }
      if (payload.remarks !== undefined) {
        await client.query(`UPDATE submission_batches SET remarks = $1, updated_at = NOW() WHERE id = $2`, [
          payload.remarks,
          batchId,
        ]);
      }

      const origById = new Map<number, unknown>();
      for (const r of records) {
        if (r.original_values_json) origById.set(r.id, r.original_values_json);
      }

      await client.query(`DELETE FROM submission_records WHERE batch_id = $1`, [batchId]);

      for (let i = 0; i < payload.records.length; i++) {
        const r = payload.records[i];
        const ws = validWs.get(r.worksheet_id);
        if (!ws) {
          throw new HttpError(400, `Invalid worksheet_id ${r.worksheet_id} for this template version.`);
        }
        const orig = r.id ? origById.get(r.id) : null;
        await client.query(
          `INSERT INTO submission_records
           (batch_id, department_id, template_id, template_version_id, reporting_period_id, worksheet_id, worksheet_name, row_order, data_json, original_values_json, record_status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            batchId,
            deptId,
            batch.template_id,
            batch.template_version_id,
            batch.reporting_period_id,
            ws.id,
            ws.worksheet_name,
            r.row_order || i + 1,
            JSON.stringify(r.data_json || {}),
            orig ? JSON.stringify(orig) : null,
            batch.status,
          ]
        );
      }

      await writeAuditLog(client, {
        action: "UPDATE_SUBMISSION_DRAFT",
        resourceType: "submission_batch",
        resourceId: String(batchId),
        user,
        departmentId: deptId,
        req,
        details: { record_count: payload.records.length },
      });
    });

    res.json(serializeBatch(await getBatchWithDetails(batchId)));
  } catch (err) {
    next(err);
  }
});

router.post("/submissions/:batchId/validate", async (req, res, next) => {
  try {
    const details = await getOwnedBatch(Number(req.params.batchId), req.authUser!.department_id!);
    const result = await validateBatch(details.batch.id, true);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post("/submissions/:batchId/submit", async (req, res, next) => {
  try {
    const user = req.authUser!;
    const details = await getOwnedBatch(Number(req.params.batchId), user.department_id!);
    const updated = await submitBatch(details.batch.id, user, false);
    await writeAuditLog(pool, {
      action: "SUBMIT_BATCH",
      resourceType: "submission_batch",
      resourceId: String(details.batch.id),
      user,
      departmentId: user.department_id,
      req,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/submissions/:batchId/resubmit", async (req, res, next) => {
  try {
    const user = req.authUser!;
    const details = await getOwnedBatch(Number(req.params.batchId), user.department_id!);
    const updated = await submitBatch(details.batch.id, user, true);
    await writeAuditLog(pool, {
      action: "RESUBMIT_BATCH",
      resourceType: "submission_batch",
      resourceId: String(details.batch.id),
      user,
      departmentId: user.department_id,
      req,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/submissions/:batchId/new-version", async (req, res, next) => {
  try {
    const user = req.authUser!;
    const details = await getOwnedBatch(Number(req.params.batchId), user.department_id!);
    const newBatch = await createAmendmentVersion(details.batch.id, user);
    await writeAuditLog(pool, {
      action: "CREATE_AMENDMENT_VERSION",
      resourceType: "submission_batch",
      resourceId: String(newBatch.id),
      user,
      departmentId: user.department_id,
      req,
      details: { parent_batch_id: details.batch.id, version_number: newBatch.version_number },
    });
    res.json(newBatch);
  } catch (err) {
    next(err);
  }
});

export default router;
