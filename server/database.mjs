// SQLite is used only by the offline development server and disposable tests.
// Both engines run the same parameterized statements and state transitions.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { attachDatabasePool } from "@vercel/functions/db-connections";
import { Pool as PgPool } from "pg";
import { Pool as NeonPool, neonConfig } from "@neondatabase/serverless";

// Keep interactive transactions on a single secure WebSocket to Neon.
neonConfig.pipelineConnect = false;

export function storage(target, file, ddl) {
  if (typeof target !== "string") return target;
  if (process.env.VERCEL) throw Error("PostgreSQL is required on Vercel.");
  mkdirSync(target, { recursive: true, mode: 0o700 });
  const conn = new DatabaseSync(resolve(target, file), { timeout: 3000 });
  conn.exec(ddl);
  const db = {
    prepare: (sql) => conn.prepare(sql),
    close: () => conn.close(),
    async transaction(key, fn) {
      conn.exec("BEGIN IMMEDIATE");
      try {
        const value = await fn(db);
        conn.exec("COMMIT");
        return value;
      } catch (error) {
        if (conn.isTransaction) conn.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return db;
}

function statements(client) {
  return {
    prepare(sql) {
      // SQL source is static. All dynamic values are bound separately.
      let i = 0;
      const text = sql.replaceAll("?", () => "$" + ++i);
      async function query(values) {
        const result = await client.query(text, values);
        // Convert timestamp columns and counts only, never arbitrary token quantities.
        for (const field of result.fields.filter((f) => f.dataTypeID === 20)) {
          for (const row of result.rows) {
            const value = row[field.name];
            if (value !== null) {
              const n = Number(value);
              if (!Number.isSafeInteger(n))
                throw Error("Integer outside safe range.");
              row[field.name] = n;
            }
          }
        }
        return result;
      }
      return {
        get: async (...v) => (await query(v)).rows[0],
        all: async (...v) => (await query(v)).rows,
        run: async (...v) => ({ changes: (await query(v)).rowCount }),
      };
    },
  };
}

export function postgres(connectionString, { serverless = false } = {}) {
  if (!connectionString) throw Error("Missing server-side DATABASE_URL.");
  const url = new URL(connectionString);
  if (!["postgresql:", "postgres:"].includes(url.protocol))
    throw Error("Expected PostgreSQL.");
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (!local) {
    for (const param of [
      "ssl",
      "sslrootcert",
      "sslcert",
      "sslkey",
      "uselibpqcompat",
      "host",
      "hostaddr",
      "options",
    ])
      url.searchParams.delete(param);
    url.searchParams.set("sslmode", "verify-full");
  }
  const Pool = url.hostname.endsWith(".neon.tech") ? NeonPool : PgPool;
  const pool = new Pool({
    connectionString: url.href,
    max: 4,
    idleTimeoutMillis: 5000,
    connectionTimeoutMillis: 8000,
    allowExitOnIdle: true,
    enableChannelBinding: !local,
    application_name: "mintshade",
  });
  if (serverless) attachDatabasePool(pool);
  pool.on("error", () => console.error("Database connection interrupted."));
  return {
    pool,
    close: () => pool.end(),
    async transaction(key, fn) {
      const client = await pool.connect();
      let damaged = false;
      try {
        await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
        await client.query(
          "SET LOCAL search_path TO pg_catalog, mintshade; SET LOCAL statement_timeout='10s'; SET LOCAL lock_timeout='5s'",
        );
        // This also serializes requests for rows which do not exist yet. Recheck
        // team membership after acquiring the workspace lock to respect revocation.
        let scope = key;
        if (key.startsWith("member:")) {
          const { rows } = await client.query(
            "SELECT scope FROM access WHERE credential=$1",
            [key.slice(7)],
          );
          if (rows.length) scope = "workspace:" + rows[0].scope;
        }
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
          [scope],
        );
        const result = await fn(statements(client));
        await client.query("COMMIT");
        return result;
      } catch (e) {
        try {
          await client.query("ROLLBACK");
        } catch {
          damaged = true;
        }
        throw e;
      } finally {
        client.release(damaged);
      }
    },
  };
}
