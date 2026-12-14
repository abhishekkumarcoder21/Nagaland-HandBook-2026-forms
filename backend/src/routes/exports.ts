import { Router } from "express";
import path from "node:path";
import { pool } from "../db/pool.js";
import {
  requireAuth,
  requireDepartmentUser,
  requireSuperAdmin,
  writeAuditLog,
} from "../middleware/auth.js";
import {
  exportConsolidatedHandbook,
  exportDepartmentWorkbook,
  exportPendingSubmissions,
} from "../services/exportService.js";

const router = Router();
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

router.get(
  "/admin/exports/departments/:departmentId",
  requireAuth,
  requireSuperAdmin,
  async (req, res, next) => {
    try {
      const deptId = Number(req.params.departmentId);
      const mode = String(req.query.mode || "approved");
      if (!["approved", "history", "original_template"].includes(mode)) {
        res.status(400).json({ detail: "Invalid export mode." });
        return;
      }

      const outPath = await exportDepartmentWorkbook(
        deptId,
        mode as "approved" | "history" | "original_template"
      );
      await writeAuditLog(pool, {
        action: "ADMIN_EXPORT_DEPARTMENT",
        resourceType: "export",
        resourceId: path.basename(outPath),
        user: req.authUser!,
        departmentId: deptId,
        req,
        details: { mode },
      });
      res.setHeader("Content-Type", XLSX_MIME);
      res.download(outPath, path.basename(outPath));
    } catch (err) {
      if (err instanceof Error && (err.message.includes("not found") || err.message.includes("No "))) {
        res.status(400).json({ detail: err.message });
        return;
      }
      next(err);
    }
  }
);

router.get(
  "/admin/exports/consolidated",
  requireAuth,
  requireSuperAdmin,
  async (req, res, next) => {
    try {
      const outPath = await exportConsolidatedHandbook();
      await writeAuditLog(pool, {
        action: "ADMIN_EXPORT_CONSOLIDATED",
        resourceType: "export",
        resourceId: path.basename(outPath),
        user: req.authUser!,
        req,
      });
      res.setHeader("Content-Type", XLSX_MIME);
      res.download(outPath, path.basename(outPath));
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/admin/exports/pending",
  requireAuth,
  requireSuperAdmin,
  async (req, res, next) => {
    try {
      const outPath = await exportPendingSubmissions();
      await writeAuditLog(pool, {
        action: "ADMIN_EXPORT_PENDING",
        resourceType: "export",
        resourceId: path.basename(outPath),
        user: req.authUser!,
        req,
      });
      res.setHeader("Content-Type", XLSX_MIME);
      res.download(outPath, path.basename(outPath));
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/department/exports/my-data",
  requireAuth,
  requireDepartmentUser,
  async (req, res, next) => {
    try {
      const mode = String(req.query.mode || "approved");
      if (!["approved", "original_template", "history"].includes(mode)) {
        res.status(400).json({ detail: "Invalid export mode." });
        return;
      }
      const user = req.authUser!;
      const outPath = await exportDepartmentWorkbook(
        user.department_id!,
        mode as "approved" | "original_template" | "history"
      );
      await writeAuditLog(pool, {
        action: "DEPARTMENT_EXPORT_DATA",
        resourceType: "export",
        resourceId: path.basename(outPath),
        user,
        departmentId: user.department_id,
        req,
        details: { mode },
      });
      res.setHeader("Content-Type", XLSX_MIME);
      res.download(outPath, path.basename(outPath));
    } catch (err) {
      if (err instanceof Error && (err.message.includes("not found") || err.message.includes("No "))) {
        res.status(400).json({ detail: err.message });
        return;
      }
      next(err);
    }
  }
);

export default router;
