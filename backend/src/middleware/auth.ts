import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";
import { pool, type Queryable } from "../db/pool.js";
import { decodeAccessToken } from "../utils/security.js";

export interface AuthUser {
  id: number;
  username: string;
  email: string | null;
  full_name: string;
  role: "SUPER_ADMIN" | "DEPARTMENT_USER";
  is_active: boolean;
  must_reset_password: boolean;
  department_id: number | null;
  department_code: string | null;
  department_name: string | null;
  department_chapter_ref: string | null;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}

export async function writeAuditLog(
  db: Queryable,
  params: {
    action: string;
    resourceType: string;
    resourceId?: string | null;
    user?: AuthUser | { id?: number | null; username?: string | null; role?: string | null } | null;
    departmentId?: number | null;
    req?: Request;
    details?: Record<string, unknown> | null;
  }
): Promise<void> {
  const ip = params.req ? params.req.ip || params.req.socket?.remoteAddress || null : null;
  const ua = params.req ? String(params.req.headers["user-agent"] || "").slice(0, 500) : null;
  await db.query(
    `INSERT INTO audit_logs (user_id, username, role_name, department_id, action, resource_type, resource_id, ip_address, user_agent, details_json)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      params.user?.id ?? null,
      params.user?.username ?? null,
      params.user?.role ?? null,
      params.departmentId ?? null,
      params.action,
      params.resourceType,
      params.resourceId ?? null,
      ip,
      ua,
      params.details ? JSON.stringify(params.details) : null,
    ]
  );
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    let token: string | undefined;
    let authViaCookie = false;

    if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
      token = authHeader.slice(7).trim();
    } else if (req.cookies?.[env.cookieName]) {
      token = String(req.cookies[env.cookieName]);
      authViaCookie = true;
    }

    if (!token) {
      res.status(401).json({ detail: "Authentication required." });
      return;
    }

    if (authViaCookie && ["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
      const csrfCookie = req.cookies?.[env.csrfCookieName];
      const csrfHeader = req.headers["x-csrf-token"];
      if (!csrfCookie || !csrfHeader || csrfCookie !== csrfHeader) {
        res.status(403).json({ detail: "CSRF token validation failed." });
        return;
      }
    }

    let payload;
    try {
      payload = decodeAccessToken(token);
    } catch {
      res.status(401).json({ detail: "Invalid or expired session token." });
      return;
    }

    const userId = Number(payload.sub);
    const { rows } = await pool.query(
      `SELECT u.id, u.username, u.email, u.full_name, u.is_active, u.must_reset_password,
              r.name AS role_name,
              d.id AS dept_id, d.code AS dept_code, d.name AS dept_name,
              d.chapter_ref AS dept_chapter, d.is_active AS dept_active,
              da.is_active AS acct_active
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN department_accounts da ON da.user_id = u.id
       LEFT JOIN departments d ON d.id = da.department_id
       WHERE u.id = $1`,
      [userId]
    );

    const row = rows[0];
    if (!row || !row.is_active) {
      res.status(401).json({ detail: "User account is inactive or does not exist." });
      return;
    }

    const hasActiveDept = Boolean(row.dept_id && row.acct_active && row.dept_active);
    req.authUser = {
      id: row.id,
      username: row.username,
      email: row.email,
      full_name: row.full_name,
      role: row.role_name,
      is_active: row.is_active,
      must_reset_password: row.must_reset_password,
      department_id: hasActiveDept ? row.dept_id : null,
      department_code: hasActiveDept ? row.dept_code : null,
      department_name: hasActiveDept ? row.dept_name : null,
      department_chapter_ref: hasActiveDept ? row.dept_chapter : null,
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requireSuperAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!req.authUser || req.authUser.role !== "SUPER_ADMIN") {
    res.status(403).json({ detail: "Super Administrator privileges required." });
    return;
  }
  next();
}

export function requireDepartmentUser(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!req.authUser || req.authUser.role !== "DEPARTMENT_USER") {
    res.status(403).json({ detail: "Department user privileges required." });
    return;
  }
  if (!req.authUser.department_id) {
    res.status(403).json({
      detail: "Department account is inactive or not assigned to an active department.",
    });
    return;
  }
  next();
}
