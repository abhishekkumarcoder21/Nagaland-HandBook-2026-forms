import { pool, type Queryable } from "../db/pool.js";

export interface ValidationRuleRow {
  id: number;
  form_field_id: number | null;
  worksheet_id: number;
  rule_type: string;
  rule_config_json: Record<string, unknown>;
  error_message: string | null;
  is_active: boolean;
  is_admin_approved: boolean;
}

export interface FormFieldRow {
  id: number;
  worksheet_id: number;
  section_id: number | null;
  section_name?: string | null;
  field_key: string;
  source_column_letter: string;
  source_column_index: number;
  source_column_name: string;
  display_label: string;
  header_hierarchy_json: string[] | null;
  field_order: number;
  data_type: string;
  control_type: string;
  unit: string | null;
  instructions: string | null;
  is_required: boolean;
  is_readonly: boolean;
  is_enabled: boolean;
  is_formula: boolean;
  formula_expression: string | null;
  dropdown_options_json: string[] | null;
  validation_rules: ValidationRuleRow[];
}

export interface WorksheetRow {
  id: number;
  template_version_id: number;
  worksheet_name: string;
  source_sheet_name: string;
  worksheet_order: number;
  title: string | null;
  subtitle_notes: string | null;
  header_start_row: number;
  header_end_row: number;
  column_index_row: number | null;
  data_start_row: number;
  worksheet_role: string;
  is_enabled: boolean;
  metadata_json: Record<string, unknown> | null;
  fields: FormFieldRow[];
}

export async function loadTemplateDetail(
  templateId: number,
  requestedVersionId?: number,
  db: Queryable = pool
) {
  const tmplRes = await db.query(
    `SELECT t.*, d.name AS department_name, d.code AS department_code
     FROM excel_templates t
     LEFT JOIN departments d ON d.id = t.department_id
     WHERE t.id = $1`,
    [templateId]
  );
  const tmpl = tmplRes.rows[0];
  if (!tmpl) return null;

  const versRes = await db.query(
    `SELECT id, version_number, status, config_notes, published_at, created_at
     FROM template_versions
     WHERE template_id = $1
     ORDER BY version_number DESC`,
    [templateId]
  );
  const versions = versRes.rows;

  let activeVer = requestedVersionId
    ? versions.find((v) => v.id === requestedVersionId)
    : undefined;
  if (!activeVer) {
    activeVer = versions.find((v) => v.status === "PUBLISHED") || versions[0];
  }

  let worksheetsOut: unknown[] = [];
  if (activeVer) {
    const wsRes = await db.query(
      `SELECT * FROM worksheets WHERE template_version_id = $1 ORDER BY worksheet_order ASC`,
      [activeVer.id]
    );
    const wsIds = wsRes.rows.map((w) => w.id);

    const secMap = new Map<number, string>();
    const fieldsByWs = new Map<number, FormFieldRow[]>();

    if (wsIds.length > 0) {
      const secRes = await db.query(
        `SELECT id, section_name FROM form_sections WHERE worksheet_id = ANY($1::int[])`,
        [wsIds]
      );
      for (const s of secRes.rows) secMap.set(s.id, s.section_name);

      const fRes = await db.query(
        `SELECT * FROM form_fields WHERE worksheet_id = ANY($1::int[]) ORDER BY field_order ASC`,
        [wsIds]
      );
      const fieldIds = fRes.rows.map((f) => f.id);
      const rulesByField = new Map<number, ValidationRuleRow[]>();

      if (fieldIds.length > 0) {
        const rRes = await db.query(
          `SELECT * FROM validation_rules WHERE form_field_id = ANY($1::int[]) ORDER BY id ASC`,
          [fieldIds]
        );
        for (const r of rRes.rows) {
          const list = rulesByField.get(r.form_field_id) || [];
          list.push(r);
          rulesByField.set(r.form_field_id, list);
        }
      }

      for (const f of fRes.rows) {
        const list = fieldsByWs.get(f.worksheet_id) || [];
        list.push({
          ...f,
          section_name: f.section_id ? secMap.get(f.section_id) || null : null,
          validation_rules: rulesByField.get(f.id) || [],
        });
        fieldsByWs.set(f.worksheet_id, list);
      }
    }

    worksheetsOut = wsRes.rows.map((ws) => ({
      id: ws.id,
      worksheet_name: ws.worksheet_name,
      source_sheet_name: ws.source_sheet_name,
      worksheet_order: ws.worksheet_order,
      title: ws.title,
      subtitle_notes: ws.subtitle_notes,
      header_start_row: ws.header_start_row,
      header_end_row: ws.header_end_row,
      column_index_row: ws.column_index_row,
      data_start_row: ws.data_start_row,
      worksheet_role: ws.worksheet_role,
      is_enabled: ws.is_enabled,
      metadata: ws.metadata_json || {},
      fields: (fieldsByWs.get(ws.id) || []).map((f) => ({
        id: f.id,
        field_key: f.field_key,
        source_column_letter: f.source_column_letter,
        source_column_index: f.source_column_index,
        source_column_name: f.source_column_name,
        display_label: f.display_label,
        header_hierarchy: f.header_hierarchy_json || [],
        field_order: f.field_order,
        data_type: f.data_type,
        control_type: f.control_type,
        unit: f.unit,
        instructions: f.instructions,
        section_name: f.section_name || null,
        is_required: f.is_required,
        is_readonly: f.is_readonly,
        is_enabled: f.is_enabled,
        is_formula: f.is_formula,
        formula_expression: f.formula_expression,
        dropdown_options: f.dropdown_options_json || [],
        validation_rules: f.validation_rules.map((r) => ({
          id: r.id,
          rule_type: r.rule_type,
          rule_config_json: r.rule_config_json || {},
          error_message: r.error_message,
          is_active: r.is_active,
          is_admin_approved: r.is_admin_approved,
        })),
      })),
    }));
  }

  return {
    id: tmpl.id,
    department_id: tmpl.department_id,
    department_name: tmpl.department_name || null,
    department_code: tmpl.department_code || null,
    filename: tmpl.filename,
    file_extension: tmpl.file_extension,
    mapping_confidence: tmpl.mapping_confidence,
    is_departmental_template: tmpl.is_departmental_template,
    is_active: tmpl.is_active,
    versions: versions.map((v) => ({
      id: v.id,
      version_number: v.version_number,
      status: v.status,
      config_notes: v.config_notes,
      published_at: v.published_at ? new Date(v.published_at).toISOString() : null,
    })),
    active_version: activeVer
      ? {
          id: activeVer.id,
          version_number: activeVer.version_number,
          status: activeVer.status,
          config_notes: activeVer.config_notes,
          worksheets: worksheetsOut,
        }
      : null,
  };
}

export async function loadWorksheetsForVersion(
  templateVersionId: number,
  db: Queryable = pool
): Promise<WorksheetRow[]> {
  const wsRes = await db.query(
    `SELECT * FROM worksheets WHERE template_version_id = $1 ORDER BY worksheet_order ASC`,
    [templateVersionId]
  );
  const wsIds = wsRes.rows.map((w) => w.id);
  if (wsIds.length === 0) return [];

  const fRes = await db.query(
    `SELECT * FROM form_fields WHERE worksheet_id = ANY($1::int[]) ORDER BY field_order ASC`,
    [wsIds]
  );
  const fieldIds = fRes.rows.map((f) => f.id);
  const rulesByField = new Map<number, ValidationRuleRow[]>();

  if (fieldIds.length > 0) {
    const rRes = await db.query(
      `SELECT * FROM validation_rules WHERE form_field_id = ANY($1::int[]) ORDER BY id ASC`,
      [fieldIds]
    );
    for (const r of rRes.rows) {
      const list = rulesByField.get(r.form_field_id) || [];
      list.push(r);
      rulesByField.set(r.form_field_id, list);
    }
  }

  const fieldsByWs = new Map<number, FormFieldRow[]>();
  for (const f of fRes.rows) {
    const list = fieldsByWs.get(f.worksheet_id) || [];
    list.push({ ...f, validation_rules: rulesByField.get(f.id) || [] });
    fieldsByWs.set(f.worksheet_id, list);
  }

  return wsRes.rows.map((ws) => ({
    ...ws,
    fields: fieldsByWs.get(ws.id) || [],
  }));
}
