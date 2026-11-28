/**
 * Applies Drizzle migrations to Neon (npm run db:migrate). Runs automatically before every Vercel build.
 * Skips quietly when DATABASE_URL isn't set, so a build never fails just because the database isn't connected yet.
 */
import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { migrate } from "drizzle-orm/neon-serverless/migrator";
import ws from "ws";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log("db:migrate: DATABASE_URL not set; skipping (the app will use in-memory storage).");
    return;
  }
  neonConfig.webSocketConstructor = ws;
  const pool = new Pool({ connectionString: url });
  try {
    await migrate(drizzle({ client: pool }), { migrationsFolder: "drizzle" });
    console.log("db:migrate: database is up to date.");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("db:migrate failed:", err);
  process.exit(1);
});
