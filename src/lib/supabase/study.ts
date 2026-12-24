import { SyllabusItem } from "../types";
import { VocabCard } from "../vocabTypes";
import { inferPaperStream } from "../paperStream";
import { getSupabaseClient } from "./client";

export async function updateUserSyllabusItemsInSupabase(
  userId: string,
  items: SyllabusItem[],
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase || !userId || items.length === 0) return false;
  try {
    const now = new Date().toISOString();
    const rows = items.map((item) => ({
      user_id: userId,
      id: item.id,
      parent_id: item.parentId || null,
      title: item.title,
      due_date: item.dueDate || null,
      completed: Boolean(item.completed),
      sort_order: typeof item.order === "number" ? item.order : 0,
      topic_key: item.topicKey || null,
      updated_at: item.updatedAt || now,
    }));
    const { error } = await supabase
      .from("syllabus_topics")
      .upsert(rows, { onConflict: "user_id,id" });
    return !error;
  } catch {
    return false;
  }
}

export async function saveUserSyllabusToSupabase(
  userId: string,
  items: SyllabusItem[],
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;
  try {
    if (items.length === 0) {
      const { error } = await supabase
        .from("syllabus_topics")
        .delete()
        .eq("user_id", userId);
      return !error;
    }

    const rows = items.map((item, idx) => ({
      user_id: userId,
      id: item.id,
      parent_id: item.parentId || null,
      title: item.title,
      due_date: item.dueDate || null,
      completed: Boolean(item.completed),
      sort_order: typeof item.order === "number" ? item.order : idx,
      topic_key: item.topicKey || null,
      updated_at: new Date().toISOString(),
    }));

    const { error: upsertError } = await supabase
      .from("syllabus_topics")
      .upsert(rows, { onConflict: "user_id,id" });
    if (upsertError) return false;

    const { data: existingRows } = await supabase
      .from("syllabus_topics")
      .select("id")
      .eq("user_id", userId);
    const keepIds = new Set(items.map((i) => i.id));
    const staleIds = (existingRows || [])
      .map((r) => r.id)
      .filter((id) => !keepIds.has(id));
    if (staleIds.length > 0) {
      await supabase
        .from("syllabus_topics")
        .delete()
        .eq("user_id", userId)
        .in("id", staleIds);
    }

    return true;
  } catch {
    return false;
  }
}

export async function saveUserSyllabusMarkdownToSupabase(
  userId: string,
  markdown: string,
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;
  const { error } = await supabase
    .from("profiles")
    .update({
      custom_syllabus_markdown: markdown,
      updated_at: new Date().toISOString(),
    })
    .eq("id", userId);
  return !error;
}

export async function fetchUserVocabCardsFromSupabase(
  userId: string,
): Promise<VocabCard[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];
  try {
    const { data, error } = await supabase
      .from("vocab_cards")
      .select("payload")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false });
    if (error || !data) return [];
    return data.map((row) => row.payload as VocabCard);
  } catch {
    return [];
  }
}

export async function saveUserVocabCardsToSupabase(
  userId: string,
  cards: VocabCard[],
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;
  try {
    if (cards.length === 0) {
      const { error } = await supabase
        .from("vocab_cards")
        .delete()
        .eq("user_id", userId);
      return !error;
    }

    const rows = cards.map((card) => ({
      user_id: userId,
      id: card.id,
      word: card.word,
      mastered: Boolean(card.mastered),
      date_added: card.dateAdded || null,
      payload: card,
      updated_at: new Date().toISOString(),
    }));

    const { error } = await supabase
      .from("vocab_cards")
      .upsert(rows, { onConflict: "user_id,id" });
    if (error) return false;

    const { data: existingRows } = await supabase
      .from("vocab_cards")
      .select("id")
      .eq("user_id", userId);
    const keepIds = new Set(cards.map((c) => c.id));
    const staleIds = (existingRows || [])
      .map((r) => r.id)
      .filter((id) => !keepIds.has(id));
    if (staleIds.length > 0) {
      await supabase
        .from("vocab_cards")
        .delete()
        .eq("user_id", userId)
        .in("id", staleIds);
    }

    return true;
  } catch {
    return false;
  }
}

export async function saveUserMainsSessionsToSupabase(
  userId: string,
  sessions: any[],
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) return false;
  try {
    if (Array.isArray(sessions) && sessions.length > 0) {
      const sessionRows = sessions.map((s) => ({
        id: s.id,
        user_id: userId,
        title: s.title || "Untitled Evaluation",
        paper_type: s.paperType || "GS-2",
        paper_stream: inferPaperStream({
          category: "mains",
          examType: "subjective",
          paperType: s.paperType,
          optionalName: s.optionalSubject,
          title: s.title,
        }).paperStream,
        optional_subject: s.optionalSubject || null,
        question: s.question || null,
        max_marks: typeof s.maxMarks === "number" ? s.maxMarks : null,
        is_custom_title: Boolean(s.isCustomTitle),
        payload: s,
        updated_at: s.updatedAt || new Date().toISOString(),
        questions: s.questions || [],
      }));

      const { error: sessErr } = await supabase
        .from("mains_sessions")
        .upsert(sessionRows, { onConflict: "id" });
      if (sessErr) return false;

      const attemptRows = sessions.flatMap((s) =>
        (Array.isArray(s.attempts) ? s.attempts : []).map(
          (a: any, idx: number) => ({
            user_id: userId,
            id: String(a.id),
            session_id: String(s.id),
            attempt_number:
              typeof a.attemptNumber === "number" ? a.attemptNumber : idx + 1,
            student_answer: a.studentAnswer || null,
            evaluation: a.evaluation || null,
            submitted_at: a.submittedAt || null,
          }),
        ),
      );

      if (attemptRows.length > 0) {
        await supabase
          .from("mains_attempts")
          .upsert(attemptRows, { onConflict: "user_id,id" });
      }
    }

    return true;
  } catch (err) {
    console.warn("Failed saving mains sessions to Supabase:", err);
    return false;
  }
}

export async function fetchUserMainsSessionsFromSupabase(
  userId: string,
): Promise<any[]> {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) return [];
  try {
    const [{ data: tableData, error: tableError }, { data: attemptRows }] =
      await Promise.all([
        supabase
          .from("mains_sessions")
          .select("*")
          .eq("user_id", userId)
          .order("updated_at", { ascending: false }),
        supabase
          .from("mains_attempts")
          .select("*")
          .eq("user_id", userId)
          .order("attempt_number", { ascending: true }),
      ]);

    const attemptsBySession = new Map<string, any[]>();
    for (const a of attemptRows || []) {
      const list = attemptsBySession.get(a.session_id) || [];
      list.push({
        id: a.id,
        attemptNumber: a.attempt_number,
        studentAnswer: a.student_answer || "",
        evaluation: a.evaluation || undefined,
        submittedAt: a.submitted_at || a.created_at,
      });
      attemptsBySession.set(a.session_id, list);
    }

    if (!tableError && Array.isArray(tableData) && tableData.length > 0) {
      return tableData.map((row) => {
        if (row.payload && typeof row.payload === "object") {
          return row.payload;
        }
        return {
          id: row.id,
          title: row.title,
          paperType: row.paper_type,
          optionalSubject: row.optional_subject,
          question: row.question,
          maxMarks: row.max_marks,
          isCustomTitle: row.is_custom_title,
          updatedAt: row.updated_at,
          questions: row.questions || [],
          attempts: attemptsBySession.get(row.id) || [],
        };
      });
    }

    const { data: profileData } = await supabase
      .from("profiles")
      .select("mains_sessions")
      .eq("id", userId)
      .maybeSingle();

    if (profileData && Array.isArray(profileData.mains_sessions)) {
      return [...profileData.mains_sessions].sort(
        (a, b) =>
          new Date(b.updatedAt || 0).getTime() -
          new Date(a.updatedAt || 0).getTime(),
      );
    }

    return [];
  } catch (err) {
    console.warn("Failed fetching mains sessions from Supabase:", err);
    return [];
  }
}

export async function upsertUserRevisionSessionToSupabase(
  userId: string,
  session: any,
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase || !userId || !session?.id) {
    return { ok: false, error: "Supabase client or session missing." };
  }
  try {
    const row = {
      user_id: userId,
      id: String(session.id),
      title: session.title || "Revision Session",
      stage: session.stage || "prelims",
      format: session.format || "crisp_notes",
      optional_subject: session.optionalSubject || null,
      topic: session.topic || null,
      paper_id: session.paperId || null,
      question_no:
        typeof session.questionNo === "number" ? session.questionNo : null,
      messages: Array.isArray(session.messages) ? session.messages : [],
      updated_at: session.updatedAt || new Date().toISOString(),
    };
    const { error } = await supabase
      .from("revision_sessions")
      .upsert(row, { onConflict: "user_id,id" });
    if (error) {
      console.warn("Failed upserting revision session to Supabase:", error);
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err: any) {
    console.warn("Failed upserting revision session to Supabase:", err);
    return { ok: false, error: err?.message || "Upsert failed" };
  }
}

export async function saveUserRevisionSessionsToSupabase(
  userId: string,
  sessions: any[],
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) return false;
  try {
    if (sessions.length === 0) {
      // Never wipe all remote sessions during a bulk save; deletions must be explicit.
      return true;
    }

    const rows = sessions.map((s) => ({
      user_id: userId,
      id: String(s.id),
      title: s.title || "Revision Session",
      stage: s.stage || "prelims",
      format: s.format || "crisp_notes",
      optional_subject: s.optionalSubject || null,
      topic: s.topic || null,
      paper_id: s.paperId || null,
      question_no: typeof s.questionNo === "number" ? s.questionNo : null,
      messages: Array.isArray(s.messages) ? s.messages : [],
      updated_at: s.updatedAt || new Date().toISOString(),
    }));

    const { error: upsertError } = await supabase
      .from("revision_sessions")
      .upsert(rows, { onConflict: "user_id,id" });
    if (upsertError) {
      console.warn(
        "Failed saving revision sessions to Supabase:",
        upsertError,
      );
      return false;
    }

    return true;
  } catch (err) {
    console.warn("Failed saving revision sessions to Supabase:", err);
    return false;
  }
}

export async function fetchUserRevisionSessionsResult(
  userId: string,
): Promise<{ ok: boolean; sessions: any[]; error?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) {
    return { ok: false, sessions: [], error: "Supabase client unavailable." };
  }
  try {
    const { data, error } = await supabase
      .from("revision_sessions")
      .select("*")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(50);

    if (error) {
      console.warn("Failed fetching revision sessions from Supabase:", error);
      return { ok: false, sessions: [], error: error.message };
    }

    const sessions = Array.isArray(data)
      ? data.map((r) => ({
          id: r.id,
          title: r.title || "Revision Session",
          stage: r.stage || "prelims",
          format: r.format || "crisp_notes",
          optionalSubject: r.optional_subject || undefined,
          topic: r.topic || undefined,
          paperId: r.paper_id || undefined,
          questionNo:
            typeof r.question_no === "number" ? r.question_no : undefined,
          messages: Array.isArray(r.messages) ? r.messages : [],
          updatedAt: r.updated_at || new Date().toISOString(),
        }))
      : [];
    return { ok: true, sessions };
  } catch (err: any) {
    console.warn("Failed fetching revision sessions from Supabase:", err);
    return {
      ok: false,
      sessions: [],
      error: err?.message || "Failed to fetch revision sessions",
    };
  }
}

export async function fetchUserRevisionSessionsFromSupabase(
  userId: string,
): Promise<any[]> {
  const res = await fetchUserRevisionSessionsResult(userId);
  return res.sessions;
}

export async function deleteUserRevisionSessionFromSupabase(
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase || !userId || !sessionId) return false;
  try {
    const { error } = await supabase
      .from("revision_sessions")
      .delete()
      .eq("user_id", userId)
      .eq("id", sessionId);
    return !error;
  } catch {
    return false;
  }
}

export async function deleteUserMainsSessionFromSupabase(
  userId: string,
  sessionId: string,
  _remainingSessions?: any[],
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) return false;
  try {
    const idsToDelete = [sessionId];
    if (sessionId.includes("_q")) idsToDelete.push(sessionId.split("_q")[0]);
    if (sessionId.includes("_att"))
      idsToDelete.push(sessionId.split("_att")[0]);

    await supabase
      .from("mains_attempts")
      .delete()
      .in("session_id", idsToDelete)
      .eq("user_id", userId);

    await supabase
      .from("mains_sessions")
      .delete()
      .in("id", idsToDelete)
      .eq("user_id", userId);

    return true;
  } catch {
    return false;
  }
}

export interface SupabaseReadingLogRow {
  id: string;
  date: string;
  whatRead: string;
  recallNote?: string;
  matchedTopics: string[];
  recallDueDate: string;
  recalled: boolean;
  pinToMistakes: boolean;
  createdAt: string;
}

export async function fetchUserReadingLogsFromSupabase(
  userId: string,
): Promise<SupabaseReadingLogRow[]> {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) return [];
  try {
    const { data, error } = await supabase
      .from("daily_reading_logs")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error || !data) return [];
    return data.map((r) => ({
      id: r.id,
      date: r.log_date,
      whatRead: r.what_read,
      recallNote: r.recall_note ?? undefined,
      matchedTopics: Array.isArray(r.matched_topics) ? r.matched_topics : [],
      recallDueDate: r.recall_due_date,
      recalled: Boolean(r.recalled),
      pinToMistakes: Boolean(r.pin_to_mistakes),
      createdAt: r.created_at,
    }));
  } catch {
    return [];
  }
}

export async function upsertUserReadingLogToSupabase(
  userId: string,
  entry: SupabaseReadingLogRow,
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) return false;
  try {
    const { error } = await supabase.from("daily_reading_logs").upsert(
      {
        user_id: userId,
        id: entry.id,
        log_date: entry.date,
        what_read: entry.whatRead,
        recall_note: entry.recallNote || null,
        matched_topics: entry.matchedTopics || [],
        recall_due_date: entry.recallDueDate,
        recalled: Boolean(entry.recalled),
        pin_to_mistakes: Boolean(entry.pinToMistakes),
        created_at: entry.createdAt,
      },
      { onConflict: "user_id,id" },
    );
    return !error;
  } catch {
    return false;
  }
}

export async function deleteUserReadingLogFromSupabase(
  userId: string,
  logId: string,
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase || !userId || !logId) return false;
  try {
    const { error } = await supabase
      .from("daily_reading_logs")
      .delete()
      .eq("user_id", userId)
      .eq("id", logId);
    return !error;
  } catch {
    return false;
  }
}

export interface SupabaseSrsCardRow {
  key: string;
  intervalDays: number;
  repetitions: number;
  easeFactor: number;
  nextReviewAt: string;
  lastReviewedAt?: string;
}

export async function fetchUserSrsCardsFromSupabase(
  userId: string,
): Promise<Record<string, SupabaseSrsCardRow>> {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) return {};
  try {
    const { data, error } = await supabase
      .from("srs_cards")
      .select("*")
      .eq("user_id", userId);
    if (error || !data) return {};
    const out: Record<string, SupabaseSrsCardRow> = {};
    for (const r of data) {
      out[r.card_key] = {
        key: r.card_key,
        intervalDays: r.interval_days ?? 1,
        repetitions: r.repetitions ?? 0,
        easeFactor: Number(r.ease_factor ?? 2.5),
        nextReviewAt: r.next_review_at,
        lastReviewedAt: r.last_reviewed_at ?? undefined,
      };
    }
    return out;
  } catch {
    return {};
  }
}

export async function upsertUserSrsCardToSupabase(
  userId: string,
  card: SupabaseSrsCardRow,
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) return false;
  try {
    const { error } = await supabase.from("srs_cards").upsert(
      {
        user_id: userId,
        card_key: card.key,
        interval_days: card.intervalDays,
        repetitions: card.repetitions,
        ease_factor: card.easeFactor,
        next_review_at: card.nextReviewAt,
        last_reviewed_at: card.lastReviewedAt || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,card_key" },
    );
    return !error;
  } catch {
    return false;
  }
}
