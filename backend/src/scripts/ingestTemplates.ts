import { ensureSchema } from "../db/migrate.js";
import { pool } from "../db/pool.js";
import { ingestAllSourceTemplates } from "../services/excelIngestion.js";

async function main() {
  await ensureSchema();
  const stats = await ingestAllSourceTemplates();
  console.log("Excel Template Ingestion Complete:", stats);
  await pool.end();
}

main().catch((err) => {
  console.error("Ingestion error:", err);
  process.exit(1);
});
