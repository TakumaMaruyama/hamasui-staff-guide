import nextEnv from "@next/env";
import { Pool } from "pg";
import { accessConfig, databaseUrl } from "../src/lib/access/config.mjs";
import { schema } from "../src/lib/access/schema.mjs";

let pool;
try {
  nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV === "development");
  const starting = process.argv.includes("--startup");
  pool = new Pool({ connectionString: starting ? accessConfig().database : databaseUrl(), connectionTimeoutMillis: 8000,
    statement_timeout: 15000, max: 1 });
  // A single simple-query batch runs in an implicit transaction in PostgreSQL.
  await pool.query(schema);
  await pool.query(`
    SELECT id, display_name, active FROM guide_staff LIMIT 0;
    SELECT id, staff_id, device_name, token_hash, expires_at, used_at, revoked_at FROM guide_invites LIMIT 0;
    SELECT id, invite_id, token_hash, last_seen, expires_at, revoked_at FROM guide_devices LIMIT 0;
    SELECT token_hash, expires_at FROM guide_admin_sessions LIMIT 0;
    SELECT bucket, source, attempts FROM guide_login_limits LIMIT 0;`);
  const check = await pool.query("SELECT version FROM guide_access_version WHERE version = 1");
  if (!check.rowCount) throw new Error("Invalid access schema");
  console.log("Staff access tables ready.");
} catch {
  console.error("Staff access setup failed. Check the deployment configuration and database permissions.");
  process.exitCode = 1;
} finally {
  await pool?.end();
}
