import { Router } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { pool } from "../db/pool.js";
import { requireAuth, writeAuditLog } from "../middleware/auth.js";
import {
  createAccessToken,
  generateCsrfToken,
  hashPassword,
  loginRateLimiter,
  verifyPassword,
} from "../utils/security.js";

const router = Router();

const loginSchema = z.object({
  username: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(200),
});

const changePasswordSchema = z.object({
  current_password: z.string().min(1),
  new_password: z.string().min(8).max(200),
});

router.post("/login", async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ detail: "Username and password are required." });
      return;
    }

    const { username, password } = parsed.data;
    const clientIp = req.ip || "unknown";
    const rateKey = `${clientIp}:${username.toLowerCase()}`;
    const limit = loginRateLimiter.isBlocked(
      rateKey,
      env.loginRateLimitMaxAttempts,
      env.loginRateLimitWindowSeconds
    );
    if (limit.blocked) {
      await writeAuditLog(pool, {
        action: "LOGIN_RATE_LIMITED",
        resourceType: "auth",
        resourceId: username,
        req,
        details: { retry_after_seconds: limit.retryAfter },
      });
      res.status(429).json({
        detail: `Too many failed login attempts. Try again in ${limit.retryAfter} seconds.`,
      });
      return;
    }

    const { rows } = await pool.query(
      `SELECT u.*, r.name AS role_name,
              d.id AS dept_id, d.code AS dept_code, d.name AS dept_name, d.is_active AS dept_active,
              da.is_active AS acct_active
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN department_accounts da ON da.user_id = u.id
       LEFT JOIN departments d ON d.id = da.department_id
       WHERE u.username = $1`,
      [username]
    );
    const user = rows[0];

    if (!user || !(await verifyPassword(password, user.password_hash))) {
      loginRateLimiter.recordFailure(rateKey, env.loginRateLimitWindowSeconds);
      if (user) {
        await pool.query(
          `UPDATE users SET failed_login_attempts = failed_login_attempts + 1 WHERE id = $1`,
          [user.id]
        );
      }
      await writeAuditLog(pool, {
        action: "LOGIN_FAILED",
        resourceType: "auth",
        resourceId: username,
        user: user ? { id: user.id, username: user.username, role: user.role_name } : null,
        departmentId: user?.dept_id ?? null,
        req,
      });
      res.status(401).json({ detail: "Invalid username or password." });
      return;
    }

    if (!user.is_active) {
      res.status(403).json({ detail: "This account has been deactivated." });
      return;
    }

    if (user.role_name === "DEPARTMENT_USER") {
      if (!user.dept_id || !user.acct_active || !user.dept_active) {
        res.status(403).json({
          detail: "Department account is inactive. Contact the Super Administrator.",
        });
        return;
      }
    }

    loginRateLimiter.reset(rateKey);
    await pool.query(
      `UPDATE users SET failed_login_attempts = 0, last_login_at = NOW() WHERE id = $1`,
      [user.id]
    );

    const hasActiveDept = Boolean(user.dept_id && user.acct_active && user.dept_active);
    const deptId = hasActiveDept ? (user.dept_id as number) : null;
    const { token, expiresAt } = createAccessToken(
      user.id,
      user.username,
      user.role_name,
      deptId
    );
    const csrfToken = generateCsrfToken();
    const isProd = env.appEnv === "production";

    res.cookie(env.cookieName, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd,
      maxAge: env.sessionExpireMinutes * 60_000,
      path: "/",
    });
    res.cookie(env.csrfCookieName, csrfToken, {
      httpOnly: false,
      sameSite: "lax",
      secure: isProd,
      maxAge: env.sessionExpireMinutes * 60_000,
      path: "/",
    });

    await writeAuditLog(pool, {
      action: "LOGIN_SUCCESS",
      resourceType: "auth",
      resourceId: String(user.id),
      user: { id: user.id, username: user.username, role: user.role_name },
      departmentId: deptId,
      req,
    });

    res.json({
      access_token: token,
      token_type: "bearer",
      expires_at: expiresAt.toISOString(),
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        full_name: user.full_name,
        role: user.role_name,
        is_active: user.is_active,
        must_reset_password: user.must_reset_password,
        department_id: deptId,
        department_code: hasActiveDept ? user.dept_code : null,
        department_name: hasActiveDept ? user.dept_name : null,
        csrf_token: csrfToken,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post("/logout", requireAuth, async (req, res, next) => {
  try {
    const user = req.authUser!;
    await writeAuditLog(pool, {
      action: "LOGOUT",
      resourceType: "auth",
      resourceId: String(user.id),
      user,
      departmentId: user.department_id,
      req,
    });
    res.clearCookie(env.cookieName, { path: "/" });
    res.clearCookie(env.csrfCookieName, { path: "/" });
    res.json({ message: "Logged out successfully." });
  } catch (err) {
    next(err);
  }
});

router.get("/me", requireAuth, (req, res) => {
  const user = req.authUser!;
  const csrf = req.cookies?.[env.csrfCookieName] || null;
  res.json({
    id: user.id,
    username: user.username,
    email: user.email,
    full_name: user.full_name,
    role: user.role,
    is_active: user.is_active,
    must_reset_password: user.must_reset_password,
    department_id: user.department_id,
    department_code: user.department_code,
    department_name: user.department_name,
    csrf_token: csrf,
  });
});

router.post("/change-password", requireAuth, async (req, res, next) => {
  try {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ detail: "Current password and new password (min 8 chars) are required." });
      return;
    }
    const { current_password, new_password } = parsed.data;
    const user = req.authUser!;

    const { rows } = await pool.query(`SELECT password_hash FROM users WHERE id = $1`, [user.id]);
    if (!rows[0] || !(await verifyPassword(current_password, rows[0].password_hash))) {
      res.status(400).json({ detail: "Current password is incorrect." });
      return;
    }
    if (current_password === new_password) {
      res.status(400).json({ detail: "New password must be different from the current password." });
      return;
    }

    const nextHash = await hashPassword(new_password);
    await pool.query(
      `UPDATE users SET password_hash = $1, must_reset_password = FALSE, updated_at = NOW() WHERE id = $2`,
      [nextHash, user.id]
    );
    await writeAuditLog(pool, {
      action: "PASSWORD_CHANGED",
      resourceType: "user",
      resourceId: String(user.id),
      user,
      departmentId: user.department_id,
      req,
    });
    res.json({ message: "Password updated successfully." });
  } catch (err) {
    next(err);
  }
});

export default router;
