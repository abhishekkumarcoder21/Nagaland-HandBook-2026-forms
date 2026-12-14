import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Eye, XCircle } from "lucide-react";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiError, apiFetch } from "@/lib/api";
import type { SubmissionBatchDetail } from "@/lib/types";

export default function AdminSubmissionReviewPage() {
  const { id } = useParams<{ id: string }>();
  const [batch, setBatch] = useState<SubmissionBatchDetail | null>(null);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const data = await apiFetch<SubmissionBatchDetail>(`/admin/submissions/${id}`);
    setBatch(data);
  }

  useEffect(() => {
    load().catch((e) => setMsg({ type: "err", text: e.message || "Failed to load submission." }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function runAction(action: "start-review" | "approve" | "request-correction" | "reject") {
    if (!batch) return;
    if ((action === "request-correction" || action === "reject") && reason.trim().length < 3) {
      setMsg({ type: "err", text: "Please enter a clear reason (at least 3 characters)." });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const body =
        action === "start-review"
          ? undefined
          : JSON.stringify({ reason: reason.trim() || undefined });
      const updated = await apiFetch<SubmissionBatchDetail>(
        `/admin/submissions/${batch.id}/${action}`,
        { method: "POST", body }
      );
      setBatch((prev) => ({ ...updated, template: prev?.template }));
      setReason("");
      setMsg({ type: "ok", text: `Submission status updated to ${updated.status}.` });
    } catch (e) {
      setMsg({ type: "err", text: e instanceof ApiError ? e.message : "Action failed." });
    } finally {
      setBusy(false);
    }
  }

  const worksheets = batch?.template?.active_version?.worksheets || [];
  const canReview =
    batch && ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"].includes(batch.status);

  return (
    <PortalShell requiredRole="SUPER_ADMIN">
      {() => (
        <div className="space-y-5">
          {batch && (
            <>
              <div className="bg-white border border-gray-200 rounded-lg p-5 flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-gray-500">{batch.batch_code}</span>
                    <StatusBadge status={batch.status} />
                    <span className="text-xs text-gray-500">v{batch.version_number}</span>
                  </div>
                  <h1 className="text-xl font-bold text-[#14532d] mt-1">
                    {batch.department_name}
                  </h1>
                  <p className="text-xs text-gray-600 mt-0.5">
                    {batch.title} • Template: <code>{batch.template?.filename}</code> •{" "}
                    {batch.record_count} record(s)
                  </p>
                </div>

                {canReview && (
                  <div className="flex flex-wrap gap-2">
                    {batch.status !== "UNDER_REVIEW" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => runAction("start-review")}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-amber-400 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-900"
                      >
                        <Eye className="w-4 h-4" />
                        Mark Under Review
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runAction("approve")}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#14532d] hover:bg-green-950 text-white text-xs font-semibold"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Approve Submission
                    </button>
                  </div>
                )}
              </div>

              {msg && (
                <div
                  className={`px-4 py-3 rounded-md text-xs border ${
                    msg.type === "ok"
                      ? "bg-green-50 border-green-200 text-green-900"
                      : "bg-red-50 border-red-200 text-red-900"
                  }`}
                >
                  {msg.text}
                </div>
              )}

              {canReview && (
                <div className="bg-white border border-gray-200 rounded-lg p-4 space-y-3">
                  <label className="block text-xs font-semibold text-gray-800">
                    Administrator Review Remarks / Correction Reason (Mandatory for Correction or Reject)
                  </label>
                  <textarea
                    rows={2}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Specify exact rows, columns, or figures that require correction..."
                    className="w-full border border-gray-300 rounded-md px-3 py-2 text-xs"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runAction("request-correction")}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium"
                    >
                      <AlertTriangle className="w-4 h-4" />
                      Request Corrections
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runAction("reject")}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-red-700 hover:bg-red-800 text-white text-xs font-medium"
                    >
                      <XCircle className="w-4 h-4" />
                      Reject Submission
                    </button>
                  </div>
                </div>
              )}

              {worksheets.map((ws) => {
                const wsRecords = batch.records.filter((r) => r.worksheet_id === ws.id);
                const enabledFields = ws.fields.filter((f) => f.is_enabled);
                return (
                  <div key={ws.id} className="bg-white border border-gray-200 rounded-lg overflow-hidden">
                    <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
                      <div>
                        <div className="text-sm font-semibold text-[#14532d]">
                          {ws.title || ws.worksheet_name}
                        </div>
                        <div className="text-[11px] text-gray-500">
                          Source Sheet: {ws.source_sheet_name} • {wsRecords.length} submitted record(s)
                        </div>
                      </div>
                    </div>
                    {wsRecords.length === 0 ? (
                      <div className="p-4 text-xs text-gray-500">No records submitted for this worksheet.</div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="min-w-full text-xs border-collapse">
                          <thead className="bg-gray-100">
                            <tr>
                              <th className="border border-gray-300 px-2 py-2 text-left">#</th>
                              {enabledFields.map((f) => (
                                <th key={f.field_key} className="border border-gray-300 px-3 py-2 text-left">
                                  <div className="font-semibold text-gray-800">{f.display_label}</div>
                                  <div className="text-[10px] font-normal text-gray-500">
                                    Src: {f.source_column_letter} ({f.source_column_name})
                                    {f.unit ? ` • ${f.unit}` : ""}
                                  </div>
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {wsRecords.map((rec, idx) => (
                              <tr key={rec.id || idx} className="hover:bg-green-50/30">
                                <td className="border border-gray-200 px-2 py-1.5 text-gray-500">{idx + 1}</td>
                                {enabledFields.map((f) => {
                                  const v =
                                    f.is_formula && rec.calculated_values_json?.[f.field_key] !== undefined
                                      ? rec.calculated_values_json[f.field_key]
                                      : rec.data_json?.[f.field_key];
                                  return (
                                    <td key={f.field_key} className="border border-gray-200 px-3 py-1.5 text-gray-800">
                                      {v === null || v === undefined ? "" : String(v)}
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
                <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 text-sm font-semibold text-gray-800">
                  Audit &amp; Workflow History
                </div>
                <div className="divide-y divide-gray-100">
                  {batch.history.map((h) => (
                    <div key={h.id} className="px-4 py-2.5 text-xs flex justify-between gap-2">
                      <div>
                        <span className="font-semibold">{h.action}</span>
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
