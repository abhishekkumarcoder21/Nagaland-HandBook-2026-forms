import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Download, KeyRound, Power, UserPlus } from "lucide-react";
import { PortalShell } from "@/components/PortalShell";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiError, apiFetch, downloadProtectedFile } from "@/lib/api";

interface DeptDetail {
  id: number;
  code: string;
  name: string;
  chapter_ref: string;
  description: string | null;
  is_active: boolean;
  users: Array<{
    id: number;
    username: string;
    full_name: string;
    email: string | null;
    is_active: boolean;
    last_login_at: string | null;
  }>;
  templates: Array<{
    id: number;
    filename: string;
    mapping_confidence: string;
    is_active: boolean;
  }>;
  submissions: Array<{
    id: number;
    batch_code: string;
    title: string;
    status: string;
    version_number: number;
    record_count: number;
    submitted_at: string | null;
    approved_at: string | null;
    remarks: string | null;
  }>;
}

interface TemplateOption {
  id: number;
  filename: string;
  department_name: string | null;
}

export default function AdminDepartmentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [dept, setDept] = useState<DeptDetail | null>(null);
  const [allTemplates, setAllTemplates] = useState<TemplateOption[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function load() {
    const [d, tmpls] = await Promise.all([
      apiFetch<DeptDetail>(`/admin/departments/${id}`),
      apiFetch<TemplateOption[]>("/templates"),
    ]);
    setDept(d);
    setAllTemplates(tmpls);
    if (d.templates[0]) setSelectedTemplateId(String(d.templates[0].id));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch(`/admin/departments/${id}/users`, {
        method: "POST",
        body: JSON.stringify({
          username,
          full_name: fullName,
          email: email || null,
          password,
          must_reset_password: true,
        }),
      });
      setUsername("");
      setFullName("");
      setEmail("");
      setPassword("");
      setMsg({ type: "ok", text: "Department user account created." });
      await load();
    } catch (ex) {
      setMsg({ type: "err", text: ex instanceof ApiError ? ex.message : "Failed to create user." });
    }
  }

  async function handleToggleUser(uid: number) {
    await apiFetch(`/admin/users/${uid}/toggle-active`, { method: "POST" });
    await load();
  }

  async function handleResetPassword(uid: number, uname: string) {
    const np = window.prompt(`Enter temporary password (min 8 chars) for '${uname}':`);
    if (!np || np.length < 8) return;
    await apiFetch(`/admin/users/${uid}/reset-password`, {
      method: "POST",
      body: JSON.stringify({ new_password: np, must_reset_password: true }),
    });
    setMsg({ type: "ok", text: `Temporary password set for ${uname}.` });
  }

  async function handleToggleDept() {
    await apiFetch(`/admin/departments/${id}/toggle-active`, { method: "POST" });
    await load();
  }

  async function handleAssignTemplate() {
    if (!selectedTemplateId) return;
    await apiFetch(`/admin/departments/${id}/assign-template`, {
      method: "POST",
      body: JSON.stringify({ template_id: Number(selectedTemplateId) }),
    });
    setMsg({ type: "ok", text: "Template assigned to department." });
    await load();
  }

  return (
    <PortalShell requiredRole="SUPER_ADMIN">
      {() => (
        <div className="space-y-6">
          {dept && (
            <>
              <div className="bg-white border border-gray-200 rounded-lg p-5 flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold text-green-800">
                    Chapter {dept.chapter_ref} • {dept.code}
                  </div>
                  <h1 className="text-xl font-bold text-[#14532d] mt-0.5">{dept.name}</h1>
                  {dept.description && <p className="text-xs text-gray-600 mt-1">{dept.description}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleToggleDept}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium border ${
                      dept.is_active
                        ? "border-red-300 bg-red-50 text-red-800 hover:bg-red-100"
                        : "border-green-300 bg-green-50 text-green-900 hover:bg-green-100"
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" />
                    {dept.is_active ? "Deactivate Department" : "Activate Department"}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadProtectedFile(
                        `/admin/exports/departments/${dept.id}?mode=approved`,
                        `${dept.code}_approved.xlsx`
                      ).catch((e) => alert(e.message))
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#166534] text-white text-xs font-medium"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Approved Excel
                  </button>
                </div>
              </div>

              {msg && (
                <div
                  className={`px-4 py-2.5 rounded text-xs border ${
                    msg.type === "ok"
                      ? "bg-green-50 border-green-200 text-green-900"
                      : "bg-red-50 border-red-200 text-red-900"
                  }`}
                >
                  {msg.text}
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-gray-200 rounded-lg p-5 space-y-4">
                  <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                    <UserPlus className="w-4 h-4 text-[#166534]" />
                    Departmental Login Accounts
                  </h2>
                  <div className="divide-y divide-gray-100 border border-gray-200 rounded">
                    {dept.users.length === 0 ? (
                      <div className="p-3 text-xs text-gray-500">No departmental accounts created yet.</div>
                    ) : (
                      dept.users.map((u) => (
                        <div key={u.id} className="p-3 flex items-center justify-between text-xs gap-2">
                          <div>
                            <div className="font-semibold text-gray-900">
                              {u.username}{" "}
                              <StatusBadge status={u.is_active ? "ACTIVE" : "INACTIVE"} />
                            </div>
                            <div className="text-gray-500">{u.full_name}</div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleResetPassword(u.id, u.username)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-gray-300 hover:bg-gray-50"
                            >
                              <KeyRound className="w-3 h-3" /> Reset PW
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleUser(u.id)}
                              className="px-2 py-1 rounded border border-gray-300 hover:bg-gray-50"
                            >
                              {u.is_active ? "Deactivate" : "Activate"}
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <form onSubmit={handleCreateUser} className="pt-2 border-t border-gray-100 space-y-2.5">
                    <div className="text-xs font-semibold text-gray-700">Create Departmental Account</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="Username (e.g. dept_agri)"
                        className="border border-gray-300 rounded px-3 py-1.5 text-xs"
                      />
                      <input
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Officer / Account Name"
                        className="border border-gray-300 rounded px-3 py-1.5 text-xs"
                      />
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="Official Email (optional)"
                        className="border border-gray-300 rounded px-3 py-1.5 text-xs"
                      />
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Initial Password (min 8 chars)"
                        className="border border-gray-300 rounded px-3 py-1.5 text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-4 py-1.5 rounded bg-[#14532d] text-white text-xs font-medium"
                    >
                      Create Account
                    </button>
                  </form>
                </div>

                <div className="bg-white border border-gray-200 rounded-lg p-5 space-y-4">
                  <h2 className="text-sm font-semibold text-gray-900">Assigned Excel Template</h2>
                  {dept.templates.map((t) => (
                    <div key={t.id} className="p-3 bg-[#f0fdf4] border border-green-200 rounded flex items-center justify-between text-xs">
                      <div>
                        <div className="font-semibold text-[#14532d]">{t.filename}</div>
                        <div className="text-gray-600 mt-0.5">Confidence: {t.mapping_confidence}</div>
                      </div>
                      <Link
                        to={`/admin/templates/${t.id}`}
                        className="px-3 py-1.5 rounded bg-white border border-green-600 text-[#14532d] font-medium hover:bg-green-50"
                      >
                        Configure Form
                      </Link>
                    </div>
                  ))}
                  <div className="pt-2 border-t border-gray-100 space-y-2">
                    <label className="block text-xs font-medium text-gray-700">
                      Assign / Reassign Source Template
                    </label>
                    <div className="flex gap-2">
                      <select
                        value={selectedTemplateId}
                        onChange={(e) => setSelectedTemplateId(e.target.value)}
                        className="flex-1 border border-gray-300 rounded px-3 py-1.5 text-xs"
                      >
                        <option value="">-- Select Template --</option>
                        {allTemplates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.filename}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleAssignTemplate}
                        className="px-3 py-1.5 rounded bg-[#166534] text-white text-xs font-medium"
                      >
                        Assign
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
                <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 text-sm font-semibold text-gray-900">
                  Department Submission History
                </div>
                <table className="min-w-full text-xs gov-table">
                  <thead>
                    <tr>
                      <th className="px-4 py-2.5 text-left">Batch Code</th>
                      <th className="px-4 py-2.5 text-left">Version</th>
                      <th className="px-4 py-2.5 text-left">Records</th>
                      <th className="px-4 py-2.5 text-left">Status</th>
                      <th className="px-4 py-2.5 text-left">Submitted</th>
                      <th className="px-4 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {dept.submissions.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-4 text-center text-gray-500">
                          No submissions yet.
                        </td>
                      </tr>
                    ) : (
                      dept.submissions.map((s) => (
                        <tr key={s.id}>
                          <td className="px-4 py-2.5 font-mono">{s.batch_code}</td>
                          <td className="px-4 py-2.5">v{s.version_number}</td>
                          <td className="px-4 py-2.5">{s.record_count}</td>
                          <td className="px-4 py-2.5">
                            <StatusBadge status={s.status} />
                          </td>
                          <td className="px-4 py-2.5">
                            {s.submitted_at ? new Date(s.submitted_at).toLocaleString() : "-"}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <Link to={`/admin/approvals/${s.id}`} className="text-[#166534] font-medium hover:underline">
                              Inspect
                            </Link>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </PortalShell>
  );
}
