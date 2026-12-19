-- Create dedicated user_ai_settings table for cross-device encrypted LLM provider & API key sync
CREATE TABLE IF NOT EXISTS public.user_ai_settings (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  active_provider TEXT NOT NULL DEFAULT 'gemini',
  encrypted_payload TEXT NOT NULL DEFAULT '',
  custom_name TEXT,
  custom_endpoint TEXT,
  custom_model TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_ai_settings_updated
  ON public.user_ai_settings (updated_at DESC);

ALTER TABLE public.user_ai_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own ai settings" ON public.user_ai_settings;
CREATE POLICY "Users manage own ai settings"
  ON public.user_ai_settings
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
