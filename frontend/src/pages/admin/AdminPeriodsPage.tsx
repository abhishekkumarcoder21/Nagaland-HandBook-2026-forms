import React, { useEffect, useState } from "react";
import { Lock, Plus, Unlock } from "lucide-react";
import { PortalShell } from "@/components/PortalShell";
import { ApiError, apiFetch } from "@/lib/api";

interface PeriodRow {
  id: number;
  code: string;
  name: string;
  fiscal_year: string;
  start_date: string;
  end_date: string;
  submission_deadline: string;
  is_active: boolean;
  is_locked: boolean;
}

export default function AdminPeriodsPage() {
  const [periods, setPeriods] = useState<PeriodRow[]>([]);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [fy, setFy] = useState("2025-26");
  const [startDate, setStartDate] = useState("2026-04-01");
  const [endDate, setEndDate] = useState("2026-12-31");
  const [deadline, setDeadline] = useState("2026-12-31T23:59");
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    setPeriods(await apiFetch<PeriodRow[]>("/admin/periods"));
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await apiFetch("/admin/periods", {
        method: "POST",
        body: JSON.stringify({
          code,
          name,
          fiscal_year: fy,
          start_date: startDate,
          end_date: endDate,
          submission_deadline: new Date(deadline).toISOString(),
          is_active: true,
          is_locked: false,
        }),
      });
      setCode("");
      setName("");
      await load();
    } catch (ex) {
      setErr(ex instanceof ApiError ? ex.message : "Failed to create reporting period.");
    }
  }

  async function toggleLock(id: number) {
    await apiFetch(`/admin/periods/${id}/toggle-lock`, { method: "POST" });
    await load();
  }

  return (
    <PortalShell requiredRole="SUPER_ADMIN">
      {() => (
        <div className="space-y-6">
          <div>
            <h1 className="text-xl font-bold text-[#14532d]">Reporting Periods &amp; Deadlines</h1>
            <p className="text-xs text-gray-600 mt-0.5">
              Configure annual statistical handbook collection cycles and enforce submission deadlines.
            </p>
          </div>

          <form onSubmit={handleCreate} className="bg-white border border-gray-200 rounded-lg p-4 space-y-3">
            <div className="text-sm font-semibold text-gray-800 flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-[#166534]" /> Add Reporting Period
            </div>
            {err && <div className="text-xs text-red-700 bg-red-50 p-2 rounded">{err}</div>}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input required value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code (e.g. NHB-2027)" className="border border-gray-300 rounded px-3 py-1.5 text-xs" />
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Period Name" className="border border-gray-300 rounded px-3 py-1.5 text-xs" />
              <input required value={fy} onChange={(e) => setFy(e.target.value)} placeholder="Fiscal Year" className="border border-gray-300 rounded px-3 py-1.5 text-xs" />
              <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className="border border-gray-300 rounded px-3 py-1.5 text-xs" />
              <input type="date" required value={endDate} onChange={(e) => setEndDate(e.target.value)} className="border border-gray-300 rounded px-3 py-1.5 text-xs" />
              <input type="datetime-local" required value={deadline} onChange={(e) => setDeadline(e.target.value)} className="border border-gray-300 rounded px-3 py-1.5 text-xs" />
            </div>
            <button type="submit" className="px-4 py-1.5 rounded bg-[#14532d] text-white text-xs font-medium">
              Create Period
            </button>
          </form>

          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
            <table className="min-w-full text-xs gov-table">
              <thead>
                <tr>
                  <th className="px-4 py-2.5 text-left">Code</th>
                  <th className="px-4 py-2.5 text-left">Name</th>
                  <th className="px-4 py-2.5 text-left">FY</th>
                  <th className="px-4 py-2.5 text-left">Deadline</th>
                  <th className="px-4 py-2.5 text-left">Lock Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {periods.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2.5 font-mono">{p.code}</td>
                    <td className="px-4 py-2.5 font-medium">{p.name}</td>
                    <td className="px-4 py-2.5">{p.fiscal_year}</td>
                    <td className="px-4 py-2.5">{new Date(p.submission_deadline).toLocaleString()}</td>
                    <td className="px-4 py-2.5">{p.is_locked ? "Locked" : "Open"}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => toggleLock(p.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-gray-300 hover:bg-gray-50"
                      >
                        {p.is_locked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                        {p.is_locked ? "Unlock" : "Lock"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </PortalShell>
  );
}
