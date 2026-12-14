import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FormInput,
  Plus,
  Save,
  Send,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import type { FormFieldDef, SubmissionRecordItem, WorksheetDef } from "@/lib/types";
import { validateRecordClient } from "@/lib/validation";

interface DynamicDataEntryProps {
  worksheets: WorksheetDef[];
  records: SubmissionRecordItem[];
  onChangeRecords: (next: SubmissionRecordItem[]) => void;
  readOnly?: boolean;
  initialMode?: "form" | "grid";
  serverRecordErrors?: Record<
    string,
    Array<{ field_key: string; field_label: string; message: string }>
  >;
  onSaveDraft?: () => Promise<void>;
  onValidate?: () => Promise<void>;
  onSubmit?: () => Promise<void>;
  submitLabel?: string;
  busy?: boolean;
}

const PAGE_SIZE = 25;

export function DynamicDataEntry({
  worksheets,
  records,
  onChangeRecords,
  readOnly = false,
  initialMode = "form",
  serverRecordErrors = {},
  onSaveDraft,
  onValidate,
  onSubmit,
  submitLabel = "Submit for Approval",
  busy = false,
}: DynamicDataEntryProps) {
  const enabledWorksheets = useMemo(
    () => worksheets.filter((w) => w.is_enabled),
    [worksheets]
  );
  const [activeWsId, setActiveWsId] = useState<number>(enabledWorksheets[0]?.id ?? 0);
  const [mode, setMode] = useState<"form" | "grid">(initialMode);
  const [page, setPage] = useState(1);

  const activeWs = useMemo(
    () => enabledWorksheets.find((w) => w.id === activeWsId) || enabledWorksheets[0],
    [enabledWorksheets, activeWsId]
  );

  const enabledFields = useMemo(
    () => (activeWs ? activeWs.fields.filter((f) => f.is_enabled) : []),
    [activeWs]
  );

  const wsRecordIndices = useMemo(() => {
    const out: number[] = [];
    records.forEach((r, idx) => {
      if (r.worksheet_id === activeWs?.id) out.push(idx);
    });
    return out;
  }, [records, activeWs]);

  const [formDraft, setFormDraft] = useState<Record<string, unknown>>({});
  const [editingGlobalIdx, setEditingGlobalIdx] = useState<number | null>(null);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);

  const sections = useMemo(() => {
    if (!activeWs) return [];
    const map = new Map<string, FormFieldDef[]>();
    for (const f of enabledFields) {
      const sec = f.section_name || activeWs.title || activeWs.worksheet_name;
      if (!map.has(sec)) map.set(sec, []);
      map.get(sec)!.push(f);
    }
    return Array.from(map.entries());
  }, [enabledFields, activeWs]);

  if (!activeWs) {
    return (
      <div className="bg-white border border-gray-200 rounded-lg p-6 text-sm text-gray-600">
        No enabled worksheets found in this template.
      </div>
    );
  }

  function handleFormFieldChange(fieldKey: string, value: unknown) {
    setFormDraft((prev) => ({ ...prev, [fieldKey]: value }));
    if (formErrors[fieldKey]) {
      setFormErrors((prev) => {
        const next = { ...prev };
        delete next[fieldKey];
        return next;
      });
    }
  }

  function handleAddOrUpdateRecord(e: React.FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    const errs = validateRecordClient(enabledFields, formDraft);
    if (errs.length > 0) {
      const errMap: Record<string, string> = {};
      errs.forEach((er) => {
        errMap[er.field_key] = er.message;
      });
      setFormErrors(errMap);
      return;
    }

    if (editingGlobalIdx !== null) {
      const next = [...records];
      next[editingGlobalIdx] = {
        ...next[editingGlobalIdx],
        data_json: { ...formDraft },
      };
      onChangeRecords(next);
      setEditingGlobalIdx(null);
    } else {
      const nextOrder = wsRecordIndices.length + 1;
      onChangeRecords([
        ...records,
        {
          worksheet_id: activeWs.id,
          worksheet_name: activeWs.worksheet_name,
          row_order: nextOrder,
          data_json: { ...formDraft },
        },
      ]);
    }
    setFormDraft({});
    setFormErrors({});
  }

  function startEditRecord(globalIdx: number) {
    setEditingGlobalIdx(globalIdx);
    setFormDraft({ ...(records[globalIdx].data_json || {}) });
    setFormErrors({});
    setMode("form");
  }

  function deleteRecord(globalIdx: number) {
    if (readOnly) return;
    onChangeRecords(records.filter((_, idx) => idx !== globalIdx));
    if (editingGlobalIdx === globalIdx) {
      setEditingGlobalIdx(null);
      setFormDraft({});
    }
  }

  function addEmptyGridRow() {
    if (readOnly) return;
    const nextOrder = wsRecordIndices.length + 1;
    onChangeRecords([
      ...records,
      {
        worksheet_id: activeWs.id,
        worksheet_name: activeWs.worksheet_name,
        row_order: nextOrder,
        data_json: {},
      },
    ]);
    const newTotalPages = Math.max(1, Math.ceil((wsRecordIndices.length + 1) / PAGE_SIZE));
    setPage(newTotalPages);
  }

  function updateGridCell(globalIdx: number, fieldKey: string, value: unknown) {
    if (readOnly) return;
    const next = [...records];
    const target = next[globalIdx];
    next[globalIdx] = {
      ...target,
      data_json: {
        ...(target.data_json || {}),
        [fieldKey]: value,
      },
    };
    onChangeRecords(next);
  }

  function handleGridPaste(
    e: React.ClipboardEvent<HTMLInputElement | HTMLSelectElement>,
    startLocalIdx: number,
    startColIdx: number
  ) {
    if (readOnly) return;
    const text = e.clipboardData.getData("text/plain");
    if (!text || (!text.includes("\t") && !text.includes("\n"))) return;
    e.preventDefault();

    const pastedRows = text
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .split("\n")
      .filter((line) => line.length > 0)
      .map((line) => line.split("\t"));

    if (!pastedRows.length) return;

    const editableCols = enabledFields;
    const next = [...records];
    const currentWsGlobalIndices = [...wsRecordIndices];

    pastedRows.forEach((cells, rOffset) => {
      const targetLocalIdx = startLocalIdx + rOffset;
      let globalIdx: number;
      if (targetLocalIdx < currentWsGlobalIndices.length) {
        globalIdx = currentWsGlobalIndices[targetLocalIdx];
      } else {
        const newRec: SubmissionRecordItem = {
          worksheet_id: activeWs.id,
          worksheet_name: activeWs.worksheet_name,
          row_order: currentWsGlobalIndices.length + 1,
          data_json: {},
        };
        next.push(newRec);
        globalIdx = next.length - 1;
        currentWsGlobalIndices.push(globalIdx);
      }

      const updatedData = { ...(next[globalIdx].data_json || {}) };
      cells.forEach((cellVal, cOffset) => {
        const fld = editableCols[startColIdx + cOffset];
        if (fld && !fld.is_readonly) {
          updatedData[fld.field_key] = cellVal.trim();
        }
      });
      next[globalIdx] = { ...next[globalIdx], data_json: updatedData };
    });

    onChangeRecords(next);
    setPasteNotice(
      `Pasted ${pastedRows.length} row(s) from clipboard into '${activeWs.worksheet_name}'.`
    );
    setTimeout(() => setPasteNotice(null), 4000);
  }

  function handleGridKeyDown(
    e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>,
    localRow: number,
    colIdx: number
  ) {
    if (!["ArrowUp", "ArrowDown", "Enter"].includes(e.key)) return;
    const delta = e.key === "ArrowUp" ? -1 : 1;
    const targetRow = localRow + delta;
    const el = document.querySelector<HTMLElement>(
      `[data-grid-cell="${activeWs.id}-${targetRow}-${colIdx}"]`
    );
    if (el) {
      e.preventDefault();
      el.focus();
    }
  }

  const totalPages = Math.max(1, Math.ceil(wsRecordIndices.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedIndices = wsRecordIndices.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  function renderFormInput(field: FormFieldDef, value: unknown, onChange: (v: unknown) => void) {
    const strVal = value === null || value === undefined ? "" : String(value);
    const disabled = readOnly || field.is_readonly;
    const baseCls =
      "w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-700 disabled:bg-gray-100 disabled:text-gray-600";

    if (field.control_type === "select" && field.dropdown_options?.length) {
      return (
        <select
          value={strVal}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          className={baseCls}
        >
          <option value="">-- Select --</option>
          {field.dropdown_options.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      );
    }

    if (field.control_type === "checkbox") {
      const checked =
        value === true || strVal.toLowerCase() === "true" || strVal.toLowerCase() === "yes";
      return (
        <label className="inline-flex items-center gap-2 text-sm text-gray-700 pt-1">
          <input
            type="checkbox"
            checked={checked}
            disabled={disabled}
            onChange={(e) => onChange(e.target.checked)}
            className="h-4 w-4 rounded border-gray-300 text-green-700 focus:ring-green-700"
          />
          <span>Yes</span>
        </label>
      );
    }

    if (field.control_type === "textarea") {
      return (
        <textarea
          rows={3}
          value={strVal}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.is_readonly ? "Calculated / Read-only" : ""}
          className={baseCls}
        />
      );
    }

    const inputType =
      field.control_type === "date"
        ? "date"
        : field.control_type === "number" || field.control_type === "readonly_number"
        ? "number"
        : "text";

    return (
      <input
        type={inputType}
        step={field.data_type === "integer" ? "1" : "any"}
        value={strVal}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        placeholder={
          field.is_readonly
            ? `Auto-calculated (${field.formula_expression || "Formula"})`
            : field.unit
            ? `Unit: ${field.unit}`
            : ""
        }
        className={baseCls}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white border border-gray-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#14532d]">
              {activeWs.title || activeWs.worksheet_name}
            </h2>
            {activeWs.subtitle_notes && (
              <p className="text-xs text-gray-600 mt-0.5 line-clamp-2">{activeWs.subtitle_notes}</p>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-md border border-gray-300 bg-gray-50 p-0.5">
              <button
                type="button"
                onClick={() => setMode("form")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded ${
                  mode === "form" ? "bg-[#14532d] text-white" : "text-gray-700 hover:bg-white"
                }`}
              >
                <FormInput className="w-3.5 h-3.5" />
                Form Entry
              </button>
              <button
                type="button"
                onClick={() => setMode("grid")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded ${
                  mode === "grid" ? "bg-[#14532d] text-white" : "text-gray-700 hover:bg-white"
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Spreadsheet Grid ({wsRecordIndices.length})
              </button>
            </div>
          </div>
        </div>

        {enabledWorksheets.length > 1 && (
          <div className="flex flex-wrap gap-1.5 pt-2 border-t border-gray-100">
            {enabledWorksheets.map((ws) => {
              const cnt = records.filter((r) => r.worksheet_id === ws.id).length;
              const active = ws.id === activeWs.id;
              return (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => {
                    setActiveWsId(ws.id);
                    setPage(1);
                    setEditingGlobalIdx(null);
                    setFormDraft({});
                    setFormErrors({});
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                    active
                      ? "bg-[#dcfce7] border-green-400 text-[#14532d]"
                      : "bg-white border-gray-200 text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  {ws.worksheet_name}{" "}
                  <span className="ml-1 text-[11px] text-gray-500">({cnt})</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {pasteNotice && (
        <div className="bg-green-50 border border-green-200 text-green-900 px-4 py-2 rounded-md text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{pasteNotice}</span>
        </div>
      )}

      {mode === "form" && (
        <div className="space-y-4">
          {!readOnly && (
            <form
              onSubmit={handleAddOrUpdateRecord}
              className="bg-white border border-gray-200 rounded-lg p-5 space-y-5"
            >
              <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                <div className="text-sm font-semibold text-gray-800">
                  {editingGlobalIdx !== null
                    ? `Editing Record #${editingGlobalIdx + 1}`
                    : `Add New Record — ${activeWs.worksheet_name}`}
                </div>
                {editingGlobalIdx !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingGlobalIdx(null);
                      setFormDraft({});
                      setFormErrors({});
                    }}
                    className="text-xs text-gray-600 hover:underline"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              {sections.map(([secName, secFields]) => (
                <div key={secName} className="space-y-3">
                  {sections.length > 1 && (
                    <div className="text-xs font-semibold uppercase tracking-wider text-green-900 bg-green-50 px-3 py-1.5 rounded">
                      {secName}
                    </div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {secFields.map((field) => (
                      <div key={field.field_key} className="space-y-1">
                        <label className="block text-xs font-medium text-gray-700">
                          {field.display_label}
                          {field.is_required && <span className="text-red-600 ml-0.5">*</span>}
                          {field.unit && (
                            <span className="text-gray-500 font-normal ml-1">({field.unit})</span>
                          )}
                          <span className="text-[10px] text-gray-400 ml-1">
                            [{field.source_column_letter}]
                          </span>
                        </label>
                        {renderFormInput(field, formDraft[field.field_key], (val) =>
                          handleFormFieldChange(field.field_key, val)
                        )}
                        {field.instructions && (
                          <p className="text-[11px] text-gray-500">{field.instructions}</p>
                        )}
                        {formErrors[field.field_key] && (
                          <p className="text-xs text-red-600 flex items-center gap-1">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>{formErrors[field.field_key]}</span>
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              <div className="flex justify-end pt-2 border-t border-gray-100">
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#166534] hover:bg-[#14532d] text-white text-sm font-medium"
                >
                  <Plus className="w-4 h-4" />
                  {editingGlobalIdx !== null ? "Update Record" : "Add Record"}
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-200 flex items-center justify-between bg-gray-50">
              <span className="text-sm font-semibold text-gray-800">
                Entered Records in &ldquo;{activeWs.worksheet_name}&rdquo; ({wsRecordIndices.length})
              </span>
              {!readOnly && wsRecordIndices.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMode("grid")}
                  className="text-xs text-[#166534] font-medium hover:underline"
                >
                  Edit all in Spreadsheet Grid →
                </button>
              )}
            </div>
            {wsRecordIndices.length === 0 ? (
              <div className="p-6 text-center text-sm text-gray-500">
                No records added yet for this worksheet. Use the form above or switch to Spreadsheet Grid mode.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs gov-table">
                  <thead>
                    <tr>
                      <th className="px-3 py-2 text-left">#</th>
                      {enabledFields.slice(0, 8).map((f) => (
                        <th key={f.field_key} className="px-3 py-2 text-left whitespace-nowrap">
                          {f.display_label}
                        </th>
                      ))}
                      {enabledFields.length > 8 && (
                        <th className="px-3 py-2 text-left">+{enabledFields.length - 8} cols</th>
                      )}
                      <th className="px-3 py-2 text-left">Status</th>
                      {!readOnly && <th className="px-3 py-2 text-right">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {wsRecordIndices.map((gIdx, localIdx) => {
                      const rec = records[gIdx];
                      const clientErrs = validateRecordClient(enabledFields, rec.data_json || {});
                      const srvErrs =
                        serverRecordErrors[String(localIdx)] || rec.validation_errors_json || [];
                      const totalErrs = clientErrs.length + srvErrs.length;
                      return (
                        <tr key={gIdx} className="hover:bg-green-50/40">
                          <td className="px-3 py-2 font-medium text-gray-600">{localIdx + 1}</td>
                          {enabledFields.slice(0, 8).map((f) => (
                            <td key={f.field_key} className="px-3 py-2 text-gray-800 max-w-[180px] truncate">
                              {String(
                                (f.is_formula && rec.calculated_values_json?.[f.field_key] !== undefined
                                  ? rec.calculated_values_json[f.field_key]
                                  : rec.data_json?.[f.field_key]) ?? ""
                              )}
                            </td>
                          ))}
                          {enabledFields.length > 8 && <td className="px-3 py-2 text-gray-400">…</td>}
                          <td className="px-3 py-2">
                            {totalErrs > 0 ? (
                              <span className="inline-flex items-center gap-1 text-red-700 font-medium">
                                <ShieldAlert className="w-3.5 h-3.5" />
                                {totalErrs} error(s)
                              </span>
                            ) : (
                              <span className="text-green-700 font-medium">Valid</span>
                            )}
                          </td>
                          {!readOnly && (
                            <td className="px-3 py-2 text-right whitespace-nowrap space-x-2">
                              <button
                                type="button"
                                onClick={() => startEditRecord(gIdx)}
                                className="text-[#166534] hover:underline font-medium"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteRecord(gIdx)}
                                className="text-red-600 hover:underline"
                              >
                                Delete
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {mode === "grid" && (
        <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-200 bg-gray-50 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-gray-600">
              Excel-like grid: click any cell to edit, use Tab / Enter / ↑↓ arrows to navigate, or paste tabular data (Ctrl+V).
            </div>
            {!readOnly && (
              <button
                type="button"
                onClick={addEmptyGridRow}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#166534] hover:bg-[#14532d] text-white text-xs font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Row
              </button>
            )}
          </div>

          <div className="overflow-x-auto max-h-[560px]">
            <table className="min-w-full border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-gray-100">
                <tr>
                  <th className="border border-gray-300 px-2 py-2 text-left bg-gray-100 w-10">#</th>
                  {enabledFields.map((fld) => (
                    <th
                      key={fld.field_key}
                      className="border border-gray-300 px-2 py-2 text-left min-w-[140px] bg-gray-100 font-semibold text-gray-800"
                    >
                      <div>
                        {fld.display_label}
                        {fld.is_required && <span className="text-red-600 ml-0.5">*</span>}
                      </div>
                      <div className="text-[10px] font-normal text-gray-500">
                        {fld.source_column_letter} • {fld.data_type}
                        {fld.unit ? ` • ${fld.unit}` : ""}
                      </div>
                    </th>
                  ))}
                  {!readOnly && (
                    <th className="border border-gray-300 px-2 py-2 text-center bg-gray-100 w-16">
                      Del
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {pagedIndices.length === 0 ? (
                  <tr>
                    <td
                      colSpan={enabledFields.length + (readOnly ? 1 : 2)}
                      className="p-6 text-center text-gray-500"
                    >
                      No rows yet. Click &ldquo;Add Row&rdquo; or paste tabular rows from Excel.
                    </td>
                  </tr>
                ) : (
                  pagedIndices.map((gIdx, pageOffset) => {
                    const localIdx = (safePage - 1) * PAGE_SIZE + pageOffset;
                    const rec = records[gIdx];
                    const clientErrs = validateRecordClient(enabledFields, rec.data_json || {});
                    const srvErrs =
                      serverRecordErrors[String(localIdx)] || rec.validation_errors_json || [];
                    const errByField = new Map<string, string>();
                    [...clientErrs, ...srvErrs].forEach((er) =>
                      errByField.set(er.field_key, er.message)
                    );

                    return (
                      <tr key={gIdx} className="hover:bg-green-50/30">
                        <td className="border border-gray-300 px-2 py-1 text-center text-gray-500 bg-gray-50">
                          {localIdx + 1}
                        </td>
                        {enabledFields.map((fld, colIdx) => {
                          const errMsg = errByField.get(fld.field_key);
                          const val =
                            fld.is_formula && rec.calculated_values_json?.[fld.field_key] !== undefined
                              ? rec.calculated_values_json[fld.field_key]
                              : rec.data_json?.[fld.field_key];
                          const strVal = val === null || val === undefined ? "" : String(val);

                          return (
                            <td
                              key={fld.field_key}
                              title={errMsg || undefined}
                              className={`border p-0 ${
                                errMsg ? "border-red-500 bg-red-50" : "border-gray-300"
                              }`}
                            >
                              {fld.control_type === "select" && fld.dropdown_options?.length ? (
                                <select
                                  data-grid-cell={`${activeWs.id}-${localIdx}-${colIdx}`}
                                  value={strVal}
                                  disabled={readOnly || fld.is_readonly}
                                  onChange={(e) => updateGridCell(gIdx, fld.field_key, e.target.value)}
                                  onKeyDown={(e) => handleGridKeyDown(e, localIdx, colIdx)}
                                  className="w-full px-2 py-1.5 bg-transparent focus:outline-none focus:bg-green-50"
                                >
                                  <option value="">--</option>
                                  {fld.dropdown_options.map((o) => (
                                    <option key={o} value={o}>
                                      {o}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  data-grid-cell={`${activeWs.id}-${localIdx}-${colIdx}`}
                                  type={fld.control_type === "date" ? "date" : "text"}
                                  value={strVal}
                                  disabled={readOnly || fld.is_readonly}
                                  onChange={(e) => updateGridCell(gIdx, fld.field_key, e.target.value)}
                                  onPaste={(e) => handleGridPaste(e, localIdx, colIdx)}
                                  onKeyDown={(e) => handleGridKeyDown(e, localIdx, colIdx)}
                                  placeholder={fld.is_readonly ? "Auto" : ""}
                                  className="w-full px-2 py-1.5 bg-transparent focus:outline-none focus:bg-green-50 disabled:bg-gray-100 disabled:text-gray-500"
                                />
                              )}
                            </td>
                          );
                        })}
                        {!readOnly && (
                          <td className="border border-gray-300 px-2 py-1 text-center">
                            <button
                              type="button"
                              onClick={() => deleteRecord(gIdx)}
                              className="text-red-600 hover:text-red-800 p-1"
                              title="Delete Row"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="px-4 py-2 border-t border-gray-200 bg-gray-50 flex items-center justify-between text-xs text-gray-600">
              <span>
                Page {safePage} of {totalPages} ({wsRecordIndices.length} rows)
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="p-1 rounded border border-gray-300 bg-white disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="p-1 rounded border border-gray-300 bg-white disabled:opacity-40"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {!readOnly && (onSaveDraft || onValidate || onSubmit) && (
        <div className="bg-white border border-gray-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-gray-600">
            Total records across all worksheets: <strong>{records.length}</strong>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onSaveDraft && (
              <button
                type="button"
                disabled={busy}
                onClick={onSaveDraft}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md border border-gray-300 bg-white hover:bg-gray-50 text-sm font-medium text-gray-800 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                Save Draft
              </button>
            )}
            {onValidate && (
              <button
                type="button"
                disabled={busy}
                onClick={onValidate}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md border border-green-700 bg-green-50 hover:bg-green-100 text-sm font-medium text-[#14532d] disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                Run Validation
              </button>
            )}
            {onSubmit && (
              <button
                type="button"
                disabled={busy}
                onClick={onSubmit}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-md bg-[#14532d] hover:bg-green-950 text-white text-sm font-medium disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                {submitLabel}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
