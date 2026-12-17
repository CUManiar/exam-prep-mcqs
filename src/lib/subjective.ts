import type { Attempt, ParsedQuestion, QuestionPaper } from "./types";

export type SubjectiveTestScope = "full" | "sectional" | "unit";

export const SUBJECTIVE_SUBMISSION_RULES: readonly string[] = [
  "Write clear question numbers (Q1, Q2...) in the left margin matching the exact numbering in the question paper.",
  "Keep each answer cleanly separated; keep all sub-parts (a), (b) grouped under their parent question number.",
  "Upload legible, upright, well-lit pages in order (single PDF booklet for Gemini/OpenAI/Anthropic, or JPG/PNG/WebP page photos for any provider including Groq).",
  "Avoid splitting a single question across un-uploaded or out-of-order pages — incomplete pages cause skipped marks.",
  "Match the paper setter's per-question marks and word limit: concise 1–2 mark answers need direct definitions/keywords; 10–20 mark answers need structured analytical depth.",
  "For mini or topic-clarification tests you don't want skewing your overall Mains average, toggle off 'Count marks in Overall Subjective Dashboard'.",
];

/**
 * Resolve the effective paper-setter maximum marks for a specific subjective question.
 * Priority:
 * 1) Explicit `ParsedQuestion.maxMarks` on that question
 * 2) Remaining paper `totalMarks` distributed evenly across questions without explicit `maxMarks`
 * 3) Uniform `fallbackPerQ` (`paper.totalMarks / paper.totalQuestions`)
 */
export function getSubjectiveQuestionMaxMarks(
  questionNo: number,
  paper?: QuestionPaper | null,
  fallbackPerQ?: number,
): number {
  const questions = paper?.parsedQuestions || [];
  const target = questions.find((q) => q.questionNo === questionNo);
  if (
    target?.maxMarks !== undefined &&
    Number.isFinite(Number(target.maxMarks)) &&
    Number(target.maxMarks) > 0
  ) {
    return Math.round(Number(target.maxMarks) * 100) / 100;
  }

  const totalQuestions = Math.max(
    paper?.totalQuestions || 0,
    questions.length || 0,
  );
  const paperTotalMarks =
    paper?.totalMarks !== undefined && Number(paper.totalMarks) > 0
      ? Number(paper.totalMarks)
      : 0;

  if (totalQuestions > 0 && paperTotalMarks > 0) {
    const explicitQuestions = questions.filter(
      (q) =>
        q.maxMarks !== undefined &&
        Number.isFinite(Number(q.maxMarks)) &&
        Number(q.maxMarks) > 0,
    );
    const knownSum = explicitQuestions.reduce(
      (sum, q) => sum + Number(q.maxMarks),
      0,
    );
    const unmarkedCount = Math.max(
      0,
      totalQuestions - explicitQuestions.length,
    );
    if (unmarkedCount > 0 && paperTotalMarks > knownSum) {
      return (
        Math.round(((paperTotalMarks - knownSum) / unmarkedCount) * 100) / 100
      );
    }
    return Math.round((paperTotalMarks / totalQuestions) * 100) / 100;
  }

  if (
    fallbackPerQ !== undefined &&
    Number.isFinite(fallbackPerQ) &&
    fallbackPerQ > 0
  ) {
    return Math.round(fallbackPerQ * 100) / 100;
  }

  return 10;
}

/**
 * Sum total marks across parsed questions when per-question maxMarks are present,
 * falling back to explicit paper totalMarks or uniform estimate.
 */
export function resolveSubjectivePaperTotalMarks(
  parsedQuestions: ParsedQuestion[] | undefined,
  explicitTotalMarks?: number,
  totalQuestions?: number,
): number {
  if (explicitTotalMarks !== undefined && explicitTotalMarks > 0) {
    return Math.round(explicitTotalMarks * 100) / 100;
  }
  const questions = parsedQuestions || [];
  const marked = questions.filter(
    (q) =>
      q.maxMarks !== undefined &&
      Number.isFinite(Number(q.maxMarks)) &&
      Number(q.maxMarks) > 0,
  );
  if (marked.length > 0 && marked.length === questions.length) {
    return (
      Math.round(marked.reduce((sum, q) => sum + Number(q.maxMarks), 0) * 100) /
      100
    );
  }
  if (marked.length > 0) {
    const avg =
      marked.reduce((sum, q) => sum + Number(q.maxMarks), 0) / marked.length;
    const count = Math.max(totalQuestions || 0, questions.length);
    return Math.round(avg * count * 100) / 100;
  }
  if ((totalQuestions || 0) > 0) {
    return Math.round((totalQuestions as number) * 10 * 100) / 100;
  }
  return 250;
}

/**
 * Classify a subjective test as a full-length mock (FLT), sectional test (SLT),
 * or mini / topic-clarification unit test based on explicit metadata, title keywords,
 * and paper size.
 */
export function inferSubjectiveTestScope(
  paper?: Partial<
    Pick<
      QuestionPaper,
      | "subjectiveScope"
      | "label"
      | "title"
      | "subject"
      | "totalQuestions"
      | "totalMarks"
      | "examType"
    >
  > | null,
): SubjectiveTestScope {
  if (!paper) return "full";
  if (
    paper.subjectiveScope === "unit" ||
    paper.subjectiveScope === "sectional" ||
    paper.subjectiveScope === "full"
  ) {
    return paper.subjectiveScope;
  }

  const combined =
    `${paper.label || ""} ${paper.title || ""} ${paper.subject || ""}`.toLowerCase();

  if (
    /\b(unit|mini|topic|drill|clarification|chapter|concept|short\s*test|daily\s*answer)\b/i.test(
      combined,
    )
  ) {
    return "unit";
  }
  if (/\b(sectional|slt|half[\s-]*length|module)\b/i.test(combined)) {
    return "sectional";
  }
  if (/\b(flt|full[\s-]*length|mains\s+gs|essay)\b/i.test(combined)) {
    return "full";
  }

  const qCount = Number(paper.totalQuestions || 0);
  const totalMarks = Number(paper.totalMarks || 0);

  if ((qCount > 0 && qCount <= 8) || (totalMarks > 0 && totalMarks < 100)) {
    return "unit";
  }
  if ((qCount > 0 && qCount < 18) || (totalMarks > 0 && totalMarks < 200)) {
    return "sectional";
  }
  return "full";
}

export function getSubjectiveScopeLabel(scope: SubjectiveTestScope): string {
  switch (scope) {
    case "unit":
      return "Mini / Unit Test";
    case "sectional":
      return "Sectional Test";
    default:
      return "Full-Length Mains";
  }
}

/**
 * Resolve whether a subjective attempt counts toward aggregate subjective analytics/dashboard KPIs.
 * Defaults to true unless explicitly excluded on the attempt or its underlying paper.
 */
export function isAttemptIncludedInSubjectiveDashboard(
  attempt?: Pick<Attempt, "includeInSubjectiveDashboard" | "examType"> | null,
  paper?: Pick<QuestionPaper, "includeInSubjectiveDashboard"> | null,
): boolean {
  if (typeof attempt?.includeInSubjectiveDashboard === "boolean") {
    return attempt.includeInSubjectiveDashboard;
  }
  if (typeof paper?.includeInSubjectiveDashboard === "boolean") {
    return paper.includeInSubjectiveDashboard;
  }
  return true;
}

/**
 * Provide marks-proportional grading instructions so short 1-2 mark questions
 * (single word / definition / crisp statement) are graded fairly rather than
 * forced into a 10/15-mark Mains essay rubric.
 */
export function getMarksScaleRubricNote(
  maxMarks?: number,
  wordLimit?: number,
): string {
  const m = Number(maxMarks || 0);
  const wlNote = wordLimit ? ` (word limit: ${wordLimit} words)` : "";
  if (m > 0 && m <= 2) {
    return `Micro / 1–2 mark question${wlNote}: A single exact term, keyword, formula, or one concise factual statement may completely answer the demand. Grade strictly on correctness and precision—do NOT expect intro/body/conclusion or diagrams, and award full marks (${m}/${m}) when accurate.`;
  }
  if (m > 2 && m <= 6) {
    return `Short 3–6 mark answer${wlNote}: Expect 2–4 direct conceptual points, thinker/fact precision, and brief reasoning proportional to ${m} marks rather than full essay length.`;
  }
  if (m > 6 && m <= 12) {
    return `Standard ~${m} mark analytical question${wlNote}: Grade on directive coverage, conceptual clarity, relevant examples/articles/thinkers, and crisp structure.`;
  }
  if (m > 12) {
    return `Extended ${m} mark question${wlNote}: Expect multi-dimensional analysis covering all sub-parts, counter-perspectives where asked, concrete examples/evidence, and balanced synthesis.`;
  }
  return `Standard subjective evaluation${wlNote}: Match expectations strictly to the question's assigned maxMarks.`;
}
