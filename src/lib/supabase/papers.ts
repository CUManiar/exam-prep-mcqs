import { QuestionPaper } from "../types";
import { inferPaperStream } from "../paperStream";
import {
  hydratePaperParsedQuestions,
  parseMarkdownHeader,
} from "../markdownPaperParser";
import { resolveSubjectivePaperTotalMarks } from "../subjective";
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

const CUSTOM_PAPER_METADATA_COLUMNS =
  "id,user_id,title,year,subject,stage,exam_type,paper_stream,optional_name,label,total_questions,total_marks,correct_marks,incorrect_marks,time_minutes,qp_url,ak_url,exs_url,answer_key,answer_key_text,parsed_questions,cutoff_enabled,cutoff_type,cutoff_value,instructions,created_at";

function mapCustomPaperRow(row: Record<string, any>): QuestionPaper {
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
  const markdownStr = row.markdown_content || row.markdownContent || undefined;
  const mdHeader = markdownStr ? parseMarkdownHeader(markdownStr) : undefined;
  const rawParsedQs = row.parsed_questions || row.parsedQuestions || undefined;
  const parsedQs = hydratePaperParsedQuestions({
    parsedQuestions: rawParsedQs,
    markdownContent: markdownStr,
    instructions: row.instructions || mdHeader?.instructions || undefined,
    subject: row.subject || "",
  });
  const examTypeVal = (row.exam_type || "objective") as any;
  return {
    id: row.id,
    year: String(row.year),
    category: (row.stage || "prelims") as any,
    examType: examTypeVal,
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
    ...(mdHeader?.subjectiveScope
      ? { subjectiveScope: mdHeader.subjectiveScope }
      : {}),
    ...(mdHeader?.includeInSubjectiveDashboard !== undefined
      ? { includeInSubjectiveDashboard: mdHeader.includeInSubjectiveDashboard }
      : {}),
    label: paperLabel,
    title: paperLabel,
    totalQuestions: Number(row.total_questions) || 100,
    totalMarks:
      row.total_marks !== undefined &&
      row.total_marks !== null &&
      !isNaN(Number(row.total_marks)) &&
      Number(row.total_marks) > 0
        ? Number(row.total_marks)
        : examTypeVal === "subjective"
          ? resolveSubjectivePaperTotalMarks(
              parsedQs,
              mdHeader?.totalMarks,
              Number(row.total_questions) || 0,
            )
          : (Number(row.total_questions) || 0) *
              (Number(row.correct_marks) || 1) || 100,
    correctMarks:
      row.correct_marks !== undefined &&
      row.correct_marks !== null &&
      !isNaN(Number(row.correct_marks))
        ? Number(row.correct_marks)
        : examTypeVal === "subjective"
          ? 0
          : 2.0,
    incorrectMarks:
      row.incorrect_marks !== undefined &&
      row.incorrect_marks !== null &&
      !isNaN(Number(row.incorrect_marks))
        ? Number(row.incorrect_marks)
        : examTypeVal === "subjective"
          ? 0
          : 0.667,
    timeMinutes:
      Number(row.time_minutes) || (examTypeVal === "subjective" ? 180 : 120),
    qpUrl: row.qp_url,
    akUrl: row.ak_url || undefined,
    exsUrl: row.exs_url || undefined,
    answerKey: row.answer_key || {},
    answerKeyText: row.answer_key_text || undefined,
    explanations: row.explanations || {},
    markdownContent: row.markdown_content || row.markdownContent || undefined,
    parsedQuestions: row.parsed_questions || row.parsedQuestions || undefined,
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
}

export async function fetchUserCustomPapersFromSupabase(
  userId: string,
  options?: { includeContent?: boolean; paperIds?: string[] },
): Promise<QuestionPaper[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];
  try {
    const selectCols = options?.includeContent
      ? "*"
      : CUSTOM_PAPER_METADATA_COLUMNS;
    if (options?.paperIds?.length === 0) return [];
    let query = supabase
      .from("custom_papers")
      .select(selectCols)
      .eq("user_id", userId);
    if (options?.paperIds) query = query.in("id", options.paperIds);
    const { data, error } = await query.order("created_at", {
      ascending: false,
    });

    if (error || !data) return [];
    return (data as Record<string, any>[]).map(mapCustomPaperRow);
  } catch (err) {
    console.warn("Failed fetching user custom papers from Supabase:", err);
    return [];
  }
}

export async function fetchCustomPaperByIdFromSupabase(
  paperId: string,
  userId: string,
): Promise<QuestionPaper | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from("custom_papers")
      .select("*")
      .eq("id", paperId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error || !data) return null;
    return mapCustomPaperRow(data as Record<string, any>);
  } catch (err) {
    console.warn("Failed fetching custom paper by id from Supabase:", err);
    return null;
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
