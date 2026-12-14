import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import { apiFetch } from "@/lib/api";

interface AdminDashboardData {
  stats: {
    total_departments: number;
    active_departmental_accounts: number;
    departments_with_submissions: number;
    departments_yet_to_submit: number;
    pending_approvals: number;
    approved_submissions: number;
    correction_requests: number;
  };
  department_table: Array<{
    id: number;
    code: string;
    name: string;
    chapter_ref: string;
    is_active: boolean;
    account_status: string;
    submission_status: string;
    last_submitted: string | null;
    template_filename: string | null;
    template_id: number | null;
  }>;
  recent_activity: Array<{
    id: number;
    batch_code: string;
    department_id: number;
    department_name: string;
    status: string;
    record_count: number;
    updated_at: string | null;
  }>;
}

export default function AdminDashboardPage() {
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    apiFetch<AdminDashboardData>("/admin/dashboard").then(setData);
  }, []);

  const filteredDepts =
    data?.department_table.filter(
      (d) =>
        d.name.toLowerCase().includes(query.toLowerCase()) ||
        d.chapter_ref.toLowerCase().includes(query.toLowerCase()) ||
        d.code.toLowerCase().includes(query.toLowerCase())
    ) || [];

  return (
    <PortalShell requiredRole="SUPER_ADMIN">
      {() => (
        <div className="space-y-6">
          <div>
            <h1 className="text-xl font-bold text-[#14532d]">
              Central Administration Dashboard
            </h1>
            <p className="text-xs text-gray-600 mt-0.5">
              Nagaland Statistical Handbook 2026 — Departmental Data Collection &amp; Approval Overview
            </p>
          </div>

          {data && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                {[
                  { label: "Total Departments", val: data.stats.total_departments, cls: "text-gray-900" },
                  { label: "Active Accounts", val: data.stats.active_departmental_accounts, cls: "text-green-800" },
                  { label: "Submitted Depts", val: data.stats.departments_with_submissions, cls: "text-blue-800" },
                  { label: "Yet to Submit", val: data.stats.departments_yet_to_submit, cls: "text-gray-600" },
                  { label: "Pending Approvals", val: data.stats.pending_approvals, cls: "text-amber-700" },
                  { label: "Approved Batches", val: data.stats.approved_submissions, cls: "text-green-900" },
                  { label: "Corrections", val: data.stats.correction_requests, cls: "text-orange-700" },
                ].map((c) => (
                  <div key={c.label} className="bg-white border border-gray-200 rounded-lg p-3.5">
                    <div className="text-[11px] text-gray-500 font-medium">{c.label}</div>
                    <div className={`text-2xl font-bold mt-1 ${c.cls}`}>{c.val}</div>
                  </div>
                ))}
              </div>

              <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-200 bg-gray-50 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold text-gray-900">
                    Departmental Status Overview ({filteredDepts.length})
                  </h2>
                  <div className="relative">
                    <Search className="w-4 h-4 text-gray-400 absolute left-2.5 top-2" />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Filter departments..."
                      className="pl-8 pr-3 py-1.5 text-xs border border-gray-300 rounded-md w-60"
                    />
                  </div>
                </div>
                <div className="overflow-x-auto max-h-[440px]">
                  <table className="min-w-full text-xs gov-table">
                    <thead className="sticky top-0">
                      <tr>
                        <th className="px-4 py-2.5 text-left">Chapter</th>
                        <th className="px-4 py-2.5 text-left">Department</th>
                        <th className="px-4 py-2.5 text-left">Account Status</th>
                        <th className="px-4 py-2.5 text-left">Submission Status</th>
                        <th className="px-4 py-2.5 text-left">Last Submitted</th>
                        <th className="px-4 py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {filteredDepts.map((d) => (
                        <tr key={d.id} className="hover:bg-green-50/40">
                          <td className="px-4 py-2.5 font-semibold text-gray-700">{d.chapter_ref}</td>
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-gray-900">{d.name}</div>
                            <div className="text-[11px] text-gray-500">{d.template_filename || "No template"}</div>
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge status={d.is_active ? d.account_status : "INACTIVE"} />
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge status={d.submission_status} />
                          </td>
                          <td className="px-4 py-2.5 text-gray-500">
                            {d.last_submitted ? new Date(d.last_submitted).toLocaleString() : "-"}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2">
                            <Link
                              to={`/admin/departments/${d.id}`}
                              className="text-[#166534] font-medium hover:underline"
                            >
                              Open
                            </Link>
                            {d.template_id && (
                              <Link
                                to={`/admin/templates/${d.template_id}`}
                                className="text-gray-600 hover:underline"
                              >
                                Template
                              </Link>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-gray-900">Recent Submission Activity</h2>
                  <Link to="/admin/approvals" className="text-xs text-[#166534] font-medium hover:underline">
                    View All Approvals →
                  </Link>
                </div>
                <div className="divide-y divide-gray-100">
                  {data.recent_activity.length === 0 ? (
                    <div className="p-4 text-xs text-gray-500">No departmental submissions yet.</div>
                  ) : (
                    data.recent_activity.map((b) => (
                      <div key={b.id} className="px-4 py-2.5 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-semibold text-gray-900">{b.department_name}</span>
                          <span className="text-gray-500 ml-2 font-mono">{b.batch_code}</span>
                          <span className="text-gray-500 ml-2">({b.record_count} records)</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <StatusBadge status={b.status} />
                          <Link
                            to={`/admin/approvals/${b.id}`}
                            className="text-[#166534] font-medium hover:underline"
                          >
                            Review
                          </Link>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </PortalShell>
  );
}
