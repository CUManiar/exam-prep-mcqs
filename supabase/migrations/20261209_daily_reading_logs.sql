-- Ensure daily_reading_logs table exists for Daily Log & Spaced Revision (MCP + Web)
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

ALTER TABLE public.daily_reading_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own rows" ON public.daily_reading_logs;
CREATE POLICY "Users manage own rows"
  ON public.daily_reading_logs
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
