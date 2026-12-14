import { Router } from "express";
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { z } from "zod";
import { env } from "../config/env.js";
import { pool, withTransaction } from "../db/pool.js";
import { requireAuth, requireSuperAdmin, writeAuditLog } from "../middleware/auth.js";
import { loadTemplateDetail } from "../services/templateQueries.js";

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.maxUploadSizeMb * 1024 * 1024 },
});

const configureSchema = z.object({
  create_new_version: z.boolean().default(false),
  config_notes: z.string().nullish(),
  worksheets: z.array(
    z.object({
      id: z.number(),
      worksheet_name: z.string(),
      worksheet_role: z.string().default("SUBFORM_TAB"),
      title: z.string().nullish(),
      subtitle_notes: z.string().nullish(),
      is_enabled: z.boolean().default(true),
      fields: z.array(
        z.object({
          id: z.number().optional(),
          field_key: z.string().optional(),
          display_label: z.string().min(1).max(500),
          data_type: z.string(),
          control_type: z.string(),
          unit: z.string().nullish(),
          instructions: z.string().nullish(),
          section_name: z.string().nullish(),
          is_required: z.boolean().default(false),
          is_readonly: z.boolean().default(false),
          is_enabled: z.boolean().default(true),
          dropdown_options_json: z.array(z.string()).default([]),
          validation_rules: z
            .array(
              z.object({
                id: z.number().optional(),
                rule_type: z.string(),
                rule_config_json: z.record(z.unknown()).default({}),
                error_message: z.string().nullish(),
                is_active: z.boolean().default(true),
                is_admin_approved: z.boolean().default(true),
              })
            )
            .default([]),
        })
      ),
    })
  ),
});

router.get("/templates", requireAuth, async (req, res, next) => {
  try {
    const user = req.authUser!;
    let sql = `
      SELECT t.id, t.filename, t.department_id, d.name AS department_name, d.chapter_ref,
             t.mapping_confidence, t.is_departmental_template, t.is_active,
             COALESCE((SELECT MAX(tv.version_number) FROM template_versions tv WHERE tv.template_id = t.id), 1)::int AS latest_version
      FROM excel_templates t
      LEFT JOIN departments d ON d.id = t.department_id
    `;
    const params: unknown[] = [];
    if (user.role !== "SUPER_ADMIN") {
      if (!user.department_id) {
        res.status(403).json({ detail: "No department assigned." });
        return;
      }
      sql += ` WHERE t.department_id = $1`;
      params.push(user.department_id);
    }
    sql += ` ORDER BY t.filename ASC`;
    const { rows } = await pool.query(sql, params);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.get("/templates/:templateId", requireAuth, async (req, res, next) => {
  try {
    const templateId = Number(req.params.templateId);
    const versionId = req.query.version_id ? Number(req.query.version_id) : undefined;
    const detail = await loadTemplateDetail(templateId, versionId);
    if (!detail) {
      res.status(404).json({ detail: "Template not found." });
      return;
    }

    const user = req.authUser!;
    if (user.role !== "SUPER_ADMIN" && detail.department_id !== user.department_id) {
      res.status(403).json({ detail: "Access denied to another department's template." });
      return;
    }

    res.json(detail);
  } catch (err) {
    next(err);
  }
});

router.post(
  "/admin/templates/:templateId/configure",
  requireAuth,
  requireSuperAdmin,
  async (req, res, next) => {
    try {
      const templateId = Number(req.params.templateId);
      const parsed = configureSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(422).json({ detail: parsed.error.flatten() });
        return;
      }
      const payload = parsed.data;
      const adminUser = req.authUser!;

      const targetVersionId = await withTransaction(async (client) => {
        const tmplRes = await client.query(`SELECT * FROM excel_templates WHERE id = $1`, [templateId]);
        const tmpl = tmplRes.rows[0];
        if (!tmpl) {
          throw Object.assign(new Error("Template not found."), { status: 404 });
        }

        const verRes = await client.query(
          `SELECT * FROM template_versions WHERE template_id = $1 AND status = 'PUBLISHED' ORDER BY version_number DESC LIMIT 1`,
          [templateId]
        );
        const currentVer = verRes.rows[0];
        if (!currentVer) {
          throw Object.assign(new Error("No published template version to configure."), { status: 400 });
        }

        let outVerId = currentVer.id as number;
        let outVerNum = currentVer.version_number as number;

        if (payload.create_new_version) {
          await client.query(`UPDATE template_versions SET status = 'ARCHIVED' WHERE id = $1`, [
            currentVer.id,
          ]);
          outVerNum = Number(currentVer.version_number) + 1;
          const insVer = await client.query(
            `INSERT INTO template_versions (template_id, version_number, status, config_notes, configured_by_user_id, published_at)
             VALUES ($1, $2, 'PUBLISHED', $3, $4, NOW()) RETURNING id`,
            [
              templateId,
              outVerNum,
              payload.config_notes || `Configured by ${adminUser.username}`,
              adminUser.id,
            ]
          );
          outVerId = insVer.rows[0].id as number;

          const oldWsRes = await client.query(
            `SELECT * FROM worksheets WHERE template_version_id = $1 ORDER BY worksheet_order ASC`,
            [currentVer.id]
          );
          const wsInputById = new Map(payload.worksheets.map((w) => [w.id, w]));

          for (const oldWs of oldWsRes.rows) {
            const win = wsInputById.get(oldWs.id);
            const insWs = await client.query(
              `INSERT INTO worksheets (template_version_id, worksheet_name, source_sheet_name, worksheet_order, title, subtitle_notes, header_start_row, header_end_row, column_index_row, data_start_row, worksheet_role, is_enabled, metadata_json)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
              [
                outVerId,
                win ? win.worksheet_name : oldWs.worksheet_name,
                oldWs.source_sheet_name,
                oldWs.worksheet_order,
                win && win.title !== undefined ? win.title : oldWs.title,
                win && win.subtitle_notes !== undefined ? win.subtitle_notes : oldWs.subtitle_notes,
                oldWs.header_start_row,
                oldWs.header_end_row,
                oldWs.column_index_row,
                oldWs.data_start_row,
                win ? win.worksheet_role : oldWs.worksheet_role,
                win ? win.is_enabled : oldWs.is_enabled,
                oldWs.metadata_json ? JSON.stringify(oldWs.metadata_json) : null,
              ]
            );
            const newWsId = insWs.rows[0].id as number;

            const oldFieldsRes = await client.query(
              `SELECT * FROM form_fields WHERE worksheet_id = $1 ORDER BY field_order ASC`,
              [oldWs.id]
            );
            const fieldsInById = new Map(
              (win?.fields || []).filter((f) => f.id).map((f) => [f.id!, f])
            );
            const secCache = new Map<string, number>();

            for (const oldF of oldFieldsRes.rows) {
              const fin = fieldsInById.get(oldF.id);
              let secId: number | null = null;
              if (fin?.section_name && fin.section_name.trim()) {
                const sname = fin.section_name.trim();
                if (!secCache.has(sname)) {
                  const insS = await client.query(
                    `INSERT INTO form_sections (worksheet_id, section_name, section_order) VALUES ($1, $2, $3) RETURNING id`,
                    [newWsId, sname, secCache.size + 1]
                  );
                  secCache.set(sname, insS.rows[0].id);
                }
                secId = secCache.get(sname)!;
              }

              const insF = await client.query(
                `INSERT INTO form_fields
                 (worksheet_id, section_id, field_key, source_column_letter, source_column_index, source_column_name, display_label, header_hierarchy_json, field_order, data_type, control_type, unit, instructions, is_required, is_readonly, is_enabled, is_formula, formula_expression, dropdown_options_json)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
                 RETURNING id`,
                [
                  newWsId,
                  secId,
                  oldF.field_key,
                  oldF.source_column_letter,
                  oldF.source_column_index,
                  oldF.source_column_name,
                  fin ? fin.display_label : oldF.display_label,
                  JSON.stringify(oldF.header_hierarchy_json || []),
                  oldF.field_order,
                  fin ? fin.data_type : oldF.data_type,
                  fin ? fin.control_type : oldF.control_type,
                  fin ? fin.unit ?? null : oldF.unit,
                  fin ? fin.instructions ?? null : oldF.instructions,
                  fin ? fin.is_required : oldF.is_required,
                  fin ? fin.is_readonly : oldF.is_readonly,
                  fin ? fin.is_enabled : oldF.is_enabled,
                  oldF.is_formula,
                  oldF.formula_expression,
                  JSON.stringify(fin ? fin.dropdown_options_json : oldF.dropdown_options_json || []),
                ]
              );
              const newFieldId = insF.rows[0].id as number;

              let rulesSrc = fin?.validation_rules;
              if (!rulesSrc) {
                const oldR = await client.query(
                  `SELECT rule_type, rule_config_json, error_message, is_active, is_admin_approved FROM validation_rules WHERE form_field_id = $1`,
                  [oldF.id]
                );
                rulesSrc = oldR.rows;
              }
              for (const rItem of rulesSrc) {
                await client.query(
                  `INSERT INTO validation_rules (form_field_id, worksheet_id, rule_type, rule_config_json, error_message, is_active, is_admin_approved, created_by_user_id)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
                  [
                    newFieldId,
                    newWsId,
                    rItem.rule_type,
                    JSON.stringify(rItem.rule_config_json || {}),
                    rItem.error_message ?? null,
                    rItem.is_active ?? true,
                    rItem.is_admin_approved ?? true,
                    adminUser.id,
                  ]
                );
              }
            }
          }
        } else {
          await client.query(
            `UPDATE template_versions SET configured_by_user_id = $1, config_notes = COALESCE($2, config_notes) WHERE id = $3`,
            [adminUser.id, payload.config_notes ?? null, currentVer.id]
          );

          for (const win of payload.worksheets) {
            await client.query(
              `UPDATE worksheets SET worksheet_name = $1, worksheet_role = $2, title = $3, subtitle_notes = $4, is_enabled = $5
               WHERE id = $6 AND template_version_id = $7`,
              [
                win.worksheet_name,
                win.worksheet_role,
                win.title ?? null,
                win.subtitle_notes ?? null,
                win.is_enabled,
                win.id,
                currentVer.id,
              ]
            );

            const secRes = await client.query(
              `SELECT id, section_name FROM form_sections WHERE worksheet_id = $1`,
              [win.id]
            );
            const secByName = new Map<string, number>(
              secRes.rows.map((s) => [s.section_name, s.id])
            );

            for (const fin of win.fields) {
              if (!fin.id) continue;
              let secId: number | null = null;
              if (fin.section_name && fin.section_name.trim()) {
                const sname = fin.section_name.trim();
                if (!secByName.has(sname)) {
                  const insS = await client.query(
                    `INSERT INTO form_sections (worksheet_id, section_name, section_order) VALUES ($1, $2, $3) RETURNING id`,
                    [win.id, sname, secByName.size + 1]
                  );
                  secByName.set(sname, insS.rows[0].id);
                }
                secId = secByName.get(sname)!;
              }

              await client.query(
                `UPDATE form_fields
                 SET display_label = $1, data_type = $2, control_type = $3, unit = $4, instructions = $5,
                     section_id = COALESCE($6, section_id), is_required = $7, is_readonly = $8, is_enabled = $9, dropdown_options_json = $10
                 WHERE id = $11 AND worksheet_id = $12`,
                [
                  fin.display_label,
                  fin.data_type,
                  fin.control_type,
                  fin.unit ?? null,
                  fin.instructions ?? null,
                  secId,
                  fin.is_required,
                  fin.is_readonly,
                  fin.is_enabled,
                  JSON.stringify(fin.dropdown_options_json || []),
                  fin.id,
                  win.id,
                ]
              );

              await client.query(`DELETE FROM validation_rules WHERE form_field_id = $1`, [fin.id]);
              for (const rItem of fin.validation_rules) {
                await client.query(
                  `INSERT INTO validation_rules (form_field_id, worksheet_id, rule_type, rule_config_json, error_message, is_active, is_admin_approved, created_by_user_id)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
                  [
                    fin.id,
                    win.id,
                    rItem.rule_type,
                    JSON.stringify(rItem.rule_config_json || {}),
                    rItem.error_message ?? null,
                    rItem.is_active ?? true,
                    rItem.is_admin_approved ?? true,
                    adminUser.id,
                  ]
                );
              }
            }
          }
        }

        await writeAuditLog(client, {
          action: "CONFIGURE_TEMPLATE",
          resourceType: "excel_template",
          resourceId: String(tmpl.id),
          user: adminUser,
          departmentId: tmpl.department_id,
          req,
          details: { version_number: outVerNum, new_version: payload.create_new_version },
        });

        return outVerId;
      });

      const updated = await loadTemplateDetail(templateId, targetVersionId);
      res.json(updated);
    } catch (err) {
      const e = err as { status?: number; message?: string };
      if (e.status) {
        res.status(e.status).json({ detail: e.message });
        return;
      }
      next(err);
    }
  }
);

router.post(
  "/admin/templates/upload",
  requireAuth,
  requireSuperAdmin,
  upload.single("file"),
  async (req, res, next) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ detail: "No file uploaded." });
        return;
      }
      const origName = path.basename(file.originalname);
      const ext = path.extname(origName).toLowerCase();
      if (![".xlsx", ".xls"].includes(ext)) {
        res.status(400).json({ detail: "Only .xlsx and .xls Excel workbooks are allowed." });
        return;
      }
      if (file.buffer.length < 64) {
        res.status(400).json({ detail: "Uploaded file is empty or corrupt." });
        return;
      }
      if (ext === ".xlsx" && !file.buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
        res.status(400).json({ detail: "Invalid .xlsx file signature." });
        return;
      }
      if (ext === ".xls" && !file.buffer.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) {
        res.status(400).json({ detail: "Invalid .xls file signature." });
        return;
      }

      const destDir = path.join(env.uploadsDir, "templates");
      fs.mkdirSync(destDir, { recursive: true });
      const safeName = origName.replace(/[^A-Za-z0-9._()-]/g, "_");
      const ts = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 15);
      const destPath = path.join(destDir, `${ts}_${safeName}`);
      fs.writeFileSync(destPath, file.buffer);

      await writeAuditLog(pool, {
        action: "UPLOAD_TEMPLATE_FILE",
        resourceType: "file",
        resourceId: path.basename(destPath),
        user: req.authUser!,
        req,
        details: { original_filename: origName, size_bytes: file.buffer.length },
      });

      res.json({
        filename: path.basename(destPath),
        stored_path: destPath,
        size_bytes: file.buffer.length,
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
