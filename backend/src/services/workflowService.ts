import crypto from "node:crypto";
import { pool, withTransaction, type Queryable } from "../db/pool.js";
import type { AuthUser } from "../middleware/auth.js";
import { loadWorksheetsForVersion } from "./templateQueries.js";
import { validateWorksheetRecords } from "./validationEngine.js";

export const EDITABLE_STATUSES = new Set(["DRAFT", "CORRECTION_REQUESTED", "REJECTED"]);
export const REVIEWABLE_STATUSES = new Set(["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"]);

export class HttpError extends Error {
  status: number;
  detail: unknown;

  constructor(status: number, detail: unknown) {
    super(typeof detail === "string" ? detail : "Request error");
    this.status = status;
    this.detail = detail;
  }
}

export function generateBatchCode(deptCode: string, versionNumber = 1): string {
  const d = new Date();
  const ts = [
    d.getUTCFullYear(),
    String(d.getUTCMonth() + 1).padStart(2, "0"),
    String(d.getUTCDate()).padStart(2, "0"),
    String(d.getUTCHours()).padStart(2, "0"),
    String(d.getUTCMinutes()).padStart(2, "0"),
    String(d.getUTCSeconds()).padStart(2, "0"),
  ].join("");
  const suffix = crypto.randomBytes(2).toString("hex").toUpperCase();
  const shortDept = deptCode.replace("DEPT_", "").slice(0, 16);
  return `NHB26-${shortDept}-V${versionNumber}-${ts}-${suffix}`;
}

export async function getBatchWithDetails(batchId: number, db: Queryable = pool) {
  const bRes = await db.query(
    `SELECT b.*, d.name AS department_name, d.code AS department_code, d.chapter_ref AS department_chapter,
            rp.name AS reporting_period_name, rp.code AS reporting_period_code,
            rp.fiscal_year AS reporting_period_fy, rp.submission_deadline,
            rp.is_active AS period_active, rp.is_locked AS period_locked
     FROM submission_batches b
     JOIN departments d ON d.id = b.department_id
     JOIN reporting_periods rp ON rp.id = b.reporting_period_id
     WHERE b.id = $1`,
    [batchId]
  );
  const batch = bRes.rows[0];
  if (!batch) {
    throw new HttpError(404, "Submission batch not found.");
  }

  const recsRes = await db.query(
    `SELECT * FROM submission_records WHERE batch_id = $1 ORDER BY worksheet_id ASC, row_order ASC`,
    [batchId]
  );
  const histRes = await db.query(
    `SELECT * FROM submission_history WHERE batch_id = $1 ORDER BY created_at ASC, id ASC`,
    [batchId]
  );
  const actRes = await db.query(
    `SELECT * FROM approval_actions WHERE batch_id = $1 ORDER BY created_at ASC, id ASC`,
    [batchId]
  );

  return {
    batch,
    records: recsRes.rows,
    history: histRes.rows,
    approvalActions: actRes.rows,
  };
}

export function serializeBatch(data: Awaited<ReturnType<typeof getBatchWithDetails>>) {
  const { batch, records, history, approvalActions } = data;
  return {
    id: batch.id,
    batch_code: batch.batch_code,
    title: batch.title,
    status: batch.status,
    version_number: batch.version_number,
    parent_batch_id: batch.parent_batch_id,
    department_id: batch.department_id,
    department_name: batch.department_name || null,
    template_id: batch.template_id,
    template_version_id: batch.template_version_id,
    reporting_period_id: batch.reporting_period_id,
    reporting_period_name: batch.reporting_period_name || null,
    submitted_at: batch.submitted_at ? new Date(batch.submitted_at).toISOString() : null,
    reviewed_at: batch.reviewed_at ? new Date(batch.reviewed_at).toISOString() : null,
    approved_at: batch.approved_at ? new Date(batch.approved_at).toISOString() : null,
    locked_at: batch.locked_at ? new Date(batch.locked_at).toISOString() : null,
    remarks: batch.remarks,
    created_at: batch.created_at ? new Date(batch.created_at).toISOString() : null,
    updated_at: batch.updated_at ? new Date(batch.updated_at).toISOString() : null,
    record_count: records.length,
    records: records.map((r) => ({
      id: r.id,
      worksheet_id: r.worksheet_id,
      worksheet_name: r.worksheet_name,
      row_order: r.row_order,
      data_json: r.data_json || {},
      calculated_values_json: r.calculated_values_json || null,
      validation_errors_json: r.validation_errors_json || [],
      record_status: r.record_status,
    })),
    history: history.map((h) => ({
      id: h.id,
      from_status: h.from_status,
      to_status: h.to_status,
      action: h.action,
      comment: h.comment,
      created_at: h.created_at ? new Date(h.created_at).toISOString() : null,
    })),
    approval_actions: approvalActions.map((a) => ({
      id: a.id,
      action_type: a.action_type,
      reason: a.reason,
      field_feedback_json: a.field_feedback_json || null,
      created_at: a.created_at ? new Date(a.created_at).toISOString() : null,
    })),
  };
}

export async function validateBatch(
  batchId: number,
  enforceDeadline = true,
  db: Queryable = pool
) {
  const details = await getBatchWithDetails(batchId, db);
  const { batch, records } = details;
  const worksheets = await loadWorksheetsForVersion(batch.template_version_id, db);
  const wsMap = new Map(worksheets.filter((w) => w.is_enabled).map((w) => [w.id, w]));

  const recordsByWs = new Map<number, typeof records>();
  for (const rec of records) {
    const list = recordsByWs.get(rec.worksheet_id) || [];
    list.push(rec);
    recordsByWs.set(rec.worksheet_id, list);
  }

  let overallValid = true;
  const allBatchErrors: string[] = [];
  const worksheetResults: Record<string, unknown> = {};

  if (records.length === 0) {
    overallValid = false;
    allBatchErrors.push(
      "Submission contains zero records. Add at least one record before submitting."
    );
  }

  const period = {
    id: batch.reporting_period_id,
    code: batch.reporting_period_code,
    name: batch.reporting_period_name,
    fiscal_year: batch.reporting_period_fy,
    submission_deadline: batch.submission_deadline,
    is_active: batch.period_active,
    is_locked: batch.period_locked,
  };

  for (const [wsId, recs] of recordsByWs.entries()) {
    const ws = wsMap.get(wsId);
    if (!ws) {
      overallValid = false;
      allBatchErrors.push(
        `Worksheet id ${wsId} is disabled or does not belong to this template version.`
      );
      continue;
    }
    const res = validateWorksheetRecords(
      ws,
      recs.map((r) => ({ data_json: r.data_json || {} })),
      period,
      enforceDeadline
    );
    if (!res.is_valid) overallValid = false;
    allBatchErrors.push(...res.batch_errors);

    for (let idx = 0; idx < recs.length; idx++) {
      const rec = recs[idx];
      const recErrs = res.record_errors[idx] || [];
      const calc = res.calculated_values[idx] || null;
      await db.query(
        `UPDATE submission_records
         SET validation_errors_json = $1, calculated_values_json = COALESCE($2, calculated_values_json), updated_at = NOW()
         WHERE id = $3`,
        [JSON.stringify(recErrs), calc ? JSON.stringify(calc) : null, rec.id]
      );
    }

    const strRecErrors: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(res.record_errors)) {
      strRecErrors[String(k)] = v;
    }

    worksheetResults[String(wsId)] = {
      worksheet_name: ws.worksheet_name,
      is_valid: res.is_valid,
      batch_errors: res.batch_errors,
      record_errors: strRecErrors,
    };
  }

  return {
    is_valid: overallValid && allBatchErrors.length === 0,
    batch_errors: allBatchErrors,
    worksheets: worksheetResults,
  };
}

export async function submitBatch(
  batchId: number,
  actor: AuthUser,
  isResubmit = false
) {
  return withTransaction(async (client) => {
    const details = await getBatchWithDetails(batchId, client);
    const { batch, records } = details;

    if (isResubmit) {
      if (!["CORRECTION_REQUESTED", "REJECTED"].includes(batch.status)) {
        throw new HttpError(
          409,
          `Only returned or rejected submissions can be resubmitted (current status: ${batch.status}).`
        );
      }
    } else if (batch.status !== "DRAFT") {
      throw new HttpError(
        409,
        `Only DRAFT submissions can be submitted (current status: ${batch.status}).`
      );
    }

    const valResult = await validateBatch(batchId, true, client);
    if (!valResult.is_valid) {
      throw new HttpError(422, {
        message: "Validation failed. Fix highlighted errors before submitting.",
        validation: valResult,
      });
    }

    const oldStatus = batch.status;
    const targetStatus = isResubmit ? "RESUBMITTED" : "SUBMITTED";

    await client.query(
      `UPDATE submission_batches
       SET status = $1, submitted_by_user_id = $2, submitted_at = NOW(), updated_at = NOW()
       WHERE id = $3`,
      [targetStatus, actor.id, batch.id]
    );

    await client.query(
      `UPDATE submission_records
       SET record_status = $1,
           submitted_by_user_id = $2,
           original_values_json = COALESCE(original_values_json, data_json),
           updated_at = NOW()
       WHERE batch_id = $3`,
      [targetStatus, actor.id, batch.id]
    );

    await client.query(
      `INSERT INTO submission_history (batch_id, department_id, actor_user_id, from_status, to_status, action, comment, snapshot_summary_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        batch.id,
        batch.department_id,
        actor.id,
        oldStatus,
        targetStatus,
        isResubmit ? "RESUBMIT" : "SUBMIT",
        isResubmit
          ? "Resubmitted after corrections."
          : "Submitted for central administrator review.",
        JSON.stringify({ record_count: records.length }),
      ]
    );

    return serializeBatch(await getBatchWithDetails(batchId, client));
  });
}

export async function adminTransitionBatch(
  batchId: number,
  adminUser: AuthUser,
  actionType: "START_REVIEW" | "APPROVE" | "REQUEST_CORRECTION" | "REJECT",
  reason?: string | null,
  fieldFeedback?: Record<string, unknown> | null
) {
  return withTransaction(async (client) => {
    const details = await getBatchWithDetails(batchId, client);
    const { batch, records } = details;
    const oldStatus = batch.status;
    let newStatus: string;
    const trimmedReason = reason?.trim() || null;

    if (actionType === "START_REVIEW") {
      if (!["SUBMITTED", "RESUBMITTED"].includes(batch.status)) {
        throw new HttpError(409, `Cannot start review from status ${batch.status}.`);
      }
      newStatus = "UNDER_REVIEW";
      await client.query(
        `UPDATE submission_batches SET status = $1, reviewed_by_user_id = $2, reviewed_at = NOW(), updated_at = NOW() WHERE id = $3`,
        [newStatus, adminUser.id, batch.id]
      );
    } else if (actionType === "APPROVE") {
      if (!REVIEWABLE_STATUSES.has(batch.status)) {
        throw new HttpError(409, `Cannot approve submission in status ${batch.status}.`);
      }
      newStatus = "APPROVED";
      await client.query(
        `UPDATE submission_batches
         SET status = $1,
             reviewed_by_user_id = COALESCE(reviewed_by_user_id, $2),
             reviewed_at = COALESCE(reviewed_at, NOW()),
             approved_by_user_id = $2,
             approved_at = NOW(),
             locked_at = NOW(),
             updated_at = NOW()
         WHERE id = $3`,
        [newStatus, adminUser.id, batch.id]
      );
    } else if (actionType === "REQUEST_CORRECTION") {
      if (!REVIEWABLE_STATUSES.has(batch.status)) {
        throw new HttpError(409, `Cannot request correction from status ${batch.status}.`);
      }
      if (!trimmedReason || trimmedReason.length < 3) {
        throw new HttpError(422, "A clear reason is required when requesting corrections.");
      }
      newStatus = "CORRECTION_REQUESTED";
      await client.query(
        `UPDATE submission_batches
         SET status = $1, reviewed_by_user_id = $2, reviewed_at = NOW(), remarks = $3, updated_at = NOW()
         WHERE id = $4`,
        [newStatus, adminUser.id, trimmedReason, batch.id]
      );
    } else if (actionType === "REJECT") {
      if (!REVIEWABLE_STATUSES.has(batch.status)) {
        throw new HttpError(409, `Cannot reject submission from status ${batch.status}.`);
      }
      if (!trimmedReason || trimmedReason.length < 3) {
        throw new HttpError(422, "A clear reason is required when rejecting a submission.");
      }
      newStatus = "REJECTED";
      await client.query(
        `UPDATE submission_batches
         SET status = $1, reviewed_by_user_id = $2, reviewed_at = NOW(), remarks = $3, updated_at = NOW()
         WHERE id = $4`,
        [newStatus, adminUser.id, trimmedReason, batch.id]
      );
    } else {
      throw new HttpError(400, `Unsupported action_type: ${actionType}`);
    }

    await client.query(
      `UPDATE submission_records SET record_status = $1, updated_at = NOW() WHERE batch_id = $2`,
      [newStatus, batch.id]
    );

    await client.query(
      `INSERT INTO approval_actions (batch_id, department_id, admin_user_id, action_type, reason, field_feedback_json)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        batch.id,
        batch.department_id,
        adminUser.id,
        actionType,
        trimmedReason,
        fieldFeedback ? JSON.stringify(fieldFeedback) : null,
      ]
    );

    await client.query(
      `INSERT INTO submission_history (batch_id, department_id, actor_user_id, from_status, to_status, action, comment, snapshot_summary_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        batch.id,
        batch.department_id,
        adminUser.id,
        oldStatus,
        newStatus,
        actionType,
        trimmedReason || `Admin performed ${actionType}.`,
        JSON.stringify({ record_count: records.length }),
      ]
    );

    return serializeBatch(await getBatchWithDetails(batchId, client));
  });
}

export async function createAmendmentVersion(batchId: number, actor: AuthUser) {
  return withTransaction(async (client) => {
    const details = await getBatchWithDetails(batchId, client);
    const { batch, records } = details;
    if (batch.status !== "APPROVED") {
      throw new HttpError(
        409,
        "Amendment versions can only be created from APPROVED submissions."
      );
    }

    const nextVer = Number(batch.version_number) + 1;
    const newCode = generateBatchCode(batch.department_code, nextVer);
    const insBatch = await client.query(
      `INSERT INTO submission_batches
       (department_id, template_id, template_version_id, reporting_period_id, batch_code, title, status, version_number, parent_batch_id, remarks)
       VALUES ($1, $2, $3, $4, $5, $6, 'DRAFT', $7, $8, $9)
       RETURNING id`,
      [
        batch.department_id,
        batch.template_id,
        batch.template_version_id,
        batch.reporting_period_id,
        newCode,
        `${batch.title} (Amendment v${nextVer})`,
        nextVer,
        batch.id,
        `Amendment draft created from approved batch ${batch.batch_code}`,
      ]
    );
    const newBatchId = insBatch.rows[0].id as number;

    for (const r of records) {
      await client.query(
        `INSERT INTO submission_records
         (batch_id, department_id, template_id, template_version_id, reporting_period_id, worksheet_id, worksheet_name, row_order, source_row_number, data_json, original_values_json, calculated_values_json, record_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'DRAFT')`,
        [
          newBatchId,
          r.department_id,
          r.template_id,
          r.template_version_id,
          r.reporting_period_id,
          r.worksheet_id,
          r.worksheet_name,
          r.row_order,
          r.source_row_number,
          JSON.stringify(r.data_json || {}),
          JSON.stringify(r.data_json || {}),
          r.calculated_values_json ? JSON.stringify(r.calculated_values_json) : null,
        ]
      );
    }

    await client.query(
      `INSERT INTO submission_history (batch_id, department_id, actor_user_id, from_status, to_status, action, comment, snapshot_summary_json)
       VALUES ($1, $2, $3, 'APPROVED', 'DRAFT', 'CREATE_AMENDMENT_VERSION', $4, $5)`,
      [
        newBatchId,
        batch.department_id,
        actor.id,
        `Created amendment draft v${nextVer} from approved batch ${batch.batch_code}.`,
        JSON.stringify({ parent_batch_id: batch.id, record_count: records.length }),
      ]
    );

    return serializeBatch(await getBatchWithDetails(newBatchId, client));
  });
}
