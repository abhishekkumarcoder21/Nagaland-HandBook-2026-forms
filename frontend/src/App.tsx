import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import HomeRedirect from "./pages/HomeRedirect";
import LoginPage from "./pages/LoginPage";
import ResetPasswordPage from "./pages/ResetPasswordPage";
import DepartmentDashboardPage from "./pages/department/DepartmentDashboardPage";
import DepartmentFormPage from "./pages/department/DepartmentFormPage";
import DepartmentSubmissionsPage from "./pages/department/DepartmentSubmissionsPage";
import DepartmentSubmissionDetailPage from "./pages/department/DepartmentSubmissionDetailPage";
import AdminDashboardPage from "./pages/admin/AdminDashboardPage";
import AdminApprovalsPage from "./pages/admin/AdminApprovalsPage";
import AdminSubmissionReviewPage from "./pages/admin/AdminSubmissionReviewPage";
import AdminDepartmentsPage from "./pages/admin/AdminDepartmentsPage";
import AdminDepartmentDetailPage from "./pages/admin/AdminDepartmentDetailPage";
import AdminTemplatesPage from "./pages/admin/AdminTemplatesPage";
import AdminTemplateConfigurePage from "./pages/admin/AdminTemplateConfigurePage";
import AdminPeriodsPage from "./pages/admin/AdminPeriodsPage";
import AdminExportsPage from "./pages/admin/AdminExportsPage";
import AdminAuditLogsPage from "./pages/admin/AdminAuditLogsPage";

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />

        <Route path="/department" element={<DepartmentDashboardPage />} />
        <Route path="/department/form" element={<DepartmentFormPage />} />
        <Route path="/department/submissions" element={<DepartmentSubmissionsPage />} />
        <Route path="/department/submissions/:id" element={<DepartmentSubmissionDetailPage />} />

        <Route path="/admin" element={<AdminDashboardPage />} />
        <Route path="/admin/approvals" element={<AdminApprovalsPage />} />
        <Route path="/admin/approvals/:id" element={<AdminSubmissionReviewPage />} />
        <Route path="/admin/departments" element={<AdminDepartmentsPage />} />
        <Route path="/admin/departments/:id" element={<AdminDepartmentDetailPage />} />
        <Route path="/admin/templates" element={<AdminTemplatesPage />} />
        <Route path="/admin/templates/:id" element={<AdminTemplateConfigurePage />} />
        <Route path="/admin/periods" element={<AdminPeriodsPage />} />
        <Route path="/admin/exports" element={<AdminExportsPage />} />
        <Route path="/admin/audit-logs" element={<AdminAuditLogsPage />} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
