import type { FormFieldRow, WorksheetRow } from "./templateQueries.js";

export interface ReportingPeriodRow {
  id: number;
  code: string;
  name: string;
  fiscal_year: string;
  submission_deadline: Date | string;
  is_active: boolean;
  is_locked: boolean;
}

export interface RecordFieldError {
  field_key: string;
  field_label: string;
  message: string;
}

function columnLettersToIndex(letters: string): number {
  let res = 0;
  for (const ch of letters.toUpperCase()) {
    res = res * 26 + (ch.charCodeAt(0) - 64);
  }
  return res;
}

function isBlank(val: unknown): boolean {
  if (val === null || val === undefined) return true;
  if (typeof val === "string" && val.trim() === "") return true;
  return false;
}

function parseNumber(val: unknown): number | null {
  if (typeof val === "boolean") return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val === "string") {
    const s = val.trim().replace(/,/g, "").replace(/%$/, "");
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function isValidDateVal(val: unknown): boolean {
  if (val instanceof Date && !Number.isNaN(val.getTime())) return true;
  if (typeof val !== "string") return false;
  const s = val.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
  }
  const m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (!m) return false;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3].length === 2 ? `20${m[3]}` : m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

export function evaluateRowFormula(
  formulaExpr: string | null | undefined,
  rowData: Record<string, unknown>,
  fieldsByColLetter: Map<string, FormFieldRow>
): number | null {
  if (!formulaExpr || typeof formulaExpr !== "string") return null;
  const expr = formulaExpr.trim();
  if (!expr.startsWith("=")) return null;
  const body = expr.slice(1).trim().toUpperCase();

  // Pattern 1: SUM(C4:S4)
  const mSum = body.match(/^SUM\(\s*([A-Z]+)\d+\s*:\s*([A-Z]+)\d+\s*\)$/);
  if (mSum) {
    const c1 = columnLettersToIndex(mSum[1]);
    const c2 = columnLettersToIndex(mSum[2]);
    let total = 0;
    let hasAny = false;
    for (const fld of fieldsByColLetter.values()) {
      if (fld.source_column_index >= c1 && fld.source_column_index <= c2) {
        const num = parseNumber(rowData[fld.field_key]);
        if (num !== null) {
          total += num;
          hasAny = true;
        }
      }
    }
    return hasAny ? Number(total.toFixed(6)) : 0;
  }

  // Pattern 2: =(F6+L6) or =F6+L6+M6
  const cleaned = body.replace(/^\(+/, "").replace(/\)+$/, "");
  if (/^[A-Z]+\d+(?:\+[A-Z]+\d+)+$/.test(cleaned)) {
    const parts = cleaned.split("+");
    let total = 0;
    let hasAny = false;
    for (const part of parts) {
      const colMatch = part.match(/^([A-Z]+)\d+$/);
      if (!colMatch) return null;
      const fld = fieldsByColLetter.get(colMatch[1]);
      if (fld) {
        const num = parseNumber(rowData[fld.field_key]);
        if (num !== null) {
          total += num;
          hasAny = true;
        }
      }
    }
    return hasAny ? Number(total.toFixed(6)) : 0;
  }

  return null;
}

export function validateWorksheetRecords(
  worksheet: WorksheetRow,
  records: Array<{ data_json?: Record<string, unknown> } | Record<string, unknown>>,
  reportingPeriod: ReportingPeriodRow | null = null,
  enforceDeadline = true
): {
  is_valid: boolean;
  batch_errors: string[];
  record_errors: Record<number, RecordFieldError[]>;
  calculated_values: Record<number, Record<string, unknown>>;
} {
  const batchErrors: string[] = [];
  const recordErrors: Record<number, RecordFieldError[]> = {};
  const calculatedValues: Record<number, Record<string, unknown>> = {};

  if (reportingPeriod) {
    if (!reportingPeriod.is_active) {
      batchErrors.push(`Reporting period '${reportingPeriod.name}' is not active.`);
    }
    if (reportingPeriod.is_locked) {
      batchErrors.push(`Reporting period '${reportingPeriod.name}' is locked.`);
    }
    if (enforceDeadline && reportingPeriod.submission_deadline) {
      const dl = new Date(reportingPeriod.submission_deadline);
      if (!Number.isNaN(dl.getTime()) && Date.now() > dl.getTime()) {
        batchErrors.push(
          `Submission deadline (${dl.toISOString()}) for '${reportingPeriod.name}' has passed.`
        );
      }
    }
  }

  const enabledFields = worksheet.fields.filter((f) => f.is_enabled);
  const fieldsByKey = new Map(enabledFields.map((f) => [f.field_key, f]));
  const fieldsByCol = new Map(
    enabledFields.map((f) => [f.source_column_letter.toUpperCase(), f])
  );
  const uniqueTracker = new Map<string, Map<string, number>>();

  records.forEach((rec, idx) => {
    const rowErrs: RecordFieldError[] = [];
    const rowCalc: Record<string, unknown> = {};
    const data =
      rec && typeof rec === "object" && "data_json" in rec && rec.data_json
        ? (rec.data_json as Record<string, unknown>)
        : (rec as Record<string, unknown>);

    if (!data || typeof data !== "object" || Array.isArray(data)) {
      rowErrs.push({
        field_key: "_row",
        field_label: "Row",
        message: "Record payload must be an object of field values.",
      });
      recordErrors[idx] = rowErrs;
      return;
    }

    for (const field of enabledFields) {
      if (field.is_formula && field.formula_expression) {
        const calc = evaluateRowFormula(field.formula_expression, data, fieldsByCol);
        if (calc !== null) {
          rowCalc[field.field_key] = calc;
        }
      }
    }

    for (const field of enabledFields) {
      const val = data[field.field_key];
      const label = field.display_label;
      const activeRules = (field.validation_rules || []).filter(
        (r) => r.is_active && r.is_admin_approved
      );
      const hasRequiredRule = activeRules.some((r) => r.rule_type === "required");

      if ((field.is_required || hasRequiredRule) && !field.is_readonly && isBlank(val)) {
        const reqRule = activeRules.find((r) => r.rule_type === "required" && r.error_message);
        rowErrs.push({
          field_key: field.field_key,
          field_label: label,
          message: reqRule?.error_message || `'${label}' is required.`,
        });
        continue;
      }

      if (isBlank(val)) continue;

      if (field.data_type === "integer") {
        const n = parseNumber(val);
        if (n === null || !Number.isInteger(n)) {
          rowErrs.push({
            field_key: field.field_key,
            field_label: label,
            message: `'${label}' must be a whole number (integer).`,
          });
          continue;
        }
      } else if (field.data_type === "decimal" || field.data_type === "percentage") {
        const n = parseNumber(val);
        if (n === null) {
          rowErrs.push({
            field_key: field.field_key,
            field_label: label,
            message: `'${label}' must be a valid number.`,
          });
          continue;
        }
      } else if (field.data_type === "date") {
        if (!isValidDateVal(val)) {
          rowErrs.push({
            field_key: field.field_key,
            field_label: label,
            message: `'${label}' must be a valid date (e.g. YYYY-MM-DD).`,
          });
          continue;
        }
      } else if (field.data_type === "boolean") {
        if (
          typeof val !== "boolean" &&
          !["true", "false", "yes", "no", "0", "1"].includes(String(val).trim().toLowerCase())
        ) {
          rowErrs.push({
            field_key: field.field_key,
            field_label: label,
            message: `'${label}' must be Yes/No or True/False.`,
          });
          continue;
        }
      }

      if (
        field.control_type === "select" &&
        field.dropdown_options_json &&
        field.dropdown_options_json.length > 0
      ) {
        const allowed = field.dropdown_options_json.map(String);
        if (!allowed.includes(String(val).trim())) {
          rowErrs.push({
            field_key: field.field_key,
            field_label: label,
            message: `'${label}' must be one of: ${allowed.join(", ")}.`,
          });
        }
      }

      for (const rule of activeRules) {
        const cfg = rule.rule_config_json || {};
        const rtype = rule.rule_type;

        if (rtype === "min_value") {
          const n = parseNumber(val);
          if (n !== null && cfg.value !== undefined && n < Number(cfg.value)) {
            rowErrs.push({
              field_key: field.field_key,
              field_label: label,
              message: rule.error_message || `'${label}' must be >= ${cfg.value}.`,
            });
          }
        } else if (rtype === "max_value") {
          const n = parseNumber(val);
          if (n !== null && cfg.value !== undefined && n > Number(cfg.value)) {
            rowErrs.push({
              field_key: field.field_key,
              field_label: label,
              message: rule.error_message || `'${label}' must be <= ${cfg.value}.`,
            });
          }
        } else if (rtype === "range") {
          const n = parseNumber(val);
          if (n !== null) {
            if (cfg.min !== undefined && n < Number(cfg.min)) {
              rowErrs.push({
                field_key: field.field_key,
                field_label: label,
                message: rule.error_message || `'${label}' must be >= ${cfg.min}.`,
              });
            }
            if (cfg.max !== undefined && n > Number(cfg.max)) {
              rowErrs.push({
                field_key: field.field_key,
                field_label: label,
                message: rule.error_message || `'${label}' must be <= ${cfg.max}.`,
              });
            }
          }
        } else if (rtype === "allowed_values") {
          const opts = Array.isArray(cfg.options) ? cfg.options.map(String) : [];
          if (opts.length > 0 && !opts.includes(String(val).trim())) {
            rowErrs.push({
              field_key: field.field_key,
              field_label: label,
              message: rule.error_message || `'${label}' must be one of: ${opts.join(", ")}.`,
            });
          }
        } else if (rtype === "regex" && typeof cfg.pattern === "string") {
          const re = new RegExp(cfg.pattern);
          if (!re.test(String(val).trim())) {
            rowErrs.push({
              field_key: field.field_key,
              field_label: label,
              message: rule.error_message || `'${label}' does not match required format.`,
            });
          }
        } else if (rtype === "min_length") {
          const mlen = Number(cfg.value ?? 0);
          if (String(val).trim().length < mlen) {
            rowErrs.push({
              field_key: field.field_key,
              field_label: label,
              message: rule.error_message || `'${label}' must be at least ${mlen} characters.`,
            });
          }
        } else if (rtype === "max_length") {
          const xlen = Number(cfg.value ?? 999999);
          if (String(val).trim().length > xlen) {
            rowErrs.push({
              field_key: field.field_key,
              field_label: label,
              message: rule.error_message || `'${label}' must be at most ${xlen} characters.`,
            });
          }
        } else if (rtype === "unique_in_batch") {
          const norm = String(val).trim().toLowerCase();
          let tracker = uniqueTracker.get(field.field_key);
          if (!tracker) {
            tracker = new Map();
            uniqueTracker.set(field.field_key, tracker);
          }
          if (tracker.has(norm)) {
            rowErrs.push({
              field_key: field.field_key,
              field_label: label,
              message:
                rule.error_message ||
                `Duplicate value '${val}' in '${label}' (first seen in row ${(tracker.get(norm) ?? 0) + 1}).`,
            });
          } else {
            tracker.set(norm, idx);
          }
        } else if (rtype === "cross_field_lte" && typeof cfg.other_field_key === "string") {
          const otherField = fieldsByKey.get(cfg.other_field_key);
          if (otherField) {
            const n1 = parseNumber(val);
            const n2 = parseNumber(data[cfg.other_field_key]);
            if (n1 !== null && n2 !== null && n1 > n2) {
              rowErrs.push({
                field_key: field.field_key,
                field_label: label,
                message:
                  rule.error_message ||
                  `'${label}' (${n1}) cannot exceed '${otherField.display_label}' (${n2}).`,
              });
            }
          }
        } else if (rtype === "cross_field_sum" && Array.isArray(cfg.sum_field_keys)) {
          const tol = Number(cfg.tolerance ?? 0.01);
          const nTarget = parseNumber(val);
          if (nTarget !== null && cfg.sum_field_keys.length > 0) {
            const expected = cfg.sum_field_keys.reduce(
              (acc: number, k: unknown) => acc + (parseNumber(data[String(k)]) ?? 0),
              0
            );
            if (Math.abs(nTarget - expected) > tol) {
              rowErrs.push({
                field_key: field.field_key,
                field_label: label,
                message:
                  rule.error_message ||
                  `'${label}' (${nTarget}) must equal sum of component fields (${expected}).`,
              });
            }
          }
        }
      }
    }

    if (rowErrs.length > 0) {
      recordErrors[idx] = rowErrs;
    }
    if (Object.keys(rowCalc).length > 0) {
      calculatedValues[idx] = rowCalc;
    }
  });

  if (records.length === 0) {
    batchErrors.push(
      `Worksheet '${worksheet.worksheet_name}' must contain at least one record before submission.`
    );
  }

  return {
    is_valid: batchErrors.length === 0 && Object.keys(recordErrors).length === 0,
    batch_errors: batchErrors,
    record_errors: recordErrors,
    calculated_values: calculatedValues,
  };
}
