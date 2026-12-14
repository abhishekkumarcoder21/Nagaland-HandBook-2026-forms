import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import { apiFetch } from "@/lib/api";

interface SubmissionSummary {
  id: number;
  batch_code: string;
  title: string;
  status: string;
  version_number: number;
  reporting_period_name: string | null;
  record_count: number;
  submitted_at: string | null;
  approved_at: string | null;
  remarks: string | null;
  updated_at: string | null;
}

export default function DepartmentSubmissionsPage() {
  const [params] = useSearchParams();
  const initialStatus = params.get("status") || "";
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [items, setItems] = useState<SubmissionSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const qs = statusFilter ? `?status_filter=${encodeURIComponent(statusFilter)}` : "";
    apiFetch<SubmissionSummary[]>(`/department/my-submissions${qs}`)
      .then(setItems)
      .finally(() => setLoading(false));
  }, [statusFilter]);

  return (
    <PortalShell requiredRole="DEPARTMENT_USER">
      {() => (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-bold text-[#14532d]">My Departmental Submissions</h1>
              <p className="text-xs text-gray-600">
                Track drafts, pending reviews, correction requests, and approved records.
              </p>
            </div>
            <Link
              to="/department/form"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#14532d] hover:bg-green-950 text-white text-xs font-medium"
            >
              <Plus className="w-4 h-4" />
              New Submission Draft
            </Link>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {["", "DRAFT", "SUBMITTED", "UNDER_REVIEW", "CORRECTION_REQUESTED", "RESUBMITTED", "APPROVED", "REJECTED"].map(
              (st) => (
                <button
                  key={st || "ALL"}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded text-xs font-medium border ${
                    statusFilter === st
                      ? "bg-[#14532d] text-white border-[#14532d]"
                      : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
                  }`}
                >
                  {st || "All"}
                </button>
              )
            )}
          </div>

          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs gov-table">
                <thead>
                  <tr>
                    <th className="px-4 py-3 text-left">Batch Code</th>
                    <th className="px-4 py-3 text-left">Title</th>
                    <th className="px-4 py-3 text-left">Version</th>
                    <th className="px-4 py-3 text-left">Records</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    <th className="px-4 py-3 text-left">Updated</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-gray-500">
                        Loading submissions...
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-gray-500">
                        No submissions found.
                      </td>
                    </tr>
                  ) : (
                    items.map((item) => (
                      <tr key={item.id} className="hover:bg-green-50/40">
                        <td className="px-4 py-3 font-mono text-[11px]">{item.batch_code}</td>
                        <td className="px-4 py-3 font-medium text-gray-900">
                          {item.title}
                          {item.remarks && (
                            <div className="text-[11px] text-orange-700 mt-0.5">Note: {item.remarks}</div>
                          )}
                        </td>
                        <td className="px-4 py-3">v{item.version_number}</td>
                        <td className="px-4 py-3">{item.record_count}</td>
                        <td className="px-4 py-3">
                          <StatusBadge status={item.status} />
                        </td>
                        <td className="px-4 py-3 text-gray-500">
                          {item.updated_at ? new Date(item.updated_at).toLocaleString() : "-"}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            to={`/department/submissions/${item.id}`}
                            className="text-[#166534] font-medium hover:underline"
                          >
                            {item.status === "DRAFT" || item.status === "CORRECTION_REQUESTED" || item.status === "REJECTED"
                              ? "Open / Edit"
                              : "View Details"}
                          </Link>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </PortalShell>
  );
}
