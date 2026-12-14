import type { FormFieldDef } from "./types";

export interface ClientFieldError {
  field_key: string;
  message: string;
}

function isBlank(v: unknown): boolean {
  return v === null || v === undefined || (typeof v === "string" && v.trim() === "");
}

function toNum(v: unknown): number | null {
  if (typeof v === "boolean") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") {
    const cleaned = v.trim().replace(/,/g, "").replace(/%$/, "");
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function validateRecordClient(
  fields: FormFieldDef[],
  rowData: Record<string, unknown>
): ClientFieldError[] {
  const errors: ClientFieldError[] = [];
  const enabledFields = fields.filter((f) => f.is_enabled);
  const fieldsByKey = new Map(enabledFields.map((f) => [f.field_key, f]));

  for (const field of enabledFields) {
    const val = rowData[field.field_key];
    const activeRules = (field.validation_rules || []).filter(
      (r) => r.is_active && r.is_admin_approved
    );
    const hasRequiredRule = activeRules.some((r) => r.rule_type === "required");

    if ((field.is_required || hasRequiredRule) && !field.is_readonly && isBlank(val)) {
      errors.push({
        field_key: field.field_key,
        message: `'${field.display_label}' is required.`,
      });
      continue;
    }

    if (isBlank(val)) continue;

    if (field.data_type === "integer") {
      const n = toNum(val);
      if (n === null || !Number.isInteger(n)) {
        errors.push({
          field_key: field.field_key,
          message: `'${field.display_label}' must be a whole number.`,
        });
        continue;
      }
    } else if (field.data_type === "decimal" || field.data_type === "percentage") {
      const n = toNum(val);
      if (n === null) {
        errors.push({
          field_key: field.field_key,
          message: `'${field.display_label}' must be a valid number.`,
        });
        continue;
      }
    } else if (field.data_type === "date") {
      const s = String(val).trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) && !/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(s)) {
        errors.push({
          field_key: field.field_key,
          message: `'${field.display_label}' must be a valid date (YYYY-MM-DD).`,
        });
        continue;
      }
    }

    if (field.control_type === "select" && field.dropdown_options?.length) {
      if (!field.dropdown_options.includes(String(val).trim())) {
        errors.push({
          field_key: field.field_key,
          message: `'${field.display_label}' must match an allowed option.`,
        });
      }
    }

    for (const rule of activeRules) {
      const cfg = rule.rule_config_json || {};
      if (rule.rule_type === "min_value") {
        const n = toNum(val);
        const minV = Number(cfg.value);
        if (n !== null && Number.isFinite(minV) && n < minV) {
          errors.push({
            field_key: field.field_key,
            message: rule.error_message || `Must be >= ${minV}.`,
          });
        }
      } else if (rule.rule_type === "max_value") {
        const n = toNum(val);
        const maxV = Number(cfg.value);
        if (n !== null && Number.isFinite(maxV) && n > maxV) {
          errors.push({
            field_key: field.field_key,
            message: rule.error_message || `Must be <= ${maxV}.`,
          });
        }
      } else if (rule.rule_type === "range") {
        const n = toNum(val);
        if (n !== null) {
          if (cfg.min !== undefined && n < Number(cfg.min)) {
            errors.push({
              field_key: field.field_key,
              message: rule.error_message || `Must be >= ${cfg.min}.`,
            });
          }
          if (cfg.max !== undefined && n > Number(cfg.max)) {
            errors.push({
              field_key: field.field_key,
              message: rule.error_message || `Must be <= ${cfg.max}.`,
            });
          }
        }
      } else if (rule.rule_type === "cross_field_lte") {
        const otherKey = String(cfg.other_field_key || "");
        const n1 = toNum(val);
        const n2 = toNum(rowData[otherKey]);
        if (n1 !== null && n2 !== null && n1 > n2) {
          const otherLbl = fieldsByKey.get(otherKey)?.display_label || otherKey;
          errors.push({
            field_key: field.field_key,
            message: rule.error_message || `Cannot exceed '${otherLbl}'.`,
          });
        }
      }
    }
  }

  return errors;
}
