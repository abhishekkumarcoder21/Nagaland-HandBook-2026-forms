import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Building2, Lock, ShieldCheck, User } from "lucide-react";
import { ApiError, apiFetch, setStoredToken } from "@/lib/api";
import type { UserProfile } from "@/lib/types";

export default function LoginPage() {
  const navigate = useNavigate();
  const [loginTab, setLoginTab] = useState<"DEPARTMENT_USER" | "SUPER_ADMIN">("DEPARTMENT_USER");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ access_token: string; user: UserProfile }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      if (res.user.role !== loginTab) {
        setError(
          loginTab === "DEPARTMENT_USER"
            ? "This account is a Super Administrator. Switch to the Super Admin Login tab."
            : "This account is a Department User. Switch to the Department Login tab."
        );
        setStoredToken(null);
        try {
          await apiFetch("/auth/logout", { method: "POST" });
        } catch {
          // ignore
        }
        setLoading(false);
        return;
      }

      setStoredToken(res.access_token);
      if (res.user.must_reset_password) {
        navigate("/reset-password", { replace: true });
      } else if (res.user.role === "SUPER_ADMIN") {
        navigate("/admin", { replace: true });
      } else {
        navigate("/department", { replace: true });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Unable to reach authentication server.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col justify-center items-center bg-[#f8faf9] px-4 py-8">
      <div className="w-full max-w-md bg-white border border-gray-200 rounded-lg shadow-sm overflow-hidden">
        <div className="bg-[#14532d] text-white px-6 py-5 text-center">
          <div className="w-12 h-12 rounded-full bg-white/10 border border-white/20 flex items-center justify-center mx-auto mb-3">
            <ShieldCheck className="w-6 h-6 text-green-100" />
          </div>
          <h1 className="text-lg font-semibold tracking-wide">
            NAGALAND STATISTICAL HANDBOOK 2026
          </h1>
          <p className="text-xs text-green-200 mt-1">
            Directorate of Economics &amp; Statistics • Government of Nagaland
          </p>
        </div>

        <div className="grid grid-cols-2 border-b border-gray-200 bg-gray-50">
          <button
            type="button"
            onClick={() => {
              setLoginTab("DEPARTMENT_USER");
              setError(null);
            }}
            className={`py-3 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
              loginTab === "DEPARTMENT_USER"
                ? "border-[#14532d] text-[#14532d] bg-white"
                : "border-transparent text-gray-500 hover:text-gray-800"
            }`}
          >
            <Building2 className="w-4 h-4" />
            Department Login
          </button>
          <button
            type="button"
            onClick={() => {
              setLoginTab("SUPER_ADMIN");
              setError(null);
            }}
            className={`py-3 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
              loginTab === "SUPER_ADMIN"
                ? "border-[#14532d] text-[#14532d] bg-white"
                : "border-transparent text-gray-500 hover:text-gray-800"
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            Super Admin Login
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="text-center">
            <h2 className="text-base font-semibold text-gray-900">
              {loginTab === "DEPARTMENT_USER"
                ? "Departmental Data Submission Sign In"
                : "Central Administrator Sign In"}
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              {loginTab === "DEPARTMENT_USER"
                ? "Log in with your department account to fill your form, save drafts, and submit for approval."
                : "Manage departments, forms, submissions, approvals, and consolidated exports."}
            </p>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-800 text-xs px-3 py-2.5 rounded">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              {loginTab === "DEPARTMENT_USER" ? "Department Username" : "Administrator Username"}
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
              <input
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={
                  loginTab === "DEPARTMENT_USER"
                    ? "Enter assigned department username"
                    : "Enter superadmin username"
                }
                className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-green-700"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-green-700"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-md bg-[#14532d] hover:bg-green-950 text-white text-sm font-medium disabled:opacity-50"
          >
            {loading
              ? "Authenticating..."
              : loginTab === "DEPARTMENT_USER"
              ? "Sign In to Department Form"
              : "Sign In to Admin Console"}
          </button>

          <div className="pt-2 border-t border-gray-100 text-[11px] text-gray-500 text-center">
            Each department can only access its own assigned Excel form and records. All actions are audit-logged.
          </div>
        </form>
      </div>
    </div>
  );
}
