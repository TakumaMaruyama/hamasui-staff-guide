import { Pool } from "pg";
import { accessConfig } from "./config.mjs";

let pool: Pool | undefined;

export function database() {
  const { database } = accessConfig();
  if (!pool) {
    pool = new Pool({ connectionString: database, max: 5, connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 15000, statement_timeout: 8000, idle_in_transaction_session_timeout: 10000 });
    pool.on("error", () => console.error("Staff access database unavailable."));
  }
  return pool;
}
