import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertCircle, CheckCircle2, FileEdit } from "lucide-react";
import { DynamicDataEntry } from "@/components/DynamicDataEntry";
import { PortalShell } from "@/components/PortalShell";
import { ApiError, apiFetch } from "@/lib/api";
import type { SubmissionBatchDetail, SubmissionRecordItem, TemplateDetail } from "@/lib/types";

interface MyFormResponse {
  department: { id: number; code: string; name: string; chapter_ref: string };
  reporting_period: { id: number; name: string; fiscal_year: string; submission_deadline: string } | null;
  template: TemplateDetail;
}

interface ExistingDraftItem {
  id: number;
  batch_code: string;
  title: string;
  status: string;
  record_count: number;
  updated_at: string | null;
}

export default function DepartmentFormPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const batchIdParam = searchParams.get("batchId");
  const modeParam = searchParams.get("mode") === "grid" ? "grid" : "form";

  const [formMeta, setFormMeta] = useState<MyFormResponse | null>(null);
  const [batchId, setBatchId] = useState<number | null>(batchIdParam ? Number(batchIdParam) : null);
  const [existingDrafts, setExistingDrafts] = useState<ExistingDraftItem[]>([]);
  const [title, setTitle] = useState("");
  const [records, setRecords] = useState<SubmissionRecordItem[]>([]);
  const [statusMessage, setStatusMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [serverErrors, setServerErrors] = useState<
    Record<string, Array<{ field_key: string; field_label: string; message: string }>>
  >({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        const mf = await apiFetch<MyFormResponse>("/department/my-form");
        setFormMeta(mf);
        setTitle(`${mf.department.name} — ${mf.reporting_period?.name || "2026"}`);
        if (batchIdParam) {
          const b = await apiFetch<SubmissionBatchDetail>(`/department/submissions/${batchIdParam}`);
          setBatchId(b.id);
          setTitle(b.title);
          setRecords(b.records);
          setExistingDrafts([]);
        } else {
          setBatchId(null);
          setRecords([]);
          const subs = await apiFetch<ExistingDraftItem[]>("/department/my-submissions");
          setExistingDrafts(
            subs.filter((s) => ["DRAFT", "CORRECTION_REQUESTED", "REJECTED"].includes(s.status))
          );
        }
      } catch (e: unknown) {
        setStatusMessage({
          type: "err",
          text: e instanceof Error ? e.message : "Failed to load assigned form.",
        });
      }
    }
    load();
  }, [batchIdParam]);

  async function persistDraft(): Promise<number | null> {
    if (!formMeta) return null;
    setBusy(true);
    setStatusMessage(null);
    try {
      const payload = {
        reporting_period_id: formMeta.reporting_period?.id,
        title: title.trim() || `${formMeta.department.name} Submission`,
        records: records.map((r, idx) => ({
          id: r.id,
          worksheet_id: r.worksheet_id,
          row_order: idx + 1,
          data_json: r.data_json,
        })),
      };
      let saved: SubmissionBatchDetail;
      if (batchId) {
        saved = await apiFetch<SubmissionBatchDetail>(`/department/submissions/${batchId}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
      } else {
        saved = await apiFetch<SubmissionBatchDetail>("/department/submissions", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setBatchId(saved.id);
        navigate(`/department/form?batchId=${saved.id}`, { replace: true });
      }
      setRecords(saved.records);
      setStatusMessage({ type: "ok", text: `Draft saved (${saved.batch_code}).` });
      return saved.id;
    } catch (e) {
      setStatusMessage({
        type: "err",
        text: e instanceof ApiError ? e.message : "Failed to save draft.",
      });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function handleValidate() {
    const id = await persistDraft();
    if (!id) return;
    setBusy(true);
    try {
      const res = await apiFetch<{
        is_valid: boolean;
        batch_errors: string[];
        worksheets: Record<
          string,
          {
            record_errors: Record<
              string,
              Array<{ field_key: string; field_label: string; message: string }>
            >;
          }
        >;
      }>(`/department/submissions/${id}/validate`, { method: "POST" });

      const mergedErrs: Record<
        string,
        Array<{ field_key: string; field_label: string; message: string }>
      > = {};
      Object.values(res.worksheets || {}).forEach((wsRes) => {
        Object.entries(wsRes.record_errors || {}).forEach(([k, v]) => {
          mergedErrs[k] = v;
        });
      });
      setServerErrors(mergedErrs);

      if (res.is_valid) {
        setStatusMessage({ type: "ok", text: "Validation passed! Ready for submission." });
      } else {
        setStatusMessage({
          type: "err",
          text: res.batch_errors?.[0] || "Validation found errors in one or more rows.",
        });
      }
    } catch (e) {
      setStatusMessage({
        type: "err",
        text: e instanceof ApiError ? e.message : "Validation request failed.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit() {
    const id = await persistDraft();
    if (!id) return;
    setBusy(true);
    try {
      await apiFetch(`/department/submissions/${id}/submit`, { method: "POST" });
      navigate(`/department/submissions/${id}`);
    } catch (e) {
      if (e instanceof ApiError && e.detail && typeof e.detail === "object") {
        const det = e.detail as {
          message?: string;
          validation?: {
            batch_errors?: string[];
            worksheets?: Record<
              string,
              {
                record_errors: Record<
                  string,
                  Array<{ field_key: string; field_label: string; message: string }>
                >;
              }
            >;
          };
        };
        const mergedErrs: Record<
          string,
          Array<{ field_key: string; field_label: string; message: string }>
        > = {};
        Object.values(det.validation?.worksheets || {}).forEach((wsRes) => {
          Object.entries(wsRes.record_errors || {}).forEach(([k, v]) => {
            mergedErrs[k] = v;
          });
        });
        setServerErrors(mergedErrs);
        setStatusMessage({
          type: "err",
          text: det.validation?.batch_errors?.[0] || det.message || "Submission failed validation.",
        });
      } else {
        setStatusMessage({
          type: "err",
          text: e instanceof Error ? e.message : "Submission failed.",
        });
      }
    } finally {
      setBusy(false);
    }
  }

  const worksheets = formMeta?.template?.active_version?.worksheets || [];

  return (
    <PortalShell requiredRole="DEPARTMENT_USER">
      {() => (
        <div className="space-y-4">
          {!batchId && existingDrafts.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <FileEdit className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  You have <strong>{existingDrafts.length}</strong> saved draft or returned submission(s). Resume{" "}
                  <strong>{existingDrafts[0].batch_code}</strong> ({existingDrafts[0].record_count} record(s))?
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  to={`/department/form?batchId=${existingDrafts[0].id}`}
                  className="px-3 py-1.5 rounded bg-[#14532d] text-white font-medium hover:bg-green-950"
                >
                  Resume Latest Draft
                </Link>
                <Link
                  to="/department/submissions"
                  className="px-3 py-1.5 rounded border border-amber-400 bg-white text-amber-900 hover:bg-amber-100"
                >
                  View All
                </Link>
              </div>
            </div>
          )}

          <div className="bg-white border border-gray-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex-1">
              <div className="text-xs text-green-800 font-semibold">
                {formMeta?.department.name} • Template: {formMeta?.template.filename} (v
                {formMeta?.template.active_version?.version_number || 1})
              </div>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Submission batch title"
                className="mt-1 w-full max-w-xl text-sm font-medium border border-gray-300 rounded px-3 py-1.5"
              />
            </div>
          </div>

          {statusMessage && (
            <div
              className={`px-4 py-3 rounded-md text-xs flex items-center gap-2 border ${
                statusMessage.type === "ok"
                  ? "bg-green-50 border-green-200 text-green-900"
                  : "bg-red-50 border-red-200 text-red-900"
              }`}
            >
              {statusMessage.type === "ok" ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{statusMessage.text}</span>
            </div>
          )}

          {worksheets.length > 0 && (
            <DynamicDataEntry
              worksheets={worksheets}
              records={records}
              onChangeRecords={setRecords}
              initialMode={modeParam}
              serverRecordErrors={serverErrors}
              onSaveDraft={async () => {
                await persistDraft();
              }}
              onValidate={handleValidate}
              onSubmit={handleSubmit}
              busy={busy}
            />
          )}
        </div>
      )}
    </PortalShell>
  );
}
