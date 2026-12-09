-- Create dedicated revision_sessions table for cross-device AI Revision Tutor sync
CREATE TABLE IF NOT EXISTS public.revision_sessions (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT 'Revision Session',
  stage TEXT NOT NULL DEFAULT 'prelims',
  format TEXT NOT NULL DEFAULT 'dossier',
  optional_subject TEXT,
  topic TEXT,
  paper_id TEXT,
  question_no INTEGER,
  messages JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_revision_sessions_user_updated
  ON public.revision_sessions (user_id, updated_at DESC);

ALTER TABLE public.revision_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own rows" ON public.revision_sessions;
CREATE POLICY "Users manage own rows"
  ON public.revision_sessions
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
