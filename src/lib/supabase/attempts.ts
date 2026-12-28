import { ActiveSessionDraft, Attempt } from "../types";
import { inferPaperStream } from "../paperStream";
import { mergeAttemptPreserveNewerNotes } from "../attemptMerge";
import { getSupabaseClient } from "./client";

export async function fetchUserAttemptsFromSupabase(
  userId: string,
): Promise<Attempt[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];
  try {
    const { data, error } = await supabase
      .from("attempts")
      .select("payload")
      .eq("user_id", userId)
      .order("started_at", { ascending: false });

    if (error) {
      console.error("[supabase] fetchUserAttemptsFromSupabase error:", error);
      throw error;
    }
    if (!data) return [];
    return data.map((row) => row.payload as Attempt);
  } catch (err) {
    console.error("[supabase] fetchUserAttemptsFromSupabase failed:", err);
    throw err;
  }
}

export async function fetchUserAttemptByIdFromSupabase(
  attemptId: string,
  userId: string,
): Promise<Attempt | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from("attempts")
      .select("payload")
      .eq("id", attemptId)
      .eq("user_id", userId)
      .maybeSingle();

    if (error || !data) return null;
    return data.payload as Attempt;
  } catch (err) {
    console.error("[supabase] fetchUserAttemptByIdFromSupabase failed:", err);
    return null;
  }
}

export async function saveUserAttemptToSupabase(
  attempt: Attempt,
  userId: string,
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;
  try {
    const existingRow = await supabase
      .from("attempts")
      .select("payload")
      .eq("id", attempt.id)
      .eq("user_id", userId)
      .maybeSingle();
    const existingAttempt = existingRow.error
      ? null
      : (existingRow.data?.payload as Attempt | null);
    const mergedAttempt = mergeAttemptPreserveNewerNotes(
      attempt,
      existingAttempt,
    );

    const streamInfo = inferPaperStream({
      paperStream: mergedAttempt.paperStream,
      optionalName: mergedAttempt.optionalName,
      category: mergedAttempt.category,
      examType: mergedAttempt.examType,
      label: mergedAttempt.paperLabel,
      subject: mergedAttempt.paperLabel,
    });
    const enrichedPayload: Attempt = {
      ...mergedAttempt,
      paperStream: streamInfo.paperStream,
      optionalName: streamInfo.optionalName,
    };

    const { error } = await supabase.from("attempts").upsert({
      id: attempt.id,
      user_id: userId,
      paper_id: attempt.paperId,
      paper_label: attempt.paperLabel,
      category: attempt.category,
      exam_type: attempt.examType,
      paper_stream: streamInfo.paperStream,
      optional_name: streamInfo.optionalName || null,
      mode: attempt.mode,
      score: mergedAttempt.score,
      max_score: mergedAttempt.maxScore,
      accuracy_pct: mergedAttempt.accuracyPct,
      started_at: attempt.startedAt,
      finished_at: attempt.finishedAt || new Date().toISOString(),
      payload: enrichedPayload,
    });

    if (error) {
      console.error("[supabase] saveUserAttemptToSupabase error:", error);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[supabase] saveUserAttemptToSupabase failed:", err);
    return false;
  }
}

export async function deleteUserAttemptFromSupabase(
  attemptId: string,
  userId: string,
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;
  try {
    const { error } = await supabase
      .from("attempts")
      .delete()
      .eq("id", attemptId)
      .eq("user_id", userId);

    return !error;
  } catch {
    return false;
  }
}

export async function saveUserDraftToSupabase(
  draft: ActiveSessionDraft,
  userId: string,
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;
  try {
    const { error } = await supabase.from("drafts").upsert({
      user_id: userId,
      paper_id: draft.paperId,
      payload: draft,
      updated_at: new Date().toISOString(),
    });

    return !error;
  } catch {
    return false;
  }
}

export async function fetchUserDraftFromSupabase(
  userId: string,
): Promise<ActiveSessionDraft | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from("drafts")
      .select("payload")
      .eq("user_id", userId)
      .maybeSingle();

    if (error || !data) return null;
    return data.payload as ActiveSessionDraft;
  } catch {
    return null;
  }
}

export async function clearUserDraftFromSupabase(
  userId: string,
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;
  try {
    const { error } = await supabase
      .from("drafts")
      .delete()
      .eq("user_id", userId);

    return !error;
  } catch {
    return false;
  }
}
