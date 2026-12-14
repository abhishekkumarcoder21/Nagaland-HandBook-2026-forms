import { useEffect, useState } from "react";
import { PortalShell } from "@/components/PortalShell";
import { apiFetch } from "@/lib/api";

interface AuditRow {
  id: number;
  username: string | null;
  role_name: string | null;
  department_id: number | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  ip_address: string | null;
  details_json: Record<string, unknown> | null;
  created_at: string | null;
}

export default function AdminAuditLogsPage() {
  const [logs, setLogs] = useState<AuditRow[]>([]);

  useEffect(() => {
    apiFetch<AuditRow[]>("/admin/audit-logs?limit=200").then(setLogs);
  }, []);

  return (
    <PortalShell requiredRole="SUPER_ADMIN">
      {() => (
        <div className="space-y-4">
          <div>
            <h1 className="text-xl font-bold text-[#14532d]">System Audit Logs</h1>
            <p className="text-xs text-gray-600 mt-0.5">
              Immutable trail of authentication, template changes, submissions, approvals, and exports.
            </p>
          </div>

          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs gov-table">
                <thead>
                  <tr>
                    <th className="px-4 py-2.5 text-left">Timestamp</th>
                    <th className="px-4 py-2.5 text-left">User</th>
                    <th className="px-4 py-2.5 text-left">Role</th>
                    <th className="px-4 py-2.5 text-left">Action</th>
                    <th className="px-4 py-2.5 text-left">Resource</th>
                    <th className="px-4 py-2.5 text-left">IP</th>
                    <th className="px-4 py-2.5 text-left">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {logs.map((lg) => (
                    <tr key={lg.id}>
                      <td className="px-4 py-2.5 whitespace-nowrap text-gray-500">
                        {lg.created_at ? new Date(lg.created_at).toLocaleString() : "-"}
                      </td>
                      <td className="px-4 py-2.5 font-medium">{lg.username || "-"}</td>
                      <td className="px-4 py-2.5">{lg.role_name || "-"}</td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-[#14532d]">{lg.action}</td>
                      <td className="px-4 py-2.5">
                        {lg.resource_type} #{lg.resource_id || "-"}
                      </td>
                      <td className="px-4 py-2.5 text-gray-500">{lg.ip_address || "-"}</td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-gray-600 max-w-xs truncate">
                        {lg.details_json ? JSON.stringify(lg.details_json) : "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </PortalShell>
  );
}
