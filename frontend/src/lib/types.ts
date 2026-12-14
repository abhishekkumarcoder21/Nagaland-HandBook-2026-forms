export type UserRole = "SUPER_ADMIN" | "DEPARTMENT_USER";

export interface UserProfile {
  id: number;
  username: string;
  email?: string | null;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  must_reset_password: boolean;
  department_id?: number | null;
  department_code?: string | null;
  department_name?: string | null;
  csrf_token?: string | null;
}

export interface ValidationRuleDef {
  id?: number;
  rule_type: string;
  rule_config_json: Record<string, unknown>;
  error_message?: string | null;
  is_active: boolean;
  is_admin_approved: boolean;
}

export interface FormFieldDef {
  id: number;
  field_key: string;
  source_column_letter: string;
  source_column_index: number;
  source_column_name: string;
  display_label: string;
  header_hierarchy: string[];
  field_order: number;
  data_type: string;
  control_type: string;
  unit?: string | null;
  instructions?: string | null;
  section_name?: string | null;
  is_required: boolean;
  is_readonly: boolean;
  is_enabled: boolean;
  is_formula: boolean;
  formula_expression?: string | null;
  dropdown_options: string[];
  validation_rules: ValidationRuleDef[];
}

export interface WorksheetDef {
  id: number;
  worksheet_name: string;
  source_sheet_name: string;
  worksheet_order: number;
  title?: string | null;
  subtitle_notes?: string | null;
  header_start_row: number;
  header_end_row: number;
  column_index_row?: number | null;
  data_start_row: number;
  worksheet_role: string;
  is_enabled: boolean;
  metadata?: Record<string, unknown>;
  fields: FormFieldDef[];
}

export interface TemplateDetail {
  id: number;
  department_id?: number | null;
  department_name?: string | null;
  department_code?: string | null;
  filename: string;
  file_extension: string;
  mapping_confidence: string;
  is_departmental_template: boolean;
  is_active: boolean;
  versions: Array<{
    id: number;
    version_number: number;
    status: string;
    config_notes?: string | null;
    published_at?: string | null;
  }>;
  active_version: {
    id: number;
    version_number: number;
    status: string;
    config_notes?: string | null;
    worksheets: WorksheetDef[];
  } | null;
}

export interface SubmissionRecordItem {
  id?: number;
  worksheet_id: number;
  worksheet_name?: string;
  row_order: number;
  data_json: Record<string, unknown>;
  calculated_values_json?: Record<string, unknown> | null;
  validation_errors_json?: Array<{ field_key: string; field_label: string; message: string }>;
  record_status?: string;
}

export interface SubmissionBatchDetail {
  id: number;
  batch_code: string;
  title: string;
  status: string;
  version_number: number;
  parent_batch_id?: number | null;
  department_id: number;
  department_name?: string | null;
  template_id: number;
  template_version_id: number;
  reporting_period_id: number;
  reporting_period_name?: string | null;
  submitted_at?: string | null;
  reviewed_at?: string | null;
  approved_at?: string | null;
  locked_at?: string | null;
  remarks?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  record_count: number;
  records: SubmissionRecordItem[];
  history: Array<{
    id: number;
    from_status?: string | null;
    to_status: string;
    action: string;
    comment?: string | null;
    created_at?: string | null;
  }>;
  approval_actions: Array<{
    id: number;
    action_type: string;
    reason?: string | null;
    field_feedback_json?: Record<string, unknown> | null;
    created_at?: string | null;
  }>;
  template?: TemplateDetail | null;
}
