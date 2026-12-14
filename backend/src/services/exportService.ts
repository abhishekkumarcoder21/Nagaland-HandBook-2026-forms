import ExcelJS from "exceljs";
import fs from "node:fs";
import path from "node:path";
import { env } from "../config/env.js";
import { pool, type Queryable } from "../db/pool.js";
import { loadWorksheetsForVersion, type WorksheetRow } from "./templateQueries.js";

function uniqueSheetName(rawName: string, used: Set<string>): string {
  const cleaned = (rawName.replace(/[\\/*?:\[\]]/g, "_").trim() || "Sheet").slice(0, 31);
  if (!used.has(cleaned)) {
    used.add(cleaned);
    return cleaned;
  }
  let idx = 2;
  while (true) {
    const suffix = `_${idx}`;
    const cand = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
    if (!used.has(cand)) {
      used.add(cand);
      return cand;
    }
    idx += 1;
  }
}

function styleHeaderCell(cell: ExcelJS.Cell): void {
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF14532D" } };
  cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
  cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  cell.border = {
    top: { style: "thin", color: { argb: "FFD1D5DB" } },
    left: { style: "thin", color: { argb: "FFD1D5DB" } },
    bottom: { style: "thin", color: { argb: "FFD1D5DB" } },
    right: { style: "thin", color: { argb: "FFD1D5DB" } },
  };
}

function styleBorder(cell: ExcelJS.Cell): void {
  cell.border = {
    top: { style: "thin", color: { argb: "FFD1D5DB" } },
    left: { style: "thin", color: { argb: "FFD1D5DB" } },
    bottom: { style: "thin", color: { argb: "FFD1D5DB" } },
    right: { style: "thin", color: { argb: "FFD1D5DB" } },
  };
}

function writeWorksheetTable(
  wsXl: ExcelJS.Worksheet,
  wsDef: WorksheetRow,
  records: Array<{
    data_json: Record<string, unknown>;
    calculated_values_json?: Record<string, unknown> | null;
    record_status?: string;
    batch_code?: string;
  }>,
  includeStatusCol = false
): void {
  const fields = [...wsDef.fields]
    .filter((f) => f.is_enabled)
    .sort((a, b) => a.field_order - b.field_order);
  const colCount = fields.length + (includeStatusCol ? 2 : 0);

  const titleCell = wsXl.getCell(1, 1);
  titleCell.value = wsDef.title || wsDef.worksheet_name;
  titleCell.font = { name: "Calibri", size: 13, bold: true, color: { argb: "FF14532D" } };
  if (colCount > 1) {
    wsXl.mergeCells(1, 1, 1, colCount);
  }

  let rowCursor = 2;
  if (wsDef.subtitle_notes) {
    const firstNote = wsDef.subtitle_notes.split(/\r?\n/)[0].slice(0, 200);
    const subCell = wsXl.getCell(rowCursor, 1);
    subCell.value = firstNote;
    subCell.font = { name: "Calibri", size: 10, italic: true, color: { argb: "FF374151" } };
    rowCursor += 1;
  }

  const headerRow = rowCursor;
  fields.forEach((fld, i) => {
    const colIdx = i + 1;
    let label = fld.display_label;
    if (fld.unit && !label.toLowerCase().includes(fld.unit.toLowerCase())) {
      label = `${label} (${fld.unit})`;
    }
    const cell = wsXl.getCell(headerRow, colIdx);
    cell.value = label;
    styleHeaderCell(cell);
    wsXl.getColumn(colIdx).width = Math.max(16, Math.min(38, label.length + 4));
  });

  if (includeStatusCol) {
    const c1 = wsXl.getCell(headerRow, fields.length + 1);
    c1.value = "Batch Code";
    styleHeaderCell(c1);
    wsXl.getColumn(fields.length + 1).width = 24;

    const c2 = wsXl.getCell(headerRow, fields.length + 2);
    c2.value = "Submission Status";
    styleHeaderCell(c2);
    wsXl.getColumn(fields.length + 2).width = 20;
  }

  const idxRow = headerRow + 1;
  for (let i = 1; i <= colCount; i++) {
    const c = wsXl.getCell(idxRow, i);
    c.value = i;
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDCFCE7" } };
    c.alignment = { horizontal: "center" };
    styleBorder(c);
  }

  let dataRow = idxRow + 1;
  for (const rec of records) {
    fields.forEach((fld, i) => {
      let val: unknown = (rec.data_json || {})[fld.field_key];
      if (
        fld.is_formula &&
        rec.calculated_values_json &&
        fld.field_key in rec.calculated_values_json
      ) {
        val = rec.calculated_values_json[fld.field_key];
      }
      const c = wsXl.getCell(dataRow, i + 1);
      c.value = (val ?? null) as ExcelJS.CellValue;
      styleBorder(c);
    });
    if (includeStatusCol) {
      const c1 = wsXl.getCell(dataRow, fields.length + 1);
      c1.value = rec.batch_code || "";
      styleBorder(c1);
      const c2 = wsXl.getCell(dataRow, fields.length + 2);
      c2.value = rec.record_status || "";
      styleBorder(c2);
    }
    dataRow += 1;
  }
}

export async function exportDepartmentWorkbook(
  departmentId: number,
  mode: "approved" | "history" | "original_template" = "approved",
  db: Queryable = pool
): Promise<string> {
  fs.mkdirSync(env.exportsDir, { recursive: true });

  const deptRes = await db.query(`SELECT * FROM departments WHERE id = $1`, [departmentId]);
  const dept = deptRes.rows[0];
  if (!dept) throw new Error("Department not found.");

  const tmplRes = await db.query(
    `SELECT * FROM excel_templates WHERE department_id = $1 AND is_active = TRUE ORDER BY id ASC LIMIT 1`,
    [departmentId]
  );
  const tmpl = tmplRes.rows[0];
  if (!tmpl) {
    throw new Error(`No active Excel template assigned to department '${dept.name}'.`);
  }

  const verRes = await db.query(
    `SELECT * FROM template_versions WHERE template_id = $1 AND status = 'PUBLISHED' ORDER BY version_number DESC LIMIT 1`,
    [tmpl.id]
  );
  const tver = verRes.rows[0];
  if (!tver) {
    throw new Error(`No published template version for '${dept.name}'.`);
  }

  const worksheets = await loadWorksheetsForVersion(tver.id, db);
  const enabledWs = worksheets.filter((w) => w.is_enabled);

  const batchSql =
    mode === "history"
      ? `SELECT * FROM submission_batches WHERE department_id = $1 ORDER BY created_at DESC`
      : `SELECT * FROM submission_batches WHERE department_id = $1 AND status = 'APPROVED' ORDER BY approved_at DESC NULLS LAST, version_number DESC LIMIT 1`;

  const batchesRes = await db.query(batchSql, [departmentId]);
  const batches = batchesRes.rows;
  const batchIds = batches.map((b) => b.id);
  const batchCodeById = new Map<number, string>(batches.map((b) => [b.id, b.batch_code]));

  const recordsByWs = new Map<number, Array<{
    data_json: Record<string, unknown>;
    calculated_values_json?: Record<string, unknown> | null;
    record_status?: string;
    batch_code?: string;
  }>>();

  if (batchIds.length > 0) {
    const recsRes = await db.query(
      `SELECT * FROM submission_records WHERE batch_id = ANY($1::int[]) ORDER BY batch_id DESC, row_order ASC`,
      [batchIds]
    );
    for (const r of recsRes.rows) {
      const list = recordsByWs.get(r.worksheet_id) || [];
      list.push({
        ...r,
        batch_code: batchCodeById.get(r.batch_id) || "",
      });
      recordsByWs.set(r.worksheet_id, list);
    }
  }

  const ts = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 15);
  const safeCode = String(dept.code).replace(/[^A-Za-z0-9_-]/g, "_");
  const outPath = path.join(env.exportsDir, `${safeCode}_${mode}_${ts}.xlsx`);

  const srcPath = path.isAbsolute(tmpl.file_path)
    ? tmpl.file_path
    : path.resolve(env.sourceDepartmentsDir, tmpl.filename);
  const isStacked = enabledWs.some(
    (w) => w.worksheet_name.includes("(") && w.worksheet_name !== w.source_sheet_name
  );

  if (
    mode === "original_template" &&
    tmpl.file_extension === ".xlsx" &&
    fs.existsSync(srcPath) &&
    !isStacked
  ) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(srcPath);
    const wsBySrcName = new Map(enabledWs.map((w) => [w.source_sheet_name, w]));

    for (const xlWs of wb.worksheets) {
      const wdef = wsBySrcName.get(xlWs.name);
      if (!wdef) continue;

      for (let r = wdef.data_start_row; r <= xlWs.rowCount; r++) {
        const row = xlWs.getRow(r);
        for (let c = 1; c <= Math.min(xlWs.columnCount, 80); c++) {
          const cell = row.getCell(c);
          if (cell.isMerged && cell.master !== cell) continue;
          cell.value = null;
        }
      }

      const recs = recordsByWs.get(wdef.id) || [];
      const fields = [...wdef.fields]
        .filter((f) => f.is_enabled)
        .sort((a, b) => a.field_order - b.field_order);

      recs.forEach((rec, offset) => {
        const targetR = wdef.data_start_row + offset;
        for (const fld of fields) {
          let val: unknown = (rec.data_json || {})[fld.field_key];
          if (
            fld.is_formula &&
            rec.calculated_values_json &&
            fld.field_key in rec.calculated_values_json
          ) {
            val = rec.calculated_values_json[fld.field_key];
          }
          xlWs.getCell(targetR, fld.source_column_index).value = (val ??
            null) as ExcelJS.CellValue;
        }
      });
    }

    await wb.xlsx.writeFile(outPath);
    return outPath;
  }

  const wb = new ExcelJS.Workbook();
  const usedNames = new Set<string>();

  const summaryWs = wb.addWorksheet(uniqueSheetName("Department Summary", usedNames));
  summaryWs.getCell(1, 1).value = `Nagaland Statistical Handbook 2026 — ${dept.name}`;
  summaryWs.getCell(1, 1).font = { name: "Calibri", size: 13, bold: true, color: { argb: "FF14532D" } };
  summaryWs.getCell(2, 1).value = `Export Mode: ${mode.toUpperCase()} | Chapter: ${dept.chapter_ref} | Generated: ${new Date().toISOString()}`;
  summaryWs.getCell(4, 1).value = "Source Template";
  summaryWs.getCell(4, 2).value = tmpl.filename;
  summaryWs.getCell(5, 1).value = "Included Batches";
  summaryWs.getCell(5, 2).value = batches.length;
  summaryWs.getCell(6, 1).value = "Status Scope";
  summaryWs.getCell(6, 2).value =
    mode === "history"
      ? "ALL SUBMISSION HISTORY (with Status column)"
      : "APPROVED ONLY";

  for (const wdef of enabledWs) {
    const xlWs = wb.addWorksheet(uniqueSheetName(wdef.worksheet_name, usedNames));
    writeWorksheetTable(xlWs, wdef, recordsByWs.get(wdef.id) || [], mode === "history");
  }

  await wb.xlsx.writeFile(outPath);
  return outPath;
}

export async function exportConsolidatedHandbook(db: Queryable = pool): Promise<string> {
  fs.mkdirSync(env.exportsDir, { recursive: true });
  const ts = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 15);
  const outPath = path.join(
    env.exportsDir,
    `Nagaland_Handbook_2026_Consolidated_Approved_${ts}.xlsx`
  );

  const wb = new ExcelJS.Workbook();
  const usedNames = new Set<string>();
  const summaryWs = wb.addWorksheet(uniqueSheetName("Handbook Summary", usedNames));

  summaryWs.getCell(1, 1).value =
    "NAGALAND STATISTICAL HANDBOOK 2026 — CONSOLIDATED APPROVED DATA SUMMARY";
  summaryWs.getCell(1, 1).font = {
    name: "Calibri",
    size: 13,
    bold: true,
    color: { argb: "FF14532D" },
  };
  summaryWs.mergeCells("A1:G1");
  summaryWs.getCell(2, 1).value = `Generated: ${new Date().toISOString()} | Approved Records Only`;

  const headers = [
    "Chapter",
    "Department Code",
    "Department Name",
    "Template File",
    "Latest Approved Batch",
    "Approved At",
    "Approved Records Count",
  ];
  headers.forEach((h, i) => {
    const c = summaryWs.getCell(4, i + 1);
    c.value = h;
    styleHeaderCell(c);
    summaryWs.getColumn(i + 1).width = i === 2 ? 42 : 24;
  });

  const deptsRes = await db.query(
    `SELECT * FROM departments ORDER BY chapter_ref ASC, name ASC`
  );
  let sRow = 5;

  for (const dept of deptsRes.rows) {
    const tmplRes = await db.query(
      `SELECT * FROM excel_templates WHERE department_id = $1 AND is_active = TRUE ORDER BY id ASC LIMIT 1`,
      [dept.id]
    );
    const tmpl = tmplRes.rows[0];

    const batchRes = await db.query(
      `SELECT * FROM submission_batches WHERE department_id = $1 AND status = 'APPROVED' ORDER BY approved_at DESC NULLS LAST, version_number DESC LIMIT 1`,
      [dept.id]
    );
    const approvedBatch = batchRes.rows[0];

    let recs: Array<{
      worksheet_id: number;
      data_json: Record<string, unknown>;
      calculated_values_json?: Record<string, unknown> | null;
    }> = [];
    if (approvedBatch) {
      const rRes = await db.query(
        `SELECT * FROM submission_records WHERE batch_id = $1 ORDER BY row_order ASC`,
        [approvedBatch.id]
      );
      recs = rRes.rows;
    }

    const rowVals = [
      dept.chapter_ref,
      dept.code,
      dept.name,
      tmpl ? tmpl.filename : "Unassigned",
      approvedBatch ? approvedBatch.batch_code : "No Approved Submission",
      approvedBatch?.approved_at
        ? new Date(approvedBatch.approved_at).toISOString().slice(0, 16).replace("T", " ")
        : "-",
      recs.length,
    ];
    rowVals.forEach((v, i) => {
      const c = summaryWs.getCell(sRow, i + 1);
      c.value = v;
      styleBorder(c);
    });
    sRow += 1;

    if (approvedBatch && tmpl && recs.length > 0) {
      const verRes = await db.query(
        `SELECT id FROM template_versions WHERE template_id = $1 AND status = 'PUBLISHED' ORDER BY version_number DESC LIMIT 1`,
        [tmpl.id]
      );
      const ver = verRes.rows[0];
      if (!ver) continue;

      const wsDefs = (await loadWorksheetsForVersion(ver.id, db)).filter((w) => w.is_enabled);
      const recsByWs = new Map<number, typeof recs>();
      for (const r of recs) {
        const list = recsByWs.get(r.worksheet_id) || [];
        list.push(r);
        recsByWs.set(r.worksheet_id, list);
      }

      for (const wdef of wsDefs) {
        const wsRecs = recsByWs.get(wdef.id) || [];
        if (wsRecs.length === 0) continue;
        const tabLabel = `${dept.chapter_ref}_${wdef.worksheet_name}`;
        const xlWs = wb.addWorksheet(uniqueSheetName(tabLabel, usedNames));
        writeWorksheetTable(xlWs, wdef, wsRecs, false);
      }
    }
  }

  await wb.xlsx.writeFile(outPath);
  return outPath;
}

export async function exportPendingSubmissions(db: Queryable = pool): Promise<string> {
  fs.mkdirSync(env.exportsDir, { recursive: true });
  const ts = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 15);
  const outPath = path.join(env.exportsDir, `Pending_Submissions_Report_${ts}.xlsx`);

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Pending Submissions");
  ws.getCell(1, 1).value = "Nagaland Handbook 2026 — Pending & Returned Submissions";
  ws.getCell(1, 1).font = { name: "Calibri", size: 13, bold: true, color: { argb: "FF14532D" } };

  const headers = [
    "Batch Code",
    "Department",
    "Chapter",
    "Status",
    "Version",
    "Submitted At",
    "Record Count",
    "Remarks",
  ];
  headers.forEach((h, i) => {
    const c = ws.getCell(3, i + 1);
    c.value = h;
    styleHeaderCell(c);
    ws.getColumn(i + 1).width = 24;
  });

  const res = await db.query(
    `SELECT b.*, d.name AS department_name, d.chapter_ref,
            (SELECT COUNT(*)::int FROM submission_records sr WHERE sr.batch_id = b.id) AS record_count
     FROM submission_batches b
     JOIN departments d ON d.id = b.department_id
     WHERE b.status IN ('SUBMITTED', 'UNDER_REVIEW', 'RESUBMITTED', 'CORRECTION_REQUESTED')
     ORDER BY b.submitted_at DESC NULLS LAST`
  );

  res.rows.forEach((b, idx) => {
    const rIdx = 4 + idx;
    const vals = [
      b.batch_code,
      b.department_name,
      b.chapter_ref,
      b.status,
      b.version_number,
      b.submitted_at ? new Date(b.submitted_at).toISOString().slice(0, 16).replace("T", " ") : "-",
      b.record_count,
      b.remarks || "",
    ];
    vals.forEach((v, ci) => {
      const c = ws.getCell(rIdx, ci + 1);
      c.value = v;
      styleBorder(c);
    });
  });

  await wb.xlsx.writeFile(outPath);
  return outPath;
}
