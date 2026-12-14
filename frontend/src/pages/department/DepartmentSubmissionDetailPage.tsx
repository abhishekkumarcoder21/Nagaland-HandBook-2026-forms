import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, GitBranch, Lock } from "lucide-react";
import { DynamicDataEntry } from "@/components/DynamicDataEntry";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiError, apiFetch } from "@/lib/api";
import type { SubmissionBatchDetail, SubmissionRecordItem, TemplateDetail } from "@/lib/types";

export default function DepartmentSubmissionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [batch, setBatch] = useState<SubmissionBatchDetail | null>(null);
  const [template, setTemplate] = useState<TemplateDetail | null>(null);
  const [records, setRecords] = useState<SubmissionRecordItem[]>([]);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadAll() {
    const b = await apiFetch<SubmissionBatchDetail>(`/department/submissions/${id}`);
    setBatch(b);
    setRecords(b.records);
    const mf = await apiFetch<{ template: TemplateDetail }>("/department/my-form");
    setTemplate(mf.template);
  }

  useEffect(() => {
    loadAll().catch((e) => setMsg({ type: "err", text: e.message || "Failed to load submission." }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const isEditable =
    batch && ["DRAFT", "CORRECTION_REQUESTED", "REJECTED"].includes(batch.status);

  async function handleSaveDraft() {
    if (!batch) return;
    setBusy(true);
    setMsg(null);
    try {
      const updated = await apiFetch<SubmissionBatchDetail>(`/department/submissions/${batch.id}`, {
        method: "PUT",
        body: JSON.stringify({
          title: batch.title,
          records: records.map((r, i) => ({
            id: r.id,
            worksheet_id: r.worksheet_id,
            row_order: i + 1,
            data_json: r.data_json,
          })),
        }),
      });
      setBatch(updated);
      setRecords(updated.records);
      setMsg({ type: "ok", text: "Changes saved." });
    } catch (e) {
      setMsg({ type: "err", text: e instanceof ApiError ? e.message : "Save failed." });
    } finally {
      setBusy(false);
    }
  }

  async function handleValidate() {
    if (!batch) return;
    await handleSaveDraft();
    const res = await apiFetch<{ is_valid: boolean; batch_errors: string[] }>(
      `/department/submissions/${batch.id}/validate`,
      { method: "POST" }
    );
    setMsg(
      res.is_valid
        ? { type: "ok", text: "Validation passed!" }
        : { type: "err", text: res.batch_errors?.[0] || "Validation errors found." }
    );
  }

  async function handleSubmitOrResubmit() {
    if (!batch) return;
    setBusy(true);
    try {
      await apiFetch(`/department/submissions/${batch.id}`, {
        method: "PUT",
        body: JSON.stringify({
          title: batch.title,
          records: records.map((r, i) => ({
            id: r.id,
            worksheet_id: r.worksheet_id,
            row_order: i + 1,
            data_json: r.data_json,
          })),
        }),
      });
      const endpoint =
        batch.status === "DRAFT"
          ? `/department/submissions/${batch.id}/submit`
          : `/department/submissions/${batch.id}/resubmit`;
      const updated = await apiFetch<SubmissionBatchDetail>(endpoint, { method: "POST" });
      setBatch(updated);
      setRecords(updated.records);
      setMsg({ type: "ok", text: `Submission updated to ${updated.status}.` });
    } catch (e) {
      setMsg({ type: "err", text: e instanceof ApiError ? e.message : "Submit failed." });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateAmendment() {
    if (!batch) return;
    setBusy(true);
    try {
      const newBatch = await apiFetch<SubmissionBatchDetail>(
        `/department/submissions/${batch.id}/new-version`,
        { method: "POST" }
      );
      navigate(`/department/submissions/${newBatch.id}`);
    } catch (e) {
      setMsg({ type: "err", text: e instanceof ApiError ? e.message : "Could not create amendment." });
      setBusy(false);
    }
  }

  return (
    <PortalShell requiredRole="DEPARTMENT_USER">
      {() => (
        <div className="space-y-4">
          {batch && (
            <>
              <div className="bg-white border border-gray-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-gray-500">{batch.batch_code}</span>
                    <StatusBadge status={batch.status} />
                    <span className="text-xs text-gray-500">v{batch.version_number}</span>
                  </div>
                  <h1 className="text-lg font-bold text-[#14532d] mt-1">{batch.title}</h1>
                </div>

                {batch.status === "APPROVED" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleCreateAmendment}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md border border-green-700 bg-green-50 hover:bg-green-100 text-xs font-semibold text-[#14532d]"
                  >
                    <GitBranch className="w-4 h-4" />
                    Request Amendment (Create v{batch.version_number + 1})
                  </button>
                )}
              </div>

              {batch.status === "APPROVED" && (
                <div className="bg-green-50 border border-green-200 text-green-900 px-4 py-3 rounded-md text-xs flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>
                    Approved records are locked and protected from direct modification. To make changes, create a new amendment version for administrator review.
                  </span>
                </div>
              )}

              {(batch.status === "CORRECTION_REQUESTED" || batch.status === "REJECTED") && batch.remarks && (
                <div className="bg-orange-50 border border-orange-300 text-orange-950 px-4 py-3 rounded-md text-xs space-y-1">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    Administrator Feedback ({batch.status}):
                  </div>
                  <div>{batch.remarks}</div>
                </div>
              )}

              {msg && (
                <div
                  className={`px-4 py-2.5 rounded-md text-xs border flex items-center gap-2 ${
                    msg.type === "ok"
                      ? "bg-green-50 border-green-200 text-green-900"
                      : "bg-red-50 border-red-200 text-red-900"
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{msg.text}</span>
                </div>
              )}

              {template?.active_version?.worksheets && (
                <DynamicDataEntry
                  worksheets={template.active_version.worksheets}
                  records={records}
                  onChangeRecords={setRecords}
                  readOnly={!isEditable}
                  onSaveDraft={isEditable ? handleSaveDraft : undefined}
                  onValidate={isEditable ? handleValidate : undefined}
                  onSubmit={isEditable ? handleSubmitOrResubmit : undefined}
                  submitLabel={batch.status === "DRAFT" ? "Submit for Approval" : "Resubmit Corrected Data"}
                  busy={busy}
                />
              )}

              <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
                <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 text-sm font-semibold text-gray-800">
                  Submission &amp; Approval History
                </div>
                <div className="divide-y divide-gray-100">
                  {batch.history.map((h) => (
                    <div key={h.id} className="px-4 py-2.5 text-xs flex flex-wrap justify-between gap-2">
                      <div>
                        <span className="font-semibold text-gray-900">{h.action}</span>
                        <span className="text-gray-500 ml-2">
                          ({h.from_status || "NEW"} → {h.to_status})
                        </span>
                        {h.comment && <div className="text-gray-700 mt-0.5">{h.comment}</div>}
                      </div>
                      <div className="text-gray-400">
                        {h.created_at ? new Date(h.created_at).toLocaleString() : ""}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </PortalShell>
  );
}
