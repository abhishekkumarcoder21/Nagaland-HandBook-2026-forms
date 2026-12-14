import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Eye, Plus, Save } from "lucide-react";
import { DynamicDataEntry } from "@/components/DynamicDataEntry";
import { PortalShell } from "@/components/PortalShell";
import { ApiError, apiFetch } from "@/lib/api";
import type { FormFieldDef, SubmissionRecordItem, TemplateDetail, WorksheetDef } from "@/lib/types";

export default function AdminTemplateConfigurePage() {
  const { id } = useParams<{ id: string }>();
  const [template, setTemplate] = useState<TemplateDetail | null>(null);
  const [worksheets, setWorksheets] = useState<WorksheetDef[]>([]);
  const [activeWsIdx, setActiveWsIdx] = useState(0);
  const [createNewVersion, setCreateNewVersion] = useState(false);
  const [configNotes, setConfigNotes] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [previewRecords, setPreviewRecords] = useState<SubmissionRecordItem[]>([]);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  async function load(versionId?: number) {
    const qs = versionId ? `?version_id=${versionId}` : "";
    const t = await apiFetch<TemplateDetail>(`/templates/${id}${qs}`);
    setTemplate(t);
    setWorksheets(t.active_version?.worksheets || []);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  function updateField(wsIdx: number, fIdx: number, patch: Partial<FormFieldDef>) {
    setWorksheets((prev) =>
      prev.map((ws, wi) =>
        wi !== wsIdx
          ? ws
          : {
              ...ws,
              fields: ws.fields.map((f, fi) => (fi !== fIdx ? f : { ...f, ...patch })),
            }
      )
    );
  }

  function addValidationRule(wsIdx: number, fIdx: number, ruleType: string) {
    setWorksheets((prev) =>
      prev.map((ws, wi) => {
        if (wi !== wsIdx) return ws;
        return {
          ...ws,
          fields: ws.fields.map((f, fi) => {
            if (fi !== fIdx) return f;
            const cfg =
              ruleType === "min_value"
                ? { value: 0 }
                : ruleType === "max_value"
                ? { value: 100 }
                : ruleType === "range"
                ? { min: 0, max: 100 }
                : {};
            return {
              ...f,
              validation_rules: [
                ...f.validation_rules,
                {
                  rule_type: ruleType,
                  rule_config_json: cfg,
                  is_active: true,
                  is_admin_approved: true,
                },
              ],
            };
          }),
        };
      })
    );
  }

  async function handleSave() {
    if (!template) return;
    setSaving(true);
    setMsg(null);
    try {
      const updated = await apiFetch<TemplateDetail>(`/admin/templates/${template.id}/configure`, {
        method: "POST",
        body: JSON.stringify({
          create_new_version: createNewVersion,
          config_notes: configNotes || undefined,
          worksheets: worksheets.map((ws) => ({
            id: ws.id,
            worksheet_name: ws.worksheet_name,
            worksheet_role: ws.worksheet_role,
            title: ws.title,
            subtitle_notes: ws.subtitle_notes,
            is_enabled: ws.is_enabled,
            fields: ws.fields.map((f) => ({
              id: f.id,
              field_key: f.field_key,
              display_label: f.display_label,
              data_type: f.data_type,
              control_type: f.control_type,
              unit: f.unit,
              instructions: f.instructions,
              section_name: f.section_name,
              is_required: f.is_required,
              is_readonly: f.is_readonly,
              is_enabled: f.is_enabled,
              dropdown_options_json: f.dropdown_options || [],
              validation_rules: f.validation_rules || [],
            })),
          })),
        }),
      });
      setTemplate(updated);
      setWorksheets(updated.active_version?.worksheets || []);
      setCreateNewVersion(false);
      setMsg({
        type: "ok",
        text: `Saved template configuration (Version v${updated.active_version?.version_number}).`,
      });
    } catch (ex) {
      setMsg({ type: "err", text: ex instanceof ApiError ? ex.message : "Failed to save configuration." });
    } finally {
      setSaving(false);
    }
  }

  const activeWs = worksheets[activeWsIdx];

  return (
    <PortalShell requiredRole="SUPER_ADMIN">
      {() => (
        <div className="space-y-5">
          {template && (
            <>
              <div className="bg-white border border-gray-200 rounded-lg p-5 flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold text-green-800">
                    {template.department_name || "Unassigned Template"} • Active Version: v
                    {template.active_version?.version_number}
                  </div>
                  <h1 className="text-lg font-bold text-[#14532d] mt-0.5">{template.filename}</h1>
                  <p className="text-xs text-gray-600 mt-0.5">
                    Source column names are locked for audit traceability; display labels, controls, validation rules, and sections can be configured safely.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPreview(!showPreview)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-green-700 bg-green-50 text-[#14532d] text-xs font-medium"
                  >
                    <Eye className="w-4 h-4" />
                    {showPreview ? "Back to Editor" : "Preview Generated Form"}
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSave}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#14532d] hover:bg-green-950 text-white text-xs font-semibold"
                  >
                    <Save className="w-4 h-4" />
                    {saving ? "Saving..." : "Save Configuration"}
                  </button>
                </div>
              </div>

              {msg && (
                <div
                  className={`px-4 py-2.5 rounded text-xs border ${
                    msg.type === "ok"
                      ? "bg-green-50 border-green-200 text-green-900"
                      : "bg-red-50 border-red-200 text-red-900"
                  }`}
                >
                  {msg.text}
                </div>
              )}

              {showPreview ? (
                <div className="space-y-3">
                  <div className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-4 py-2 rounded">
                    Form Preview Mode — This previews how the department will see the generated Form &amp; Spreadsheet Grid.
                  </div>
                  <DynamicDataEntry
                    worksheets={worksheets}
                    records={previewRecords}
                    onChangeRecords={setPreviewRecords}
                  />
                </div>
              ) : (
                <>
                  <div className="bg-white border border-gray-200 rounded-lg p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap gap-1.5">
                        {worksheets.map((ws, idx) => (
                          <button
                            key={ws.id}
                            type="button"
                            onClick={() => setActiveWsIdx(idx)}
                            className={`px-3 py-1.5 rounded text-xs font-medium border ${
                              idx === activeWsIdx
                                ? "bg-[#dcfce7] border-green-500 text-[#14532d]"
                                : "bg-white border-gray-300 text-gray-700"
                            }`}
                          >
                            {ws.worksheet_name} ({ws.fields.length})
                          </button>
                        ))}
                      </div>

                      <label className="inline-flex items-center gap-2 text-xs text-gray-700">
                        <input
                          type="checkbox"
                          checked={createNewVersion}
                          onChange={(e) => setCreateNewVersion(e.target.checked)}
                        />
                        <span>Publish as New Template Version (v{(template.active_version?.version_number || 1) + 1})</span>
                      </label>
                    </div>

                    {createNewVersion && (
                      <input
                        type="text"
                        value={configNotes}
                        onChange={(e) => setConfigNotes(e.target.value)}
                        placeholder="Version change notes (e.g. Updated validation bounds for FY 2025-26)"
                        className="w-full border border-gray-300 rounded px-3 py-1.5 text-xs"
                      />
                    )}
                  </div>

                  {activeWs && (
                    <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
                      <div className="p-4 border-b border-gray-200 bg-gray-50 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="text-xs font-medium">
                            Worksheet Role:
                            <select
                              value={activeWs.worksheet_role}
                              onChange={(e) => {
                                const val = e.target.value;
                                setWorksheets((prev) =>
                                  prev.map((w, i) => (i === activeWsIdx ? { ...w, worksheet_role: val } : w))
                                );
                              }}
                              className="ml-2 border border-gray-300 rounded px-2 py-1 text-xs"
                            >
                              <option value="PRIMARY_FORM">Primary Form</option>
                              <option value="SUBFORM_TAB">Subform Tab</option>
                              <option value="LOOKUP_TABLE">Supporting Lookup Table</option>
                            </select>
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-xs">
                            <input
                              type="checkbox"
                              checked={activeWs.is_enabled}
                              onChange={(e) => {
                                const val = e.target.checked;
                                setWorksheets((prev) =>
                                  prev.map((w, i) => (i === activeWsIdx ? { ...w, is_enabled: val } : w))
                                );
                              }}
                            />
                            Worksheet Enabled
                          </label>
                        </div>
                        <div className="text-xs text-gray-500">
                          Source Sheet: <code>{activeWs.source_sheet_name}</code> | Headers: R{activeWs.header_start_row}–R{activeWs.header_end_row}
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="min-w-full text-xs gov-table">
                          <thead>
                            <tr>
                              <th className="px-3 py-2 text-left">Col</th>
                              <th className="px-3 py-2 text-left">Source Column Name</th>
                              <th className="px-3 py-2 text-left">Display Label</th>
                              <th className="px-3 py-2 text-left">Type / Control</th>
                              <th className="px-3 py-2 text-left">Unit &amp; Section</th>
                              <th className="px-3 py-2 text-left">Flags</th>
                              <th className="px-3 py-2 text-left">Dropdown / Rules</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-200">
                            {activeWs.fields.map((fld, fIdx) => (
                              <tr key={fld.id} className={!fld.is_enabled ? "opacity-50 bg-gray-50" : ""}>
                                <td className="px-3 py-2 font-mono font-semibold">{fld.source_column_letter}</td>
                                <td className="px-3 py-2 text-gray-600 max-w-[160px] break-words">
                                  {fld.source_column_name}
                                  {fld.is_formula && (
                                    <div className="text-[10px] text-amber-700 font-mono">
                                      {fld.formula_expression}
                                    </div>
                                  )}
                                </td>
                                <td className="px-3 py-2 min-w-[180px]">
                                  <input
                                    type="text"
                                    value={fld.display_label}
                                    onChange={(e) => updateField(activeWsIdx, fIdx, { display_label: e.target.value })}
                                    className="w-full border border-gray-300 rounded px-2 py-1 text-xs"
                                  />
                                  <input
                                    type="text"
                                    value={fld.instructions || ""}
                                    onChange={(e) => updateField(activeWsIdx, fIdx, { instructions: e.target.value })}
                                    placeholder="Field instructions (optional)"
                                    className="w-full border border-gray-200 rounded px-2 py-1 text-[11px] mt-1"
                                  />
                                </td>
                                <td className="px-3 py-2 space-y-1">
                                  <select
                                    value={fld.data_type}
                                    onChange={(e) => updateField(activeWsIdx, fIdx, { data_type: e.target.value })}
                                    className="w-full border border-gray-300 rounded px-2 py-1 text-xs"
                                  >
                                    {["text", "long_text", "integer", "decimal", "percentage", "date", "boolean", "calculated"].map((dt) => (
                                      <option key={dt} value={dt}>{dt}</option>
                                    ))}
                                  </select>
                                  <select
                                    value={fld.control_type}
                                    onChange={(e) => updateField(activeWsIdx, fIdx, { control_type: e.target.value })}
                                    className="w-full border border-gray-300 rounded px-2 py-1 text-xs"
                                  >
                                    {["text", "textarea", "number", "date", "select", "checkbox", "readonly_number"].map((ct) => (
                                      <option key={ct} value={ct}>{ct}</option>
                                    ))}
                                  </select>
                                </td>
                                <td className="px-3 py-2 space-y-1">
                                  <input
                                    type="text"
                                    value={fld.unit || ""}
                                    onChange={(e) => updateField(activeWsIdx, fIdx, { unit: e.target.value })}
                                    placeholder="Unit"
                                    className="w-full border border-gray-300 rounded px-2 py-1 text-xs"
                                  />
                                  <input
                                    type="text"
                                    value={fld.section_name || ""}
                                    onChange={(e) => updateField(activeWsIdx, fIdx, { section_name: e.target.value })}
                                    placeholder="Section group"
                                    className="w-full border border-gray-200 rounded px-2 py-1 text-[11px]"
                                  />
                                </td>
                                <td className="px-3 py-2 space-y-1 whitespace-nowrap">
                                  <label className="flex items-center gap-1">
                                    <input
                                      type="checkbox"
                                      checked={fld.is_required}
                                      onChange={(e) => updateField(activeWsIdx, fIdx, { is_required: e.target.checked })}
                                    />
                                    Required
                                  </label>
                                  <label className="flex items-center gap-1">
                                    <input
                                      type="checkbox"
                                      checked={fld.is_readonly}
                                      onChange={(e) => updateField(activeWsIdx, fIdx, { is_readonly: e.target.checked })}
                                    />
                                    Read-only
                                  </label>
                                  <label className="flex items-center gap-1">
                                    <input
                                      type="checkbox"
                                      checked={fld.is_enabled}
                                      onChange={(e) => updateField(activeWsIdx, fIdx, { is_enabled: e.target.checked })}
                                    />
                                    Enabled
                                  </label>
                                </td>
                                <td className="px-3 py-2 min-w-[200px] space-y-1">
                                  {fld.control_type === "select" && (
                                    <input
                                      type="text"
                                      value={(fld.dropdown_options || []).join(", ")}
                                      onChange={(e) =>
                                        updateField(activeWsIdx, fIdx, {
                                          dropdown_options: e.target.value
                                            .split(",")
                                            .map((s) => s.trim())
                                            .filter(Boolean),
                                        })
                                      }
                                      placeholder="Comma-separated options"
                                      className="w-full border border-gray-300 rounded px-2 py-1 text-[11px]"
                                    />
                                  )}
                                  <div className="flex flex-wrap gap-1">
                                    {fld.validation_rules.map((r, rIdx) => (
                                      <span
                                        key={rIdx}
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-green-100 text-green-900 text-[10px]"
                                      >
                                        {r.rule_type}
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateField(activeWsIdx, fIdx, {
                                              validation_rules: fld.validation_rules.filter((_, i) => i !== rIdx),
                                            })
                                          }
                                          className="text-red-700 font-bold"
                                        >
                                          ×
                                        </button>
                                      </span>
                                    ))}
                                  </div>
                                  <div className="flex gap-1">
                                    <button
                                      type="button"
                                      onClick={() => addValidationRule(activeWsIdx, fIdx, "min_value")}
                                      className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded border border-gray-300 hover:bg-gray-100"
                                    >
                                      <Plus className="w-2.5 h-2.5" /> min≥0
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => addValidationRule(activeWsIdx, fIdx, "unique_in_batch")}
                                      className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded border border-gray-300 hover:bg-gray-100"
                                    >
                                      <Plus className="w-2.5 h-2.5" /> unique
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}
    </PortalShell>
  );
}
