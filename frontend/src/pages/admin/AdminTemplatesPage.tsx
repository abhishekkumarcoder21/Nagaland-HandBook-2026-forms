import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import { PortalShell } from "@/components/PortalShell";
import { apiFetch } from "@/lib/api";

interface TemplateListRow {
  id: number;
  filename: string;
  department_id: number | null;
  department_name: string | null;
  chapter_ref: string | null;
  mapping_confidence: string;
  is_departmental_template: boolean;
  latest_version: number;
}

export default function AdminTemplatesPage() {
  const [items, setItems] = useState<TemplateListRow[]>([]);
  const [q, setQ] = useState("");

  useEffect(() => {
    apiFetch<TemplateListRow[]>("/templates").then(setItems);
  }, []);

  const filtered = items.filter(
    (t) =>
      t.filename.toLowerCase().includes(q.toLowerCase()) ||
      (t.department_name || "").toLowerCase().includes(q.toLowerCase())
  );

  return (
    <PortalShell requiredRole="SUPER_ADMIN">
      {() => (
        <div className="space-y-4">
          <div>
            <h1 className="text-xl font-bold text-[#14532d]">
              Excel Templates &amp; Form Configurations ({items.length})
            </h1>
            <p className="text-xs text-gray-600 mt-0.5">
              Review detected columns, configure field types, validation rules, labels, sections, and publish template versions.
            </p>
          </div>

          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-200 bg-gray-50">
              <div className="relative">
                <Search className="w-4 h-4 text-gray-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Filter templates or departments..."
                  className="pl-8 pr-3 py-1.5 text-xs border border-gray-300 rounded-md w-72"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs gov-table">
                <thead>
                  <tr>
                    <th className="px-4 py-2.5 text-left">Chapter</th>
                    <th className="px-4 py-2.5 text-left">Source Workbook</th>
                    <th className="px-4 py-2.5 text-left">Mapped Department</th>
                    <th className="px-4 py-2.5 text-left">Confidence</th>
                    <th className="px-4 py-2.5 text-left">Version</th>
                    <th className="px-4 py-2.5 text-right">Configure</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {filtered.map((t) => (
                    <tr key={t.id} className="hover:bg-green-50/40">
                      <td className="px-4 py-2.5 font-semibold">{t.chapter_ref || "META"}</td>
                      <td className="px-4 py-2.5 font-mono text-[11px]">{t.filename}</td>
                      <td className="px-4 py-2.5">{t.department_name || "Reference / Unassigned"}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                            t.mapping_confidence === "HIGH" || t.mapping_confidence === "ADMIN_CONFIRMED"
                              ? "bg-green-100 text-green-900"
                              : t.mapping_confidence === "MEDIUM"
                              ? "bg-amber-100 text-amber-900"
                              : "bg-red-100 text-red-900"
                          }`}
                        >
                          {t.mapping_confidence}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">v{t.latest_version}</td>
                      <td className="px-4 py-2.5 text-right">
                        <Link
                          to={`/admin/templates/${t.id}`}
                          className="text-[#166534] font-semibold hover:underline"
                        >
                          Configure &amp; Preview →
                        </Link>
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
