import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { PortalShell } from "@/components/PortalShell";
import { ApiError, apiFetch } from "@/lib/api";

export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  return (
    <PortalShell>
      {(user) => {
        async function handleSubmit(e: React.FormEvent) {
          e.preventDefault();
          setError(null);
          setMsg(null);
          if (newPassword !== confirmPassword) {
            setError("New passwords do not match.");
            return;
          }
          setLoading(true);
          try {
            await apiFetch("/auth/change-password", {
              method: "POST",
              body: JSON.stringify({
                current_password: currentPassword,
                new_password: newPassword,
              }),
            });
            setMsg("Password updated successfully. Redirecting to dashboard...");
            setTimeout(() => {
              navigate(user.role === "SUPER_ADMIN" ? "/admin" : "/department", { replace: true });
            }, 1000);
          } catch (err) {
            setError(err instanceof ApiError ? err.message : "Failed to update password.");
          } finally {
            setLoading(false);
          }
        }

        return (
          <div className="max-w-md mx-auto bg-white border border-gray-200 rounded-lg p-6 space-y-4">
            <div>
              <h1 className="text-lg font-semibold text-[#14532d]">Change Password</h1>
              <p className="text-xs text-gray-600 mt-1">
                {user.must_reset_password
                  ? "You must update your initial password before continuing."
                  : "Update your account password securely."}
              </p>
            </div>
            {error && (
              <div className="bg-red-50 border border-red-200 text-red-800 text-xs p-3 rounded">
                {error}
              </div>
            )}
            {msg && (
              <div className="bg-green-50 border border-green-200 text-green-800 text-xs p-3 rounded">
                {msg}
              </div>
            )}
            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Current Password
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  New Password (min 8 chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-md"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2 rounded-md bg-[#14532d] hover:bg-green-950 text-white text-sm font-medium"
              >
                {loading ? "Updating..." : "Update Password"}
              </button>
            </form>
          </div>
        );
      }}
    </PortalShell>
  );
}
