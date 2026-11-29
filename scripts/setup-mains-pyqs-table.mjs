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

const connectionString = rawConnectionString.split("?")[0];

const client = new Client({
  connectionString,
  ssl: { rejectUnauthorized: false },
});

async function runMigration() {
  await client.connect();
  console.log("Connected to Supabase PostgreSQL database.");

  const sql = `
    CREATE TABLE IF NOT EXISTS public.mains_pyqs (
      id TEXT PRIMARY KEY,
      paper_code TEXT NOT NULL,
      optional_subject TEXT,
      optional_paper TEXT,
      year INTEGER,
      marks INTEGER,
      word_limit INTEGER,
      subject_area TEXT,
      syllabus_topic TEXT NOT NULL,
      sub_topic TEXT,
      question_text TEXT NOT NULL,
      normalized_hash TEXT NOT NULL UNIQUE,
      source_refs JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_mains_pyqs_paper_topic
      ON public.mains_pyqs (paper_code, optional_subject, syllabus_topic);

    CREATE INDEX IF NOT EXISTS idx_mains_pyqs_year
      ON public.mains_pyqs (year DESC);

    ALTER TABLE public.mains_pyqs ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS "Anyone can read mains_pyqs" ON public.mains_pyqs;
    CREATE POLICY "Anyone can read mains_pyqs"
      ON public.mains_pyqs FOR SELECT
      USING (true);
  `;

  await client.query(sql);
  console.log("Successfully set up public.mains_pyqs table with indexes and RLS!");
  await client.end();
}

runMigration().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
