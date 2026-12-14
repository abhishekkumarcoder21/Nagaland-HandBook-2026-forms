import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Search } from "lucide-react";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiError, apiFetch } from "@/lib/api";

interface DeptRow {
  id: number;
  code: string;
  name: string;
  chapter_ref: string;
  is_active: boolean;
  users: Array<{ id: number; username: string; full_name: string; is_active: boolean }>;
  templates: Array<{ id: number; filename: string; mapping_confidence: string }>;
  submission_count: number;
  latest_status: string;
}

export default function AdminDepartmentsPage() {
  const [depts, setDepts] = useState<DeptRow[]>([]);
  const [query, setQuery] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [chapterRef, setChapterRef] = useState("");
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    const list = await apiFetch<DeptRow[]>("/admin/departments");
    setDepts(list);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await apiFetch("/admin/departments", {
        method: "POST",
        body: JSON.stringify({ code, name, chapter_ref: chapterRef }),
      });
      setCode("");
      setName("");
      setChapterRef("");
      setShowCreate(false);
      await load();
    } catch (ex) {
      setErr(ex instanceof ApiError ? ex.message : "Failed to create department.");
    }
  }

  const filtered = depts.filter(
    (d) =>
      d.name.toLowerCase().includes(query.toLowerCase()) ||
      d.code.toLowerCase().includes(query.toLowerCase()) ||
      d.chapter_ref.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <PortalShell requiredRole="SUPER_ADMIN">
      {() => (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-[#14532d]">
                Departments &amp; Nodal Accounts ({depts.length})
              </h1>
              <p className="text-xs text-gray-600 mt-0.5">
                Manage departmental records, login credentials, account activation, and assigned Excel templates.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCreate(!showCreate)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#14532d] hover:bg-green-950 text-white text-xs font-medium"
            >
              <Plus className="w-4 h-4" />
              Add Department
            </button>
          </div>

          {showCreate && (
            <form onSubmit={handleCreate} className="bg-white border border-gray-200 rounded-lg p-4 space-y-3">
              <div className="text-sm font-semibold text-gray-800">Create New Department</div>
              {err && <div className="text-xs text-red-700 bg-red-50 p-2 rounded">{err}</div>}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Code (e.g. DEPT_38_NEW)"
                  className="border border-gray-300 rounded px-3 py-1.5 text-xs"
                />
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Department Name"
                  className="border border-gray-300 rounded px-3 py-1.5 text-xs"
                />
                <input
                  required
                  value={chapterRef}
                  onChange={(e) => setChapterRef(e.target.value)}
                  placeholder="Chapter Ref (e.g. 38)"
                  className="border border-gray-300 rounded px-3 py-1.5 text-xs"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-1.5 rounded bg-[#166534] text-white text-xs font-medium"
              >
                Save Department
              </button>
            </form>
          )}

          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
              <div className="relative">
                <Search className="w-4 h-4 text-gray-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by chapter, name, or code..."
                  className="pl-8 pr-3 py-1.5 text-xs border border-gray-300 rounded-md w-72"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-xs gov-table">
                <thead>
                  <tr>
                    <th className="px-4 py-2.5 text-left">Chapter</th>
                    <th className="px-4 py-2.5 text-left">Department</th>
                    <th className="px-4 py-2.5 text-left">Assigned Template</th>
                    <th className="px-4 py-2.5 text-left">Department Users</th>
                    <th className="px-4 py-2.5 text-left">Status</th>
                    <th className="px-4 py-2.5 text-right">Manage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {filtered.map((d) => (
                    <tr key={d.id} className="hover:bg-green-50/40">
                      <td className="px-4 py-2.5 font-semibold">{d.chapter_ref}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-gray-900">{d.name}</div>
                        <div className="text-[11px] text-gray-500">{d.code}</div>
                      </td>
                      <td className="px-4 py-2.5 text-gray-700">
                        {d.templates.map((t) => t.filename).join(", ") || "Unassigned"}
                      </td>
                      <td className="px-4 py-2.5">
                        {d.users.length === 0 ? (
                          <span className="text-gray-400">No accounts</span>
                        ) : (
                          d.users.map((u) => (
                            <span
                              key={u.id}
                              className={`inline-block mr-1.5 px-2 py-0.5 rounded text-[11px] ${
                                u.is_active ? "bg-green-100 text-green-900" : "bg-red-100 text-red-800"
                              }`}
                            >
                              {u.username}
                            </span>
                          ))
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusBadge status={d.is_active ? d.latest_status : "INACTIVE"} />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Link
                          to={`/admin/departments/${d.id}`}
                          className="text-[#166534] font-semibold hover:underline"
                        >
                          Manage →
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
