import { Client } from "pg";
import fs from "fs";
import path from "path";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvLocal();

const rawConnectionString =
  process.env.POSTGRES_URL_NON_POOLING ||
  process.env.POSTGRES_PRISMA_URL ||
  process.env.POSTGRES_URL;

if (!rawConnectionString) {
  console.error("No Postgres connection string found in .env.local");
  process.exit(1);
}

const client = new Client({
  connectionString: rawConnectionString.split("?")[0],
  ssl: { rejectUnauthorized: false },
});

async function runCleanup() {
  await client.connect();
  console.log("Connected to Supabase PostgreSQL database.");
  await client.query(`
    ALTER TABLE public.profiles
      DROP COLUMN IF EXISTS custom_syllabus,
      DROP COLUMN IF EXISTS vocab_cards,
      DROP COLUMN IF EXISTS mains_sessions;
  `);
  console.log("Dropped legacy JSONB columns from public.profiles.");
  await client.end();
}

runCleanup().catch((err) => {
  console.error("Cleanup failed:", err);
  process.exit(1);
});
