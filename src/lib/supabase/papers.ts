import { QuestionPaper } from "../types";
import { inferPaperStream } from "../paperStream";
import { getSupabaseClient, getUserProfile } from "./client";

export async function hideUserPaperInSupabase(
  userId: string,
  paperId: string,
): Promise<string[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];
  try {
    const profile = await getUserProfile(userId);
    const current = profile?.hidden_paper_ids || [];
    if (!current.includes(paperId)) {
      const updated = [...current, paperId];
      await supabase
        .from("profiles")
        .update({
          hidden_paper_ids: updated,
          updated_at: new Date().toISOString(),
        })
        .eq("id", userId);
      return updated;
    }
    return current;
  } catch (err) {
    console.warn("Failed hiding paper in Supabase:", err);
    return [];
  }
}

export async function restoreUserHiddenPapersInSupabase(
  userId: string,
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;
  try {
    const { error } = await supabase
      .from("profiles")
      .update({
        hidden_paper_ids: [],
        updated_at: new Date().toISOString(),
      })
      .eq("id", userId);
    return !error;
  } catch {
    return false;
  }
}

export async function updateOnlyCustomPapersInSupabase(
  userId: string,
  enabled: boolean,
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;
  const { error } = await supabase
    .from("profiles")
    .update({
      only_custom_papers: enabled,
      updated_at: new Date().toISOString(),
    })
    .eq("id", userId);
  return !error;
}

export async function fetchUserCustomPapersFromSupabase(
  userId: string,
): Promise<QuestionPaper[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];
  try {
    const { data, error } = await supabase
      .from("custom_papers")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (error || !data) return [];
    return data.map((row) => {
      let paperLabel = row.label || row.title || "";
      if (
        !paperLabel ||
        paperLabel.match(/^\d{4}\s*–\s*(GS\s*I|GS\s*II\s*CSAT|Mains.*)$/i)
      ) {
        const m = row.id.match(/^custom_[^_]+_\d{4}_(.+)$/);
        if (m && m[1]) {
          paperLabel = m[1]
            .replace(/_/g, " ")
            .replace(/\b\w/g, (c: string) => c.toUpperCase());
        } else {
          paperLabel = row.label || row.title || `${row.year} – ${row.subject}`;
        }
      }
      return {
        id: row.id,
        year: String(row.year),
        category: (row.stage || "prelims") as any,
        examType: (row.exam_type || "objective") as any,
        subject: row.subject || "",
        paperStream:
          row.paper_stream ||
          inferPaperStream({
            category: row.stage,
            examType: row.exam_type,
            subject: row.subject,
            title: paperLabel,
          }).paperStream,
        optionalName: row.optional_name || undefined,
        label: paperLabel,
        title: paperLabel,
        totalQuestions: Number(row.total_questions) || 100,
        totalMarks:
          row.total_marks !== undefined &&
          row.total_marks !== null &&
          !isNaN(Number(row.total_marks)) &&
          Number(row.total_marks) > 0
            ? Number(row.total_marks)
            : (Number(row.total_questions) || 0) *
                (Number(row.correct_marks) || 1) || 100,
        correctMarks:
          row.correct_marks !== undefined &&
          row.correct_marks !== null &&
          !isNaN(Number(row.correct_marks))
            ? Number(row.correct_marks)
            : 2.0,
        incorrectMarks:
          row.incorrect_marks !== undefined &&
          row.incorrect_marks !== null &&
          !isNaN(Number(row.incorrect_marks))
            ? Number(row.incorrect_marks)
            : 0.667,
        timeMinutes: Number(row.time_minutes) || 120,
        qpUrl: row.qp_url,
        akUrl: row.ak_url || undefined,
        exsUrl: row.exs_url || undefined,
        answerKey: row.answer_key || {},
        answerKeyText: row.answer_key_text || undefined,
        explanations: row.explanations || {},
        markdownContent:
          row.markdown_content || row.markdownContent || undefined,
        parsedQuestions:
          row.parsed_questions || row.parsedQuestions || undefined,
        instructions: row.instructions || undefined,
        cutoffEnabled:
          row.cutoff_enabled === true ||
          row.cutoff_enabled === "true" ||
          row.cutoffEnabled === true ||
          row.cutoffEnabled === "true",
        cutoffType: row.cutoff_type === "marks" ? "marks" : "percentage",
        cutoffValue:
          row.cutoff_value !== null && row.cutoff_value !== undefined
            ? Number(row.cutoff_value)
            : undefined,
        isCustom: true,
        userId: row.user_id,
        createdAt: row.created_at || undefined,
      };
    });
  } catch (err) {
    console.warn("Failed fetching user custom papers from Supabase:", err);
    return [];
  }
}

export async function saveUserCustomPaperToSupabase(
  paper: QuestionPaper,
  userId: string,
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;
  try {
    const paperTitle =
      paper.label || paper.title || `${paper.year} – ${paper.subject}`;
    const streamInfo = inferPaperStream({
      paperStream: paper.paperStream,
      optionalName: paper.optionalName,
      category: paper.category,
      examType: paper.examType,
      subject: paper.subject,
      title: paperTitle,
      label: paper.label,
    });
    const { error } = await supabase.from("custom_papers").upsert({
      id: paper.id,
      user_id: userId,
      title: paperTitle,
      year: parseInt(paper.year) || 2026,
      subject: paper.subject || "",
      stage: paper.category,
      exam_type: paper.examType,
      paper_stream: streamInfo.paperStream,
      optional_name: streamInfo.optionalName || null,
      label: paperTitle,
      total_questions: paper.totalQuestions,
      total_marks: paper.totalMarks,
      correct_marks: paper.correctMarks,
      incorrect_marks: paper.incorrectMarks,
      time_minutes: paper.timeMinutes,
      qp_url: paper.qpUrl,
      ak_url: paper.akUrl || null,
      exs_url: paper.exsUrl || null,
      answer_key: paper.answerKey || {},
      answer_key_text: paper.answerKeyText || null,
      markdown_content: paper.markdownContent || null,
      parsed_questions: paper.parsedQuestions || null,
      instructions: paper.instructions || [],
      explanations: paper.explanations || {},
      cutoff_enabled: Boolean(paper.cutoffEnabled),
      cutoff_type: paper.cutoffType || "percentage",
      cutoff_value:
        paper.cutoffEnabled && paper.cutoffValue !== undefined
          ? paper.cutoffValue
          : null,
      updated_at: new Date().toISOString(),
    });
    return !error;
  } catch (err) {
    console.warn("Failed saving user custom paper to Supabase:", err);
    return false;
  }
}

export async function deleteUserCustomPaperFromSupabase(
  paperId: string,
  userId: string,
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;
  try {
    const { error } = await supabase
      .from("custom_papers")
      .delete()
      .eq("id", paperId)
      .eq("user_id", userId);
    if (error) {
      console.error(
        "[supabase] deleteUserCustomPaperFromSupabase error:",
        error,
      );
      return false;
    }
    return true;
  } catch (err) {
    console.warn("Failed deleting user custom paper from Supabase:", err);
    return false;
  }
}
