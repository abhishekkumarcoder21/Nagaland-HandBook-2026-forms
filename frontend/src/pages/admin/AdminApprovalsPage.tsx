import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import { apiFetch } from "@/lib/api";

interface AdminSubmissionItem {
  id: number;
  batch_code: string;
  title: string;
  status: string;
  version_number: number;
  department_id: number;
  department_name: string;
  chapter_ref: string;
  reporting_period_name: string;
  record_count: number;
  submitted_at: string | null;
  approved_at: string | null;
  remarks: string | null;
}

export default function AdminApprovalsPage() {
  const [items, setItems] = useState<AdminSubmissionItem[]>([]);
  const [statusFilter, setStatusFilter] = useState("PENDING");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const qs =
      statusFilter && statusFilter !== "PENDING" && statusFilter !== "ALL"
        ? `?status_filter=${encodeURIComponent(statusFilter)}`
        : "";
    apiFetch<AdminSubmissionItem[]>(`/admin/submissions${qs}`)
      .then((list) => {
        if (statusFilter === "PENDING") {
          setItems(
            list.filter((b) =>
              ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"].includes(b.status)
            )
          );
        } else {
          setItems(list);
        }
      })
      .finally(() => setLoading(false));
  }, [statusFilter]);

  return (
    <PortalShell requiredRole="SUPER_ADMIN">
      {() => (
        <div className="space-y-4">
          <div>
            <h1 className="text-xl font-bold text-[#14532d]">Pending Approvals &amp; Submissions</h1>
            <p className="text-xs text-gray-600 mt-0.5">
              Inspect submitted departmental records against their original Excel templates and approve or request corrections.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              { key: "PENDING", label: "Pending Review" },
              { key: "ALL", label: "All Submissions" },
              { key: "SUBMITTED", label: "Submitted" },
              { key: "UNDER_REVIEW", label: "Under Review" },
              { key: "RESUBMITTED", label: "Resubmitted" },
              { key: "CORRECTION_REQUESTED", label: "Correction Requested" },
              { key: "APPROVED", label: "Approved" },
              { key: "REJECTED", label: "Rejected" },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`px-3 py-1.5 rounded text-xs font-medium border ${
                  statusFilter === tab.key
                    ? "bg-[#14532d] text-white border-[#14532d]"
                    : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs gov-table">
                <thead>
                  <tr>
                    <th className="px-4 py-3 text-left">Chapter</th>
                    <th className="px-4 py-3 text-left">Department</th>
                    <th className="px-4 py-3 text-left">Batch Code</th>
                    <th className="px-4 py-3 text-left">Version</th>
                    <th className="px-4 py-3 text-left">Records</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    <th className="px-4 py-3 text-left">Submitted</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-gray-500">
                        Loading submissions...
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-gray-500">
                        No submissions in this queue.
                      </td>
                    </tr>
                  ) : (
                    items.map((item) => (
                      <tr key={item.id} className="hover:bg-green-50/40">
                        <td className="px-4 py-3 font-semibold">{item.chapter_ref}</td>
                        <td className="px-4 py-3 font-medium text-gray-900">{item.department_name}</td>
                        <td className="px-4 py-3 font-mono text-[11px]">{item.batch_code}</td>
                        <td className="px-4 py-3">v{item.version_number}</td>
                        <td className="px-4 py-3">{item.record_count}</td>
                        <td className="px-4 py-3">
                          <StatusBadge status={item.status} />
                        </td>
                        <td className="px-4 py-3 text-gray-500">
                          {item.submitted_at ? new Date(item.submitted_at).toLocaleString() : "-"}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            to={`/admin/approvals/${item.id}`}
                            className="inline-flex items-center px-3 py-1 rounded bg-[#166534] text-white font-medium hover:bg-[#14532d]"
                          >
                            Inspect &amp; Review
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
