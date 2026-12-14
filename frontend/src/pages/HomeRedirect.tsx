import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { apiFetch } from "@/lib/api";
import type { UserProfile } from "@/lib/types";

export default function HomeRedirect() {
  const navigate = useNavigate();

  useEffect(() => {
    apiFetch<UserProfile>("/auth/me")
      .then((u) => {
        navigate(u.role === "SUPER_ADMIN" ? "/admin" : "/department", { replace: true });
      })
      .catch(() => {
        navigate("/login", { replace: true });
      });
  }, [navigate]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f8faf9] text-sm text-green-900">
      Redirecting to Nagaland Handbook 2026 Portal...
    </div>
  );
}
