import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PROJECT_ROOT = path.resolve(__dirname, "..", "..", "..");
dotenv.config({ path: path.join(PROJECT_ROOT, ".env") });

function resolveProjectPath(raw: string | undefined, fallbackRel: string): string {
  const val = (raw || "").trim() || fallbackRel;
  return path.isAbsolute(val) ? val : path.resolve(PROJECT_ROOT, val);
}

function normalizePgConnectionString(rawUrl: string | undefined): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith("sqlite")) {
    throw new Error("SQLite DATABASE_URL is not supported; PostgreSQL is required.");
  }
  // Support SQLAlchemy-style prefixes (postgresql+psycopg:// or postgresql+psycopg2://) from .env transparently
  return trimmed.replace(/^postgresql\+[a-z0-9_]+:\/\//i, "postgresql://");
}

function buildDatabaseUrl(): string {
  const direct = normalizePgConnectionString(process.env.DATABASE_URL);
  if (direct) return direct;

  const host = process.env.POSTGRES_HOST?.trim() || "localhost";
  const port = Number(process.env.POSTGRES_PORT || 5432);
  const db = process.env.POSTGRES_DB?.trim();
  const user = process.env.POSTGRES_USER?.trim();
  const password = process.env.POSTGRES_PASSWORD ?? "";

  if (!db || !user || !password) {
    throw new Error(
      "Database configuration missing: set DATABASE_URL or POSTGRES_DB/POSTGRES_USER/POSTGRES_PASSWORD in root .env"
    );
  }
  const u = new URL(`postgresql://${host}:${port}/${db}`);
  u.username = user;
  u.password = password;
  return u.toString();
}

const secretKey =
  process.env.SECRET_KEY?.trim() ||
  "dev-only-override-this-secret-key-in-env-at-least-32-chars";
if (secretKey.length < 24) {
  throw new Error("SECRET_KEY must be at least 24 characters long.");
}

const envOrigins = (process.env.BACKEND_CORS_ORIGINS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const defaultDevOrigins =
  (process.env.APP_ENV || "development").toLowerCase() === "production"
    ? []
    : [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
      ];

export const env = {
  appName: process.env.APP_NAME || "Nagaland Handbook 2026",
  appEnv: (process.env.APP_ENV || "development").toLowerCase(),
  port: Number(process.env.BACKEND_PORT || process.env.PORT || 8000),
  secretKey,
  sessionExpireMinutes: Number(process.env.SESSION_EXPIRE_MINUTES || 480),
  cookieName: "nhb_session",
  csrfCookieName: "nhb_csrf",
  databaseUrl: buildDatabaseUrl(),
  corsOrigins: Array.from(new Set([...envOrigins, ...defaultDevOrigins])),
  sourceDepartmentsDir: resolveProjectPath(
    process.env.SOURCE_DEPARTMENTS_DIR,
    "source_files/departments"
  ),
  sourceDocumentsDir: resolveProjectPath(
    process.env.SOURCE_DOCUMENTS_DIR,
    "source_files/documents"
  ),
  uploadsDir: resolveProjectPath(process.env.UPLOADS_DIR, "uploads"),
  exportsDir: resolveProjectPath(process.env.EXPORTS_DIR, "exports"),
  reportsDir: resolveProjectPath(process.env.REPORTS_DIR, "reports"),
  maxUploadSizeMb: Number(process.env.MAX_UPLOAD_SIZE_MB || 25),
  loginRateLimitMaxAttempts: Number(process.env.LOGIN_RATE_LIMIT_MAX_ATTEMPTS || 5),
  loginRateLimitWindowSeconds: Number(process.env.LOGIN_RATE_LIMIT_WINDOW_SECONDS || 300),
  initialSuperadminUsername: (process.env.INITIAL_SUPERADMIN_USERNAME || "").trim(),
  initialSuperadminEmail: (process.env.INITIAL_SUPERADMIN_EMAIL || "").trim(),
  initialSuperadminPassword: process.env.INITIAL_SUPERADMIN_PASSWORD || "",
};
