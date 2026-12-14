import { env } from "../config/env.js";
import { pool, withTransaction } from "../db/pool.js";
import { ensureSchema } from "../db/migrate.js";
import { ensureSeedRolesAndPeriod } from "../services/excelIngestion.js";
import { hashPassword } from "../utils/security.js";

async function main() {
  const username = env.initialSuperadminUsername;
  const email = env.initialSuperadminEmail;
  const password = env.initialSuperadminPassword;

  if (!username || !password) {
    console.error(
      "ERROR: INITIAL_SUPERADMIN_USERNAME and INITIAL_SUPERADMIN_PASSWORD must be set in root .env."
    );
    process.exit(1);
  }
  if (password.includes("CHANGE_ME") || password.length < 10) {
    console.error(
      "ERROR: Please set a strong INITIAL_SUPERADMIN_PASSWORD (at least 10 chars, not placeholder)."
    );
    process.exit(1);
  }

  await ensureSchema();

  await withTransaction(async (client) => {
    await ensureSeedRolesAndPeriod(client);
    const roleRes = await client.query(`SELECT id FROM roles WHERE name = 'SUPER_ADMIN'`);
    const roleId = roleRes.rows[0].id as number;

    const existing = await client.query(`SELECT id FROM users WHERE username = $1`, [username]);
    if (existing.rows[0]) {
      console.log(`Super Admin user '${username}' already exists (id=${existing.rows[0].id}). No changes made.`);
      return;
    }

    const pwHash = await hashPassword(password);
    const ins = await client.query(
      `INSERT INTO users (username, email, full_name, password_hash, role_id, is_active, must_reset_password, failed_login_attempts)
       VALUES ($1, $2, 'Central Handbook Super Administrator', $3, $4, TRUE, FALSE, 0) RETURNING id`,
      [username, email || null, pwHash, roleId]
    );
    const uid = ins.rows[0].id as number;

    await client.query(
      `INSERT INTO audit_logs (user_id, username, role_name, action, resource_type, resource_id, details_json)
       VALUES ($1, $2, 'SUPER_ADMIN', 'BOOTSTRAP_SUPER_ADMIN', 'user', $3, $4)`,
      [uid, username, String(uid), JSON.stringify({ email })]
    );
    console.log(`Successfully bootstrapped Super Admin '${username}' (id=${uid}).`);
  });

  await pool.end();
}

main().catch((err) => {
  console.error("Bootstrap error:", err);
  process.exit(1);
});
