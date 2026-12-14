import { pool } from "./pool.js";

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS roles (
  id SERIAL PRIMARY KEY,
  name VARCHAR(50) NOT NULL UNIQUE,
  description VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(100) NOT NULL UNIQUE,
  email VARCHAR(255) UNIQUE,
  full_name VARCHAR(200) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  must_reset_password BOOLEAN NOT NULL DEFAULT FALSE,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS departments (
  id SERIAL PRIMARY KEY,
  code VARCHAR(80) NOT NULL UNIQUE,
  name VARCHAR(255) NOT NULL,
  chapter_ref VARCHAR(40) NOT NULL,
  description TEXT,
  nodal_officer_name VARCHAR(200),
  nodal_officer_email VARCHAR(255),
  nodal_officer_phone VARCHAR(50),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS department_accounts (
  id SERIAL PRIMARY KEY,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  is_primary BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_department_accounts_dept_active ON department_accounts(department_id, is_active);

CREATE TABLE IF NOT EXISTS excel_templates (
  id SERIAL PRIMARY KEY,
  department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
  filename VARCHAR(255) NOT NULL UNIQUE,
  file_path VARCHAR(500) NOT NULL,
  file_hash_sha256 VARCHAR(64) NOT NULL,
  file_extension VARCHAR(16) NOT NULL,
  mapping_confidence VARCHAR(40) NOT NULL DEFAULT 'HIGH',
  is_departmental_template BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS template_versions (
  id SERIAL PRIMARY KEY,
  template_id INTEGER NOT NULL REFERENCES excel_templates(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL DEFAULT 1,
  status VARCHAR(30) NOT NULL DEFAULT 'PUBLISHED',
  config_notes TEXT,
  configured_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_template_version_num UNIQUE (template_id, version_number)
);

CREATE TABLE IF NOT EXISTS worksheets (
  id SERIAL PRIMARY KEY,
  template_version_id INTEGER NOT NULL REFERENCES template_versions(id) ON DELETE CASCADE,
  worksheet_name VARCHAR(255) NOT NULL,
  source_sheet_name VARCHAR(255) NOT NULL,
  worksheet_order INTEGER NOT NULL DEFAULT 1,
  title TEXT,
  subtitle_notes TEXT,
  header_start_row INTEGER NOT NULL DEFAULT 1,
  header_end_row INTEGER NOT NULL DEFAULT 1,
  column_index_row INTEGER,
  data_start_row INTEGER NOT NULL DEFAULT 2,
  worksheet_role VARCHAR(40) NOT NULL DEFAULT 'PRIMARY_FORM',
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  metadata_json JSONB
);
CREATE INDEX IF NOT EXISTS ix_worksheets_version_order ON worksheets(template_version_id, worksheet_order);

CREATE TABLE IF NOT EXISTS form_sections (
  id SERIAL PRIMARY KEY,
  worksheet_id INTEGER NOT NULL REFERENCES worksheets(id) ON DELETE CASCADE,
  section_name VARCHAR(255) NOT NULL,
  section_order INTEGER NOT NULL DEFAULT 1,
  description TEXT
);

CREATE TABLE IF NOT EXISTS form_fields (
  id SERIAL PRIMARY KEY,
  worksheet_id INTEGER NOT NULL REFERENCES worksheets(id) ON DELETE CASCADE,
  section_id INTEGER REFERENCES form_sections(id) ON DELETE SET NULL,
  field_key VARCHAR(120) NOT NULL,
  source_column_letter VARCHAR(10) NOT NULL,
  source_column_index INTEGER NOT NULL,
  source_column_name VARCHAR(500) NOT NULL,
  display_label VARCHAR(500) NOT NULL,
  header_hierarchy_json JSONB,
  field_order INTEGER NOT NULL,
  data_type VARCHAR(40) NOT NULL DEFAULT 'text',
  control_type VARCHAR(40) NOT NULL DEFAULT 'text',
  unit VARCHAR(120),
  instructions TEXT,
  is_required BOOLEAN NOT NULL DEFAULT FALSE,
  is_readonly BOOLEAN NOT NULL DEFAULT FALSE,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  is_formula BOOLEAN NOT NULL DEFAULT FALSE,
  formula_expression VARCHAR(255),
  dropdown_options_json JSONB,
  CONSTRAINT uq_worksheet_field_key UNIQUE (worksheet_id, field_key)
);
CREATE INDEX IF NOT EXISTS ix_form_fields_worksheet_order ON form_fields(worksheet_id, field_order);

CREATE TABLE IF NOT EXISTS validation_rules (
  id SERIAL PRIMARY KEY,
  form_field_id INTEGER REFERENCES form_fields(id) ON DELETE CASCADE,
  worksheet_id INTEGER NOT NULL REFERENCES worksheets(id) ON DELETE CASCADE,
  rule_type VARCHAR(60) NOT NULL,
  rule_config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message VARCHAR(500),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_admin_approved BOOLEAN NOT NULL DEFAULT TRUE,
  created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reporting_periods (
  id SERIAL PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  fiscal_year VARCHAR(40) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  submission_deadline TIMESTAMPTZ NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS submission_batches (
  id SERIAL PRIMARY KEY,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  template_id INTEGER NOT NULL REFERENCES excel_templates(id) ON DELETE RESTRICT,
  template_version_id INTEGER NOT NULL REFERENCES template_versions(id) ON DELETE RESTRICT,
  reporting_period_id INTEGER NOT NULL REFERENCES reporting_periods(id) ON DELETE RESTRICT,
  batch_code VARCHAR(80) NOT NULL UNIQUE,
  title VARCHAR(255) NOT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'DRAFT',
  version_number INTEGER NOT NULL DEFAULT 1,
  parent_batch_id INTEGER REFERENCES submission_batches(id) ON DELETE SET NULL,
  submitted_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  submitted_at TIMESTAMPTZ,
  reviewed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  approved_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_submission_batches_dept_status ON submission_batches(department_id, status);

CREATE TABLE IF NOT EXISTS submission_records (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES submission_batches(id) ON DELETE CASCADE,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  template_id INTEGER NOT NULL REFERENCES excel_templates(id) ON DELETE RESTRICT,
  template_version_id INTEGER NOT NULL REFERENCES template_versions(id) ON DELETE RESTRICT,
  reporting_period_id INTEGER NOT NULL REFERENCES reporting_periods(id) ON DELETE RESTRICT,
  worksheet_id INTEGER NOT NULL REFERENCES worksheets(id) ON DELETE RESTRICT,
  worksheet_name VARCHAR(255) NOT NULL,
  row_order INTEGER NOT NULL DEFAULT 1,
  source_row_number INTEGER,
  data_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  original_values_json JSONB,
  calculated_values_json JSONB,
  validation_errors_json JSONB,
  record_status VARCHAR(40) NOT NULL DEFAULT 'DRAFT',
  submitted_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_submission_records_batch_ws ON submission_records(batch_id, worksheet_id);

CREATE TABLE IF NOT EXISTS submission_history (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES submission_batches(id) ON DELETE CASCADE,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  from_status VARCHAR(40),
  to_status VARCHAR(40) NOT NULL,
  action VARCHAR(80) NOT NULL,
  comment TEXT,
  snapshot_summary_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_submission_history_batch_created ON submission_history(batch_id, created_at);

CREATE TABLE IF NOT EXISTS approval_actions (
  id SERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES submission_batches(id) ON DELETE CASCADE,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  admin_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action_type VARCHAR(50) NOT NULL,
  reason TEXT,
  field_feedback_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username VARCHAR(100),
  role_name VARCHAR(50),
  department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
  action VARCHAR(100) NOT NULL,
  resource_type VARCHAR(100) NOT NULL,
  resource_id VARCHAR(100),
  ip_address VARCHAR(64),
  user_agent VARCHAR(500),
  details_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_audit_logs_dept_created ON audit_logs(department_id, created_at);
CREATE INDEX IF NOT EXISTS ix_audit_logs_action_created ON audit_logs(action, created_at);
`;

export async function ensureSchema(): Promise<void> {
  await pool.query(SCHEMA_SQL);
  // Ensure PostgreSQL column defaults exist even if tables were originally created by Alembic without SQL defaults
  await pool.query(`
    ALTER TABLE users ALTER COLUMN is_active SET DEFAULT TRUE;
    ALTER TABLE users ALTER COLUMN must_reset_password SET DEFAULT FALSE;
    ALTER TABLE users ALTER COLUMN failed_login_attempts SET DEFAULT 0;
    ALTER TABLE departments ALTER COLUMN is_active SET DEFAULT TRUE;
    ALTER TABLE department_accounts ALTER COLUMN is_primary SET DEFAULT TRUE;
    ALTER TABLE department_accounts ALTER COLUMN is_active SET DEFAULT TRUE;
    ALTER TABLE excel_templates ALTER COLUMN mapping_confidence SET DEFAULT 'HIGH';
    ALTER TABLE excel_templates ALTER COLUMN is_departmental_template SET DEFAULT TRUE;
    ALTER TABLE excel_templates ALTER COLUMN is_active SET DEFAULT TRUE;
    ALTER TABLE template_versions ALTER COLUMN version_number SET DEFAULT 1;
    ALTER TABLE template_versions ALTER COLUMN status SET DEFAULT 'PUBLISHED';
    ALTER TABLE worksheets ALTER COLUMN worksheet_order SET DEFAULT 1;
    ALTER TABLE worksheets ALTER COLUMN header_start_row SET DEFAULT 1;
    ALTER TABLE worksheets ALTER COLUMN header_end_row SET DEFAULT 1;
    ALTER TABLE worksheets ALTER COLUMN data_start_row SET DEFAULT 2;
    ALTER TABLE worksheets ALTER COLUMN worksheet_role SET DEFAULT 'PRIMARY_FORM';
    ALTER TABLE worksheets ALTER COLUMN is_enabled SET DEFAULT TRUE;
    ALTER TABLE form_sections ALTER COLUMN section_order SET DEFAULT 1;
    ALTER TABLE form_fields ALTER COLUMN data_type SET DEFAULT 'text';
    ALTER TABLE form_fields ALTER COLUMN control_type SET DEFAULT 'text';
    ALTER TABLE form_fields ALTER COLUMN is_required SET DEFAULT FALSE;
    ALTER TABLE form_fields ALTER COLUMN is_readonly SET DEFAULT FALSE;
    ALTER TABLE form_fields ALTER COLUMN is_enabled SET DEFAULT TRUE;
    ALTER TABLE form_fields ALTER COLUMN is_formula SET DEFAULT FALSE;
    ALTER TABLE validation_rules ALTER COLUMN rule_config_json SET DEFAULT '{}'::jsonb;
    ALTER TABLE validation_rules ALTER COLUMN is_active SET DEFAULT TRUE;
    ALTER TABLE validation_rules ALTER COLUMN is_admin_approved SET DEFAULT TRUE;
    ALTER TABLE reporting_periods ALTER COLUMN is_active SET DEFAULT TRUE;
    ALTER TABLE reporting_periods ALTER COLUMN is_locked SET DEFAULT FALSE;
    ALTER TABLE submission_batches ALTER COLUMN status SET DEFAULT 'DRAFT';
    ALTER TABLE submission_batches ALTER COLUMN version_number SET DEFAULT 1;
    ALTER TABLE submission_records ALTER COLUMN row_order SET DEFAULT 1;
    ALTER TABLE submission_records ALTER COLUMN data_json SET DEFAULT '{}'::jsonb;
    ALTER TABLE submission_records ALTER COLUMN record_status SET DEFAULT 'DRAFT';
  `);
}

if (process.argv[1] && process.argv[1].endsWith("migrate.ts")) {
  ensureSchema()
    .then(() => {
      console.log("PostgreSQL schema verified/migrated successfully.");
      return pool.end();
    })
    .catch((err) => {
      console.error("Migration error:", err);
      process.exit(1);
    });
}
