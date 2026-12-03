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

async function runMigration() {
  await client.connect();
  console.log("Connected to Supabase PostgreSQL database.");

  const sql = `
    -- 1. Normalized Syllabus Topics
    CREATE TABLE IF NOT EXISTS public.syllabus_topics (
      user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      parent_id TEXT,
      title TEXT NOT NULL,
      due_date TEXT,
      completed BOOLEAN NOT NULL DEFAULT false,
      sort_order INTEGER NOT NULL DEFAULT 0,
      topic_key TEXT,
      depth INTEGER NOT NULL DEFAULT 0,
      kind TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_syllabus_topics_user_order
      ON public.syllabus_topics (user_id, sort_order);

    -- 2. Normalized Vocab Cards
    CREATE TABLE IF NOT EXISTS public.vocab_cards (
      user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      word TEXT NOT NULL,
      mastered BOOLEAN NOT NULL DEFAULT false,
      date_added TEXT,
      payload JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_vocab_cards_user_updated
      ON public.vocab_cards (user_id, updated_at DESC);

    -- 3. Normalized Mains Sessions + Attempts
    CREATE TABLE IF NOT EXISTS public.mains_sessions (
      user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      paper_type TEXT NOT NULL,
      optional_subject TEXT,
      title TEXT NOT NULL,
      question TEXT,
      max_marks NUMERIC,
      is_custom_title BOOLEAN DEFAULT false,
      payload JSONB,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_mains_sessions_user_updated
      ON public.mains_sessions (user_id, updated_at DESC);

    ALTER TABLE public.mains_sessions
      ADD COLUMN IF NOT EXISTS question TEXT,
      ADD COLUMN IF NOT EXISTS max_marks NUMERIC,
      ADD COLUMN IF NOT EXISTS is_custom_title BOOLEAN DEFAULT false,
      ADD COLUMN IF NOT EXISTS payload JSONB;

    CREATE TABLE IF NOT EXISTS public.mains_attempts (
      user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      attempt_number INTEGER NOT NULL DEFAULT 1,
      student_answer TEXT,
      evaluation JSONB,
      submitted_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_mains_attempts_session
      ON public.mains_attempts (user_id, session_id, attempt_number);

    -- 4. Daily Reading Logs
    CREATE TABLE IF NOT EXISTS public.daily_reading_logs (
      user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      log_date TEXT NOT NULL,
      what_read TEXT NOT NULL,
      recall_note TEXT,
      matched_topics JSONB NOT NULL DEFAULT '[]'::jsonb,
      recall_due_date TEXT NOT NULL,
      recalled BOOLEAN NOT NULL DEFAULT false,
      pin_to_mistakes BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_daily_reading_logs_user_date
      ON public.daily_reading_logs (user_id, log_date DESC);

    -- 5. Spaced Repetition Cards
    CREATE TABLE IF NOT EXISTS public.srs_cards (
      user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
      card_key TEXT NOT NULL,
      interval_days INTEGER NOT NULL DEFAULT 1,
      repetitions INTEGER NOT NULL DEFAULT 0,
      ease_factor NUMERIC NOT NULL DEFAULT 2.5,
      next_review_at TEXT NOT NULL,
      last_reviewed_at TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, card_key)
    );
    CREATE INDEX IF NOT EXISTS idx_srs_cards_user_due
      ON public.srs_cards (user_id, next_review_at);

    -- Enable RLS on all normalized tables
    ALTER TABLE public.syllabus_topics ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.vocab_cards ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.mains_sessions ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.mains_attempts ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.daily_reading_logs ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.srs_cards ENABLE ROW LEVEL SECURITY;

    DO $$
    DECLARE tbl TEXT;
    BEGIN
      FOREACH tbl IN ARRAY ARRAY[
        'syllabus_topics',
        'vocab_cards',
        'mains_sessions',
        'mains_attempts',
        'daily_reading_logs',
        'srs_cards'
      ] LOOP
        EXECUTE format('DROP POLICY IF EXISTS "Users manage own rows" ON public.%I;', tbl);
        EXECUTE format(
          'CREATE POLICY "Users manage own rows" ON public.%I FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);',
          tbl
        );
      END LOOP;
    END $$;
  `;

  await client.query(sql);
  console.log("Normalized tables, indexes, and RLS created successfully.");
  await client.end();
}

runMigration().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
