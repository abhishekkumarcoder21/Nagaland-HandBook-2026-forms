import React, { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Building2,
  CalendarClock,
  CheckSquare,
  ClipboardList,
  Download,
  FileSpreadsheet,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  Sliders,
  X,
} from "lucide-react";
import { apiFetch, setStoredToken } from "@/lib/api";
import type { UserProfile, UserRole } from "@/lib/types";

interface PortalShellProps {
  requiredRole?: UserRole;
  children: (user: UserProfile) => React.ReactNode;
}

export function PortalShell({ requiredRole, children }: PortalShellProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const pathname = location.pathname;
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<UserProfile>("/auth/me")
      .then((u) => {
        if (!active) return;
        if (requiredRole && u.role !== requiredRole) {
          navigate(u.role === "SUPER_ADMIN" ? "/admin" : "/department", { replace: true });
          return;
        }
        setUser(u);
      })
      .catch(() => {
        if (active) navigate("/login", { replace: true });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [requiredRole, navigate]);

  async function handleLogout() {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    setStoredToken(null);
    navigate("/login", { replace: true });
  }

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f8faf9] text-green-900">
        <div className="text-sm font-medium">Loading Nagaland Handbook 2026 Portal...</div>
      </div>
    );
  }

  const adminNav = [
    { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
    { href: "/admin/approvals", label: "Pending Approvals", icon: CheckSquare },
    { href: "/admin/departments", label: "Departments & Users", icon: Building2 },
    { href: "/admin/templates", label: "Template Configuration", icon: Sliders },
    { href: "/admin/periods", label: "Reporting Periods", icon: CalendarClock },
    { href: "/admin/exports", label: "Reporting & Exports", icon: Download },
    { href: "/admin/audit-logs", label: "Audit Logs", icon: History },
  ];

  const deptNav = [
    { href: "/department", label: "Department Dashboard", icon: LayoutDashboard },
    { href: "/department/form", label: "Data Entry Form", icon: FileSpreadsheet },
    { href: "/department/submissions", label: "My Submissions", icon: ClipboardList },
  ];

  const navItems = user.role === "SUPER_ADMIN" ? adminNav : deptNav;

  return (
    <div className="min-h-screen flex flex-col bg-[#f8faf9]">
      <header className="bg-[#14532d] text-white border-b border-green-950 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(!mobileOpen)}
              className="lg:hidden p-1.5 rounded hover:bg-green-800"
              aria-label="Toggle Menu"
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <div className="w-9 h-9 rounded-md bg-white/10 border border-white/20 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-green-100" />
            </div>
            <div>
              <div className="text-sm font-semibold tracking-wide leading-tight">
                NAGALAND STATISTICAL HANDBOOK 2026
              </div>
              <div className="text-[11px] text-green-200">
                Directorate of Economics &amp; Statistics • Government of Nagaland
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:block text-right">
              <div className="text-xs font-medium text-white">{user.full_name}</div>
              <div className="text-[11px] text-green-200">
                {user.role === "SUPER_ADMIN"
                  ? "Super Administrator"
                  : user.department_name || "Department User"}
              </div>
            </div>
            <Link
              to="/reset-password"
              title="Change Password"
              className="p-2 rounded bg-green-800/60 hover:bg-green-800 text-green-100"
            >
              <KeyRound className="w-4 h-4" />
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-green-800 hover:bg-green-700 text-xs font-medium border border-green-700"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1 max-w-7xl w-full mx-auto flex">
        <aside
          className={`${
            mobileOpen ? "block" : "hidden"
          } lg:block w-64 shrink-0 bg-white border-r border-gray-200 p-4`}
        >
          <div className="mb-3 px-2 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
            {user.role === "SUPER_ADMIN" ? "Central Administration" : "Department Workspace"}
          </div>
          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive =
                pathname === item.href ||
                (item.href !== "/admin" &&
                  item.href !== "/department" &&
                  pathname.startsWith(item.href));
              return (
                <Link
                  key={item.href}
                  to={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-[#dcfce7] text-[#14532d] border border-green-200"
                      : "text-gray-700 hover:bg-gray-100"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          {user.role === "DEPARTMENT_USER" && user.department_name && (
            <div className="mt-6 p-3 rounded-md bg-[#f0fdf4] border border-green-200 text-xs">
              <div className="font-semibold text-[#14532d]">Assigned Department</div>
              <div className="mt-1 text-gray-700">{user.department_name}</div>
              <div className="mt-1 text-[11px] text-gray-500">Code: {user.department_code}</div>
            </div>
          )}
        </aside>

        <main className="flex-1 min-w-0 p-4 sm:p-6">{children(user)}</main>
      </div>
    </div>
  );
}
