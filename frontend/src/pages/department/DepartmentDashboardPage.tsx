import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FolderOpen,
  History,
  Send,
} from "lucide-react";
import { PortalShell } from "@/components/PortalShell";
import { apiFetch, downloadProtectedFile } from "@/lib/api";

interface DeptDashboardData {
  department: { id: number; code: string; name: string; chapter_ref: string };
  counts: {
    total_batches: number;
    total_records: number;
    draft_records: number;
    submitted_records: number;
    approved_records: number;
    correction_or_rejected_records: number;
    draft_batches: number;
    submitted_batches: number;
    approved_batches: number;
    correction_batches: number;
  };
  reporting_period: {
    id: number;
    code: string;
    name: string;
    fiscal_year: string;
    submission_deadline: string;
    is_locked: boolean;
  } | null;
  recent_activity: Array<{
    id: number;
    action: string;
    resource_type: string;
    resource_id: string | null;
    created_at: string | null;
  }>;
}

export default function DepartmentDashboardPage() {
  const [data, setData] = useState<DeptDashboardData | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<DeptDashboardData>("/department/dashboard")
      .then(setData)
      .catch((e) => setErr(e.message || "Failed to load dashboard."));
  }, []);

  async function handleDownload(mode: "approved" | "original_template") {
    try {
      await downloadProtectedFile(
        `/department/exports/my-data?mode=${mode}`,
        `${data?.department.code || "department"}_${mode}.xlsx`
      );
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : "Export failed");
    }
  }

  return (
    <PortalShell requiredRole="DEPARTMENT_USER">
      {() => (
        <div className="space-y-6">
          {err && (
            <div className="bg-red-50 border border-red-200 text-red-800 p-4 rounded-md text-sm">
              {err}
            </div>
          )}

          {data && (
            <>
              <div className="bg-white border border-gray-200 rounded-lg p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-green-800">
                    Chapter {data.department.chapter_ref} • {data.department.code}
                  </div>
                  <h1 className="text-xl font-bold text-[#14532d] mt-0.5">
                    {data.department.name}
                  </h1>
                  {data.reporting_period ? (
                    <p className="text-xs text-gray-600 mt-1">
                      Reporting Period: <strong>{data.reporting_period.name}</strong> (FY{" "}
                      {data.reporting_period.fiscal_year}) • Deadline:{" "}
                      <strong>
                        {new Date(data.reporting_period.submission_deadline).toLocaleDateString()}
                      </strong>
                    </p>
                  ) : (
                    <p className="text-xs text-amber-700 mt-1">No active reporting period configured.</p>
                  )}
                </div>

                <Link
                  to="/department/form"
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-md bg-[#14532d] hover:bg-green-950 text-white text-sm font-semibold shadow-sm"
                >
                  <FileSpreadsheet className="w-5 h-5" />
                  Open Assigned Data Entry Form
                </Link>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                <div className="bg-white border border-gray-200 rounded-lg p-4">
                  <div className="text-xs text-gray-500">Total Records</div>
                  <div className="text-2xl font-bold text-gray-900 mt-1">
                    {data.counts.total_records}
                  </div>
                  <div className="text-[11px] text-gray-500 mt-1">
                    Across {data.counts.total_batches} batch(es)
                  </div>
                </div>

                <div className="bg-white border border-gray-200 rounded-lg p-4">
                  <div className="text-xs text-gray-500 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-gray-500" /> Draft Records
                  </div>
                  <div className="text-2xl font-bold text-gray-800 mt-1">
                    {data.counts.draft_records}
                  </div>
                  <div className="text-[11px] text-gray-500 mt-1">
                    {data.counts.draft_batches} draft batch(es)
                  </div>
                </div>

                <div className="bg-white border border-gray-200 rounded-lg p-4">
                  <div className="text-xs text-blue-700 flex items-center gap-1">
                    <Send className="w-3.5 h-3.5" /> Submitted
                  </div>
                  <div className="text-2xl font-bold text-blue-900 mt-1">
                    {data.counts.submitted_records}
                  </div>
                  <div className="text-[11px] text-gray-500 mt-1">
                    {data.counts.submitted_batches} pending review
                  </div>
                </div>

                <div className="bg-white border border-green-200 bg-[#f0fdf4]/40 rounded-lg p-4">
                  <div className="text-xs text-green-800 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approved Records
                  </div>
                  <div className="text-2xl font-bold text-[#14532d] mt-1">
                    {data.counts.approved_records}
                  </div>
                  <div className="text-[11px] text-green-700 mt-1">
                    {data.counts.approved_batches} approved batch(es)
                  </div>
                </div>

                <div className="bg-white border border-orange-200 rounded-lg p-4">
                  <div className="text-xs text-orange-700 flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> Corrections / Rejected
                  </div>
                  <div className="text-2xl font-bold text-orange-900 mt-1">
                    {data.counts.correction_or_rejected_records}
                  </div>
                  <div className="text-[11px] text-orange-700 mt-1">
                    {data.counts.correction_batches} batch(es) need action
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <Link
                  to="/department/submissions"
                  className="bg-white border border-gray-200 hover:border-green-600 rounded-lg p-4 flex items-center gap-3"
                >
                  <FolderOpen className="w-5 h-5 text-[#14532d]" />
                  <div>
                    <div className="text-sm font-semibold text-gray-900">My Submissions</div>
                    <div className="text-xs text-gray-500">All historical &amp; active batches</div>
                  </div>
                </Link>

                <Link
                  to="/department/submissions?status=DRAFT"
                  className="bg-white border border-gray-200 hover:border-green-600 rounded-lg p-4 flex items-center gap-3"
                >
                  <Clock className="w-5 h-5 text-gray-700" />
                  <div>
                    <div className="text-sm font-semibold text-gray-900">Drafts</div>
                    <div className="text-xs text-gray-500">Resume saved drafts</div>
                  </div>
                </Link>

                <Link
                  to="/department/submissions?status=CORRECTION_REQUESTED"
                  className="bg-white border border-gray-200 hover:border-orange-500 rounded-lg p-4 flex items-center gap-3"
                >
                  <AlertTriangle className="w-5 h-5 text-orange-600" />
                  <div>
                    <div className="text-sm font-semibold text-gray-900">Corrections Required</div>
                    <div className="text-xs text-gray-500">Review Admin feedback &amp; resubmit</div>
                  </div>
                </Link>

                <Link
                  to="/department/submissions?status=APPROVED"
                  className="bg-white border border-gray-200 hover:border-green-600 rounded-lg p-4 flex items-center gap-3"
                >
                  <CheckCircle2 className="w-5 h-5 text-green-700" />
                  <div>
                    <div className="text-sm font-semibold text-gray-900">Approved Records</div>
                    <div className="text-xs text-gray-500">View locked approved submissions</div>
                  </div>
                </Link>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="bg-white border border-gray-200 rounded-lg p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-gray-900">
                    Download Departmental Approved Data
                  </h2>
                  <p className="text-xs text-gray-600">
                    Export only administrator-approved records in Excel format preserving your department&apos;s exact template structure.
                  </p>
                  <div className="flex flex-col gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleDownload("approved")}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md bg-[#166534] hover:bg-[#14532d] text-white text-xs font-medium"
                    >
                      <Download className="w-4 h-4" />
                      Download Approved Workbook (.xlsx)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownload("original_template")}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-xs font-medium"
                    >
                      <Download className="w-4 h-4" />
                      Download Original-Format Populated (.xlsx)
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-2 bg-white border border-gray-200 rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-gray-200 bg-gray-50 flex items-center gap-2">
                    <History className="w-4 h-4 text-gray-600" />
                    <h2 className="text-sm font-semibold text-gray-900">Recent Department Activity</h2>
                  </div>
                  <div className="divide-y divide-gray-100">
                    {data.recent_activity.length === 0 ? (
                      <div className="p-4 text-xs text-gray-500">No recent activity recorded yet.</div>
                    ) : (
                      data.recent_activity.map((act) => (
                        <div key={act.id} className="px-4 py-2.5 flex items-center justify-between text-xs">
                          <div>
                            <span className="font-medium text-gray-800">{act.action}</span>
                            <span className="text-gray-500 ml-2">
                              ({act.resource_type} #{act.resource_id || "-"})
                            </span>
                          </div>
                          <div className="text-gray-400">
                            {act.created_at ? new Date(act.created_at).toLocaleString() : ""}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </PortalShell>
  );
}
