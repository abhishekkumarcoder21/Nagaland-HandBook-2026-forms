import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import XLSX from "xlsx";
import { env } from "../config/env.js";
import { pool, withTransaction, type Queryable } from "../db/pool.js";

interface DeptMapping {
  department_code: string;
  department_name: string;
  chapter_ref: string;
  mapping_confidence: string;
  is_departmental_template: boolean;
  review_note?: string;
}

const WORKBOOK_DEPARTMENT_MAP: Array<[RegExp, DeptMapping]> = [
  [/^0\s*\.\s*Content/i, { department_code: "META_TOC", department_name: "Handbook Table of Contents (Reference File)", chapter_ref: "0", mapping_confidence: "ADMIN_REVIEW_REQUIRED", is_departmental_template: false, review_note: "Master table of contents workbook, not a departmental data-entry template." }],
  [/^annexure-I/i, { department_code: "META_ANNEXURE_I", department_name: "Annexure-I Publication Metadata (Reference File)", chapter_ref: "Annexure-I", mapping_confidence: "ADMIN_REVIEW_REQUIRED", is_departmental_template: false, review_note: "Publication metadata sheet, not a departmental data-entry template." }],
  [/^1\s*&\s*2\./i, { department_code: "DEPT_01_02_DES_DEMOGRAPHY", department_name: "Directorate of Economics & Statistics (General, Geography & Demography)", chapter_ref: "1 & 2", mapping_confidence: "MEDIUM", is_departmental_template: true }],
  [/^3\./i, { department_code: "DEPT_03_DES_ECONOMY", department_name: "Directorate of Economics & Statistics (Economy of the State)", chapter_ref: "3", mapping_confidence: "MEDIUM", is_departmental_template: true }],
  [/^4\./i, { department_code: "DEPT_04_AGRICULTURE", department_name: "Department of Agriculture", chapter_ref: "4", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^5\./i, { department_code: "DEPT_05_HORTICULTURE", department_name: "Department of Horticulture", chapter_ref: "5", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^6\./i, { department_code: "DEPT_06_SERICULTURE", department_name: "Department of Sericulture", chapter_ref: "6", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^7\./i, { department_code: "DEPT_07_VETERINARY", department_name: "Department of Animal Husbandry & Veterinary Services", chapter_ref: "7", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^8\./i, { department_code: "DEPT_08_FOREST", department_name: "Department of Environment, Forests & Climate Change", chapter_ref: "8", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^9\./i, { department_code: "DEPT_09_SOIL_WATER_CONSERVATION", department_name: "Department of Soil & Water Conservation", chapter_ref: "9", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^10\./i, { department_code: "DEPT_10_FISHERIES", department_name: "Department of Fisheries & Aquatic Resources", chapter_ref: "10", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^11\./i, { department_code: "DEPT_11_INDUSTRIES_COMMERCE", department_name: "Department of Industries & Commerce", chapter_ref: "11", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^12\./i, { department_code: "DEPT_12_POWER", department_name: "Department of Power", chapter_ref: "12", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^13\.\s*1\s*&\s*2/i, { department_code: "DEPT_13A_PWD_RB_HIGHWAY", department_name: "Public Works Department (R&B, Highway)", chapter_ref: "13.1-13.2", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^13\.\s*3\s*&\s*4/i, { department_code: "DEPT_13B_TRANSPORT_COMMUNICATION", department_name: "Department of Transport & Communication", chapter_ref: "13.3-13.5", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^14\./i, { department_code: "DEPT_14_POST_OFFICE", department_name: "Department of Posts (Post Office)", chapter_ref: "14", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^15\./i, { department_code: "DEPT_15_TOURISM", department_name: "Department of Tourism", chapter_ref: "15", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^16\./i, { department_code: "DEPT_16_BANKING", department_name: "Banking / Lead Bank (SLBC)", chapter_ref: "16", mapping_confidence: "MEDIUM", is_departmental_template: true }],
  [/^17\./i, { department_code: "DEPT_17_COOPERATIVE", department_name: "Department of Co-operation", chapter_ref: "17", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^18\./i, { department_code: "DEPT_18_HEALTH", department_name: "Department of Health & Family Welfare", chapter_ref: "18", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^19\./i, { department_code: "DEPT_19_SCHOOL_EDUCATION", department_name: "Department of School Education", chapter_ref: "19", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^20\./i, { department_code: "DEPT_20_HIGHER_EDUCATION", department_name: "Department of Higher Education", chapter_ref: "20", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^21\./i, { department_code: "DEPT_21_TECHNICAL_EDUCATION", department_name: "Directorate of Technical Education", chapter_ref: "21", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^22\./i, { department_code: "DEPT_22_EMPLOYMENT", department_name: "Directorate of Employment, Skill Development & Entrepreneurship", chapter_ref: "22", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^23\./i, { department_code: "DEPT_23_PUBLIC_FINANCE", department_name: "Department of Finance (Public Finance)", chapter_ref: "23", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^24\./i, { department_code: "DEPT_24_TAXES", department_name: "Department of Taxes", chapter_ref: "24", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^25\./i, { department_code: "DEPT_25_EXCISE", department_name: "Department of Excise", chapter_ref: "25", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^26\./i, { department_code: "DEPT_26_PRICE", department_name: "Directorate of Economics & Statistics (Price)", chapter_ref: "26", mapping_confidence: "MEDIUM", is_departmental_template: true }],
  [/^27\./i, { department_code: "DEPT_27_POLICE_PRISON", department_name: "Nagaland Police & Prisons", chapter_ref: "27", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^28\./i, { department_code: "DEPT_28_FIRE_EMERGENCY", department_name: "Directorate of Fire & Emergency Services", chapter_ref: "28", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^29\./i, { department_code: "DEPT_29_GEOLOGY_MINING", department_name: "Department of Geology & Mining", chapter_ref: "29", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^30\./i, { department_code: "DEPT_30_LEGAL_METROLOGY", department_name: "Department of Legal Metrology & Consumer Protection", chapter_ref: "30", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^31\./i, { department_code: "DEPT_31_LABOUR", department_name: "Department of Labour", chapter_ref: "31", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^32\./i, { department_code: "DEPT_32_PHED", department_name: "Public Health Engineering Department (PHED)", chapter_ref: "32", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^33\./i, { department_code: "DEPT_33_SOCIAL_WELFARE", department_name: "Department of Social Welfare (Social Security & Welfare Service)", chapter_ref: "33", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^34\./i, { department_code: "DEPT_34_FOOD_CIVIL_SUPPLIES", department_name: "Department of Food & Civil Supplies", chapter_ref: "34", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^35\./i, { department_code: "DEPT_35_RURAL_DEVELOPMENT", department_name: "Department of Rural Development", chapter_ref: "35", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^36\./i, { department_code: "DEPT_36_DISTRICT_ADMIN", department_name: "District Administration / Commissioner Nagaland", chapter_ref: "36", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^37\.\s*1\./i, { department_code: "DEPT_37_01_WATER_RESOURCES", department_name: "Department of Water Resources", chapter_ref: "37.1", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^37\.\s*2\./i, { department_code: "DEPT_37_02_IPR", department_name: "Directorate of Information & Public Relations (IPR)", chapter_ref: "37.2", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^37\.\s*3-4\./i, { department_code: "DEPT_37_03_ART_CULTURE", department_name: "Department of Art & Culture", chapter_ref: "37.3-37.4", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^37\.\s*5\./i, { department_code: "DEPT_37_05_ITC", department_name: "Department of Information Technology & Communication", chapter_ref: "37.5", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^37\.\s*6\./i, { department_code: "DEPT_37_06_NAGALAND_HOUSE", department_name: "Nagaland House", chapter_ref: "37.6", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^37\.\s*7\./i, { department_code: "DEPT_37_07_CEO_NAGALAND", department_name: "Chief Electoral Officer (CEO) Nagaland", chapter_ref: "37.7", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^37\.\s*8-9\./i, { department_code: "DEPT_37_08_LAND_RECORDS", department_name: "Department of Land Records & Survey", chapter_ref: "37.8-37.9", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^37\.\s*10\./i, { department_code: "DEPT_37_10_PASSPORT", department_name: "Home Department / Passport Cell (Passport Statistics)", chapter_ref: "37.10", mapping_confidence: "MEDIUM", is_departmental_template: true }],
  [/^37\.\s*11\./i, { department_code: "DEPT_37_11_PIMS", department_name: "Personnel & Administrative Reforms (PIMS)", chapter_ref: "37.11", mapping_confidence: "MEDIUM", is_departmental_template: true }],
  [/^37\.12-13\./i, { department_code: "DEPT_37_12_PLANNING", department_name: "Department of Planning & Transformation", chapter_ref: "37.12-37.13", mapping_confidence: "HIGH", is_departmental_template: true }],
  [/^37\.14-15\./i, { department_code: "DEPT_37_14_YOUTH_SPORTS", department_name: "Department of Youth Resources & Sports", chapter_ref: "37.14-37.15", mapping_confidence: "HIGH", is_departmental_template: true }],
];

export function mapWorkbookToDepartment(filename: string): DeptMapping {
  for (const [pat, info] of WORKBOOK_DEPARTMENT_MAP) {
    if (pat.test(filename)) return { ...info };
  }
  const slug = filename.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9]+/g, "_").toUpperCase().slice(0, 30);
  return {
    department_code: `UNMAPPED_${slug}`,
    department_name: path.parse(filename).name,
    chapter_ref: "UNKNOWN",
    mapping_confidence: "ADMIN_REVIEW_REQUIRED",
    is_departmental_template: true,
    review_note: "Could not automatically match filename to known chapter/department.",
  };
}

function cleanText(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

function colIndexToLetter(col: number): string {
  let s = "";
  let n = col;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function makeFieldKey(colLetter: string, headerText: string, used: Set<string>): string {
  let slug = headerText.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (!slug) slug = `col_${colLetter.toLowerCase()}`;
  slug = slug.slice(0, 80);
  const base = `${colLetter.toLowerCase()}_${slug}`;
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let i = 2;
  while (used.has(`${base}_${i}`)) i += 1;
  const k = `${base}_${i}`;
  used.add(k);
  return k;
}

function inferType(values: unknown[], isFormula: boolean, header: string): [string, string] {
  if (isFormula) return ["calculated", "readonly_number"];
  const nonEmpty = values.filter((v) => cleanText(v) !== "");
  const h = header.toLowerCase();
  if (nonEmpty.length === 0) {
    if (h.includes("date") || h.includes("as on")) return ["date", "date"];
    if (h.includes("remark") || h.includes("note") || h.includes("detail")) return ["long_text", "textarea"];
    return ["text", "text"];
  }
  let numCount = 0;
  let floatCount = 0;
  let dateCount = 0;
  let longText = 0;
  for (const v of nonEmpty) {
    if (v instanceof Date || /^\d{4}-\d{2}-\d{2}$/.test(cleanText(v))) {
      dateCount += 1;
    } else if (typeof v === "number") {
      numCount += 1;
      if (!Number.isInteger(v)) floatCount += 1;
    } else {
      const s = cleanText(v);
      const n = Number(s.replace(/,/g, "").replace(/%$/, ""));
      if (s !== "" && Number.isFinite(n)) {
        numCount += 1;
        if (s.includes(".")) floatCount += 1;
      } else if (s.length > 80) {
        longText += 1;
      }
    }
  }
  const total = nonEmpty.length;
  if (dateCount / total >= 0.7) return ["date", "date"];
  if (numCount / total >= 0.75) {
    if (h.includes("%")) return ["percentage", "number"];
    return floatCount > 0 ? ["decimal", "number"] : ["integer", "number"];
  }
  if (longText > 0) return ["long_text", "textarea"];
  return ["text", "text"];
}

export async function ensureSeedRolesAndPeriod(db: Queryable = pool): Promise<void> {
  await db.query(
    `INSERT INTO roles (name, description) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING`,
    ["SUPER_ADMIN", "Central Handbook Administrator with full system control"]
  );
  await db.query(
    `INSERT INTO roles (name, description) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING`,
    ["DEPARTMENT_USER", "Departmental nodal user restricted strictly to assigned department"]
  );
  await db.query(
    `INSERT INTO reporting_periods (code, name, fiscal_year, start_date, end_date, submission_deadline, is_active, is_locked)
     VALUES ($1, $2, $3, $4, $5, $6, TRUE, FALSE)
     ON CONFLICT (code) DO NOTHING`,
    [
      "NHB-2026",
      "Nagaland Statistical Handbook 2026",
      "2025-26",
      "2026-04-01",
      "2026-12-31",
      "2026-12-31T23:59:59Z",
    ]
  );
}

export async function ingestAllSourceTemplates(sourceDir?: string) {
  const targetDir = sourceDir || env.sourceDepartmentsDir;
  const files = fs
    .readdirSync(targetDir)
    .filter((f) => /\.(xlsx|xls)$/i.test(f) && !f.startsWith("~$"))
    .sort();

  const stats = {
    files_scanned: files.length,
    departments_created: 0,
    templates_created: 0,
    worksheets_created: 0,
    fields_created: 0,
    skipped_unchanged: 0,
  };

  await withTransaction(async (client) => {
    await ensureSeedRolesAndPeriod(client);

    for (const fn of files) {
      const fpath = path.join(targetDir, fn);
      const buf = fs.readFileSync(fpath);
      const fhash = crypto.createHash("sha256").update(buf).digest("hex");
      const mapping = mapWorkbookToDepartment(fn);

      let deptId: number | null = null;
      if (mapping.is_departmental_template) {
        const dRes = await client.query(`SELECT id FROM departments WHERE code = $1`, [
          mapping.department_code,
        ]);
        if (dRes.rows[0]) {
          deptId = dRes.rows[0].id;
        } else {
          const insD = await client.query(
            `INSERT INTO departments (code, name, chapter_ref, description, is_active)
             VALUES ($1, $2, $3, $4, TRUE) RETURNING id`,
            [
              mapping.department_code,
              mapping.department_name,
              mapping.chapter_ref,
              mapping.review_note || null,
            ]
          );
          deptId = insD.rows[0].id;
          stats.departments_created += 1;
        }
      }

      const tRes = await client.query(
        `SELECT t.id, t.file_hash_sha256, (SELECT COUNT(*)::int FROM template_versions tv WHERE tv.template_id = t.id) AS ver_cnt
         FROM excel_templates t WHERE t.filename = $1`,
        [fn]
      );
      const existingTmpl = tRes.rows[0];
      if (existingTmpl && existingTmpl.file_hash_sha256 === fhash && existingTmpl.ver_cnt > 0) {
        stats.skipped_unchanged += 1;
        continue;
      }

      let tmplId: number;
      let nextVersion = 1;
      if (!existingTmpl) {
        const insT = await client.query(
          `INSERT INTO excel_templates (department_id, filename, file_path, file_hash_sha256, file_extension, mapping_confidence, is_departmental_template, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE) RETURNING id`,
          [
            deptId,
            fn,
            fpath,
            fhash,
            path.extname(fn).toLowerCase(),
            mapping.mapping_confidence,
            mapping.is_departmental_template,
          ]
        );
        tmplId = insT.rows[0].id;
        stats.templates_created += 1;
      } else {
        tmplId = existingTmpl.id;
        await client.query(`UPDATE excel_templates SET file_hash_sha256 = $1 WHERE id = $2`, [
          fhash,
          tmplId,
        ]);
        const maxV = await client.query(
          `SELECT COALESCE(MAX(version_number), 0)::int AS mv FROM template_versions WHERE template_id = $1`,
          [tmplId]
        );
        nextVersion = maxV.rows[0].mv + 1;
        await client.query(
          `UPDATE template_versions SET status = 'ARCHIVED' WHERE template_id = $1 AND status = 'PUBLISHED'`,
          [tmplId]
        );
      }

      const insTv = await client.query(
        `INSERT INTO template_versions (template_id, version_number, status, config_notes, published_at)
         VALUES ($1, $2, 'PUBLISHED', $3, NOW()) RETURNING id`,
        [tmplId, nextVersion, `Auto-ingested from '${fn}' (SHA256: ${fhash.slice(0, 12)})`]
      );
      const tverId = insTv.rows[0].id as number;

      const wb = XLSX.read(buf, { type: "buffer", cellFormula: true, cellDates: true });
      let wsOrder = 0;

      for (const sname of wb.SheetNames) {
        const sheet = wb.Sheets[sname];
        if (!sheet || !sheet["!ref"]) continue;
        const range = XLSX.utils.decode_range(sheet["!ref"]);
        const maxR = Math.min(range.e.r + 1, 500);
        const maxC = Math.min(range.e.c + 1, 80);

        const rowCells = new Map<number, Map<number, { v: unknown; f?: string }>>();
        for (let r = 1; r <= maxR; r++) {
          const cols = new Map<number, { v: unknown; f?: string }>();
          for (let c = 1; c <= maxC; c++) {
            const addr = XLSX.utils.encode_cell({ r: r - 1, c: c - 1 });
            const cell = sheet[addr];
            if (cell && cleanText(cell.v ?? cell.w ?? "") !== "") {
              cols.set(c, { v: cell.v ?? cell.w, f: cell.f });
            }
          }
          if (cols.size > 0) rowCells.set(r, cols);
        }
        if (rowCells.size === 0) continue;

        const nonEmptyRows = Array.from(rowCells.keys()).sort((a, b) => a - b);
        let headerRow = nonEmptyRows[0];
        let title = sname;
        for (const r of nonEmptyRows.slice(0, 8)) {
          const cols = rowCells.get(r)!;
          if (cols.size <= 2 && maxC >= 3) {
            const txt = Array.from(cols.values()).map((x) => cleanText(x.v)).join(" | ");
            if (r === nonEmptyRows[0]) title = txt;
            continue;
          }
          headerRow = r;
          break;
        }

        const headerCols = rowCells.get(headerRow) || new Map();
        const activeCols = Array.from(headerCols.keys()).sort((a, b) => a - b);
        if (activeCols.length === 0) continue;

        wsOrder += 1;
        const wsRole = wb.SheetNames.length === 1 ? "PRIMARY_FORM" : "SUBFORM_TAB";
        const insWs = await client.query(
          `INSERT INTO worksheets (template_version_id, worksheet_name, source_sheet_name, worksheet_order, title, header_start_row, header_end_row, data_start_row, worksheet_role, is_enabled)
           VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $8, TRUE) RETURNING id`,
          [tverId, sname, sname, wsOrder, title, headerRow, headerRow + 1, mapping.is_departmental_template ? wsRole : "LOOKUP_TABLE"]
        );
        const wsId = insWs.rows[0].id as number;
        stats.worksheets_created += 1;

        const insSec = await client.query(
          `INSERT INTO form_sections (worksheet_id, section_name, section_order, description)
           VALUES ($1, $2, 1, 'Primary tabular fields derived from Excel template') RETURNING id`,
          [wsId, title.slice(0, 200)]
        );
        const secId = insSec.rows[0].id as number;

        const usedKeys = new Set<string>();
        let fOrder = 0;
        for (const c of activeCols) {
          fOrder += 1;
          const hCell = headerCols.get(c);
          const hText = cleanText(hCell?.v) || `Column ${colIndexToLetter(c)}`;
          const colLetter = colIndexToLetter(c);
          const fkey = makeFieldKey(colLetter, hText, usedKeys);
          const dataVals: unknown[] = [];
          let formulaCount = 0;
          let sampleFormula: string | null = null;
          for (const r of nonEmptyRows) {
            if (r <= headerRow) continue;
            const cell = rowCells.get(r)?.get(c);
            if (cell) {
              dataVals.push(cell.v);
              if (cell.f) {
                formulaCount += 1;
                if (!sampleFormula) sampleFormula = `=${cell.f}`;
              }
            }
          }
          const isFormula = formulaCount > 0 && formulaCount >= Math.max(1, Math.floor(dataVals.length * 0.5));
          const [dtype, ctrl] = inferType(dataVals, isFormula, hText);

          const insF = await client.query(
            `INSERT INTO form_fields (worksheet_id, section_id, field_key, source_column_letter, source_column_index, source_column_name, display_label, header_hierarchy_json, field_order, data_type, control_type, is_required, is_readonly, is_enabled, is_formula, formula_expression, dropdown_options_json)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, FALSE, $12, TRUE, $13, $14, '[]'::jsonb) RETURNING id`,
            [wsId, secId, fkey, colLetter, c, hText.slice(0, 500), hText.slice(0, 500), JSON.stringify([hText]), fOrder, dtype, ctrl, isFormula, isFormula, sampleFormula]
          );
          stats.fields_created += 1;

          if (isFormula) {
            await client.query(
              `INSERT INTO validation_rules (form_field_id, worksheet_id, rule_type, rule_config_json, error_message, is_active, is_admin_approved)
               VALUES ($1, $2, 'formula_readonly', $3, $4, TRUE, TRUE)`,
              [insF.rows[0].id, wsId, JSON.stringify({ formula: sampleFormula }), `${hText} is a calculated formula column and cannot be overwritten.`]
            );
          }
        }
      }
    }
  });

  return stats;
}
