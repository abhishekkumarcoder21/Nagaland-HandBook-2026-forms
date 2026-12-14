import crypto from "node:crypto";
import argon2 from "argon2";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

export interface JwtPayloadData {
  sub: string;
  username: string;
  role: "SUPER_ADMIN" | "DEPARTMENT_USER";
  department_id: number | null;
  jti: string;
}

export async function hashPassword(plainPassword: string): Promise<string> {
  if (plainPassword.length < 8) {
    throw new Error("Password must be at least 8 characters long.");
  }
  return argon2.hash(plainPassword, {
    type: argon2.argon2id,
    timeCost: 2,
    memoryCost: 65536,
    parallelism: 2,
  });
}

export async function verifyPassword(
  plainPassword: string,
  passwordHash: string
): Promise<boolean> {
  try {
    return await argon2.verify(passwordHash, plainPassword);
  } catch {
    return false;
  }
}

export function createAccessToken(
  userId: number,
  username: string,
  role: "SUPER_ADMIN" | "DEPARTMENT_USER",
  departmentId: number | null = null,
  expiresMinutes?: number
): { token: string; expiresAt: Date } {
  const expMins = expiresMinutes || env.sessionExpireMinutes;
  const expiresAt = new Date(Date.now() + expMins * 60_000);
  const payload: JwtPayloadData = {
    sub: String(userId),
    username,
    role,
    department_id: departmentId,
    jti: crypto.randomBytes(12).toString("hex"),
  };
  const token = jwt.sign(payload, env.secretKey, {
    algorithm: "HS256",
    expiresIn: expMins * 60,
  });
  return { token, expiresAt };
}

export function decodeAccessToken(token: string): JwtPayloadData {
  return jwt.verify(token, env.secretKey, {
    algorithms: ["HS256"],
  }) as JwtPayloadData;
}

export function generateCsrfToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}

class LoginRateLimiter {
  private attempts = new Map<string, number[]>();

  private prune(key: string, windowSeconds: number, nowMs: number): number[] {
    const cutoff = nowMs - windowSeconds * 1000;
    const list = (this.attempts.get(key) || []).filter((t) => t > cutoff);
    this.attempts.set(key, list);
    return list;
  }

  isBlocked(
    key: string,
    maxAttempts: number,
    windowSeconds: number
  ): { blocked: boolean; retryAfter: number } {
    const nowMs = Date.now();
    const list = this.prune(key, windowSeconds, nowMs);
    if (list.length >= maxAttempts) {
      const retryAfter = Math.max(
        1,
        Math.ceil((windowSeconds * 1000 - (nowMs - list[0])) / 1000)
      );
      return { blocked: true, retryAfter };
    }
    return { blocked: false, retryAfter: 0 };
  }

  recordFailure(key: string, windowSeconds: number): void {
    const nowMs = Date.now();
    const list = this.prune(key, windowSeconds, nowMs);
    list.push(nowMs);
    this.attempts.set(key, list);
  }

  reset(key: string): void {
    this.attempts.delete(key);
  }
}

export const loginRateLimiter = new LoginRateLimiter();
