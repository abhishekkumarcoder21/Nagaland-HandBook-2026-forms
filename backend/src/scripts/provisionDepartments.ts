import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { env } from "../config/env.js";
import { pool, withTransaction } from "../db/pool.js";
import { ensureSeedRolesAndPeriod } from "../services/excelIngestion.js";
import { hashPassword } from "../utils/security.js";

function makeUsername(deptCode: string): string {
  return deptCode.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
}

async function main() {
  fs.mkdirSync(env.reportsDir, { recursive: true });
  const outCsv = path.join(env.reportsDir, "initial_department_credentials.csv");
  const createdRows: string[][] = [];
  let skipped = 0;

  await withTransaction(async (client) => {
    await ensureSeedRolesAndPeriod(client);
    const roleRes = await client.query(`SELECT id FROM roles WHERE name = 'DEPARTMENT_USER'`);
    const deptRoleId = roleRes.rows[0].id as number;

    const depts = await client.query(
      `SELECT d.id, d.code, d.name, d.chapter_ref,
              (SELECT COUNT(*)::int FROM department_accounts da WHERE da.department_id = d.id) AS acct_cnt
       FROM departments d WHERE d.is_active = TRUE ORDER BY d.chapter_ref, d.name`
    );

    for (const dept of depts.rows) {
      if (dept.acct_cnt > 0) {
        skipped += 1;
        continue;
      }
      const base = makeUsername(dept.code);
      let uname = base;
      let suffix = 2;
      while ((await client.query(`SELECT 1 FROM users WHERE username = $1`, [uname])).rows.length > 0) {
        uname = `${base}_${suffix}`;
        suffix += 1;
      }

      const rawPassword = `Nhb26!${crypto.randomBytes(6).toString("base64url")}`;
      const pwHash = await hashPassword(rawPassword);
      const uRes = await client.query(
        `INSERT INTO users (username, full_name, password_hash, role_id, is_active, must_reset_password, failed_login_attempts)
         VALUES ($1, $2, $3, $4, TRUE, TRUE, 0) RETURNING id`,
        [uname, `Nodal Officer — ${dept.name}`.slice(0, 200), pwHash, deptRoleId]
      );
      const uid = uRes.rows[0].id as number;

      await client.query(
        `INSERT INTO department_accounts (department_id, user_id, is_primary, is_active) VALUES ($1, $2, TRUE, TRUE)`,
        [dept.id, uid]
      );
      await client.query(
        `INSERT INTO audit_logs (username, role_name, department_id, action, resource_type, resource_id, details_json)
         VALUES ('SYSTEM_PROVISION', 'SUPER_ADMIN', $1, 'PROVISION_DEPARTMENT_ACCOUNT', 'user', $2, $3)`,
        [dept.id, String(uid), JSON.stringify({ username: uname, department_code: dept.code })]
      );
      createdRows.push([dept.chapter_ref, dept.code, dept.name, uname, rawPassword]);
    }
  });

  if (createdRows.length > 0) {
    const csvLines = [
      ["Chapter", "Department Code", "Department Name", "Username", "Initial Password (Must Reset on First Login)"],
      ...createdRows,
    ]
      .map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\r\n");
    fs.writeFileSync(outCsv, "\uFEFF" + csvLines, "utf8");
    console.log(`Created ${createdRows.length} department accounts. Skipped ${skipped}. Saved to ${outCsv}`);
  } else {
    console.log(`All ${skipped} active departments already have accounts.`);
  }

  await pool.end();
}

main().catch((err) => {
  console.error("Provision error:", err);
  process.exit(1);
});
