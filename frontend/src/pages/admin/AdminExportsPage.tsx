import { useEffect, useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import { PortalShell } from "@/components/PortalShell";
import { apiFetch, downloadProtectedFile } from "@/lib/api";

interface DeptOption {
  id: number;
  code: string;
  name: string;
  chapter_ref: string;
}

export default function AdminExportsPage() {
  const [depts, setDepts] = useState<DeptOption[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<DeptOption[]>("/admin/departments").then(setDepts);
  }, []);

  async function runDownload(path: string, filename: string) {
    setBusy(true);
    try {
      await downloadProtectedFile(path, filename);
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : "Export failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PortalShell requiredRole="SUPER_ADMIN">
      {() => (
        <div className="space-y-6">
          <div>
            <h1 className="text-xl font-bold text-[#14532d]">Reporting &amp; Excel Exports</h1>
            <p className="text-xs text-gray-600 mt-0.5">
              Generate consolidated approved handbook workbooks and department-wise Excel files preserving original template structures.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white border border-green-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center gap-2 text-[#14532d] font-semibold text-sm">
                <FileSpreadsheet className="w-5 h-5" />
                Consolidated Handbook 2026 (Approved Only)
              </div>
              <p className="text-xs text-gray-600">
                Creates one multi-sheet workbook with a department-wise Submission Summary sheet plus separate sheets for each department&apos;s approved records.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runDownload(
                    "/admin/exports/consolidated",
                    "Nagaland_Handbook_2026_Consolidated_Approved.xlsx"
                  )
                }
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#14532d] hover:bg-green-950 text-white text-xs font-medium"
              >
                <Download className="w-4 h-4" />
                Download Consolidated Approved Workbook
              </button>
            </div>

            <div className="bg-white border border-gray-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center gap-2 text-gray-900 font-semibold text-sm">
                <FileSpreadsheet className="w-5 h-5 text-amber-700" />
                Pending &amp; Returned Submissions Report
              </div>
              <p className="text-xs text-gray-600">
                Download an administrative status report of all submitted, under-review, resubmitted, and correction-requested batches.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runDownload("/admin/exports/pending", "Pending_Submissions_Report.xlsx")
                }
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-xs font-medium"
              >
                <Download className="w-4 h-4" />
                Download Pending Report
              </button>
            </div>
          </div>

          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 text-sm font-semibold text-gray-900">
              Individual Department Exports
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs gov-table">
                <thead>
                  <tr>
                    <th className="px-4 py-2.5 text-left">Chapter</th>
                    <th className="px-4 py-2.5 text-left">Department</th>
                    <th className="px-4 py-2.5 text-right">Downloads</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {depts.map((d) => (
                    <tr key={d.id}>
                      <td className="px-4 py-2.5 font-semibold">{d.chapter_ref}</td>
                      <td className="px-4 py-2.5 font-medium text-gray-900">{d.name}</td>
                      <td className="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            runDownload(
                              `/admin/exports/departments/${d.id}?mode=approved`,
                              `${d.code}_approved.xlsx`
                            )
                          }
                          className="px-2.5 py-1 rounded bg-green-50 border border-green-300 text-green-900 hover:bg-green-100"
                        >
                          Approved
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            runDownload(
                              `/admin/exports/departments/${d.id}?mode=original_template`,
                              `${d.code}_original_format.xlsx`
                            )
                          }
                          className="px-2.5 py-1 rounded border border-gray-300 hover:bg-gray-50"
                        >
                          Original Format
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            runDownload(
                              `/admin/exports/departments/${d.id}?mode=history`,
                              `${d.code}_full_history.xlsx`
                            )
                          }
                          className="px-2.5 py-1 rounded border border-gray-300 hover:bg-gray-50"
                        >
                          Full History
                        </button>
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
