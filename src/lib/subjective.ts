import type {
  Attempt,
  ParsedQuestion,
  QuestionAnswer,
  QuestionPaper,
  SubjectiveAssessment,
} from "./types";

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
 * Return ONLY an explicit per-question maxMarks declared by the paper setter
 * (via `ParsedQuestion.maxMarks`) or explicitly set by the student/evaluator
 * (`answer.customMaxMarks`). Returns `undefined` when neither exists so entered
 * marks (like 5.5 on an unweighted 60/16 paper) are never clipped artificially.
 */
export function getExplicitSubjectiveQuestionMaxMarks(
  questionNo: number,
  paper?: QuestionPaper | null,
  answer?: Pick<QuestionAnswer, "customMaxMarks"> | null,
): number | undefined {
  if (
    answer?.customMaxMarks !== undefined &&
    Number.isFinite(Number(answer.customMaxMarks)) &&
    Number(answer.customMaxMarks) > 0
  ) {
    return Number(Number(answer.customMaxMarks).toFixed(6));
  }
  const questions = paper?.parsedQuestions || [];
  const target = questions.find((q) => q.questionNo === questionNo);
  if (
    target?.maxMarks !== undefined &&
    Number.isFinite(Number(target.maxMarks)) &&
    Number(target.maxMarks) > 0
  ) {
    return Number(Number(target.maxMarks).toFixed(6));
  }
  return undefined;
}

/**
 * Resolve the effective paper-setter maximum marks for a specific subjective question.
 * Priority:
 * 1) Explicit `ParsedQuestion.maxMarks` on that question
 * 2) Remaining paper `totalMarks` distributed evenly across questions without explicit `maxMarks`
 * 3) Uniform `fallbackPerQ` (`paper.totalMarks / paper.totalQuestions`) or `paper.correctMarks`
 */
export function getSubjectiveQuestionMaxMarks(
  questionNo: number,
  paper?: QuestionPaper | null,
  fallbackPerQ?: number,
  answerMaxMarks?: number,
): number {
  const explicit = getExplicitSubjectiveQuestionMaxMarks(questionNo, paper);
  if (explicit !== undefined) return explicit;

  if (
    answerMaxMarks !== undefined &&
    Number.isFinite(Number(answerMaxMarks)) &&
    Number(answerMaxMarks) > 0
  ) {
    return Number(Number(answerMaxMarks).toFixed(6));
  }

  const totalQuestions = Math.max(
    paper?.totalQuestions || 0,
    (paper?.parsedQuestions || []).length || 0,
  );
  const paperTotalMarks =
    paper?.totalMarks !== undefined && Number(paper.totalMarks) > 0
      ? Number(paper.totalMarks)
      : 0;

  if (totalQuestions > 0 && paperTotalMarks > 0) {
    const questions = paper?.parsedQuestions || [];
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
      return Number(((paperTotalMarks - knownSum) / unmarkedCount).toFixed(6));
    }
    return Number((paperTotalMarks / totalQuestions).toFixed(6));
  }

  if (
    fallbackPerQ !== undefined &&
    Number.isFinite(fallbackPerQ) &&
    fallbackPerQ > 0
  ) {
    return Number(fallbackPerQ.toFixed(6));
  }

  if (
    paper?.correctMarks !== undefined &&
    Number.isFinite(Number(paper.correctMarks)) &&
    Number(paper.correctMarks) > 0
  ) {
    return Number(Number(paper.correctMarks).toFixed(6));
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

/**
 * Determine whether a subjective question counts as attempted.
 * Counts as attempted if `subjectiveMarks` is set, a written response/note or
 * answer file exists, or a non-`no-attempt` assessment was assigned.
 */
export function isSubjectiveQuestionAttempted(
  answer?: QuestionAnswer | null,
  hasSubmissionFile = false,
): boolean {
  if (!answer) return hasSubmissionFile;
  if (answer.subjectiveAssessment === "no-attempt") return false;
  if (
    answer.subjectiveMarks !== undefined &&
    answer.subjectiveMarks !== null &&
    Number.isFinite(Number(answer.subjectiveMarks))
  ) {
    return true;
  }
  const hasSelection = Boolean(
    answer.selected &&
    answer.selected !== "no-attempt" &&
    answer.selected.trim().length > 0,
  );
  if (
    hasSelection ||
    Boolean(answer.submissionFileUrl) ||
    Boolean(answer.note?.trim())
  ) {
    return true;
  }
  if (answer.subjectiveAssessment !== undefined) {
    return true;
  }
  return hasSubmissionFile;
}

/**
 * Resolve scored marks for a subjective question.
 * Qualitative tags ("strong", "partial", "needs-work") are feedback only;
 * any entered subjectiveMarks is preserved with exact precision (no rounding
 * and no cap at paper.correctMarks — capped only at that question's own explicit max).
 */
export function getSubjectiveQuestionScoredMarks(params: {
  maxMarks: number;
  explicitMaxMarks?: number;
  assessment?: SubjectiveAssessment;
  subjectiveMarks?: number;
  isAttempted: boolean;
}): number {
  const hasExplicitMarks =
    params.subjectiveMarks !== undefined &&
    params.subjectiveMarks !== null &&
    Number.isFinite(Number(params.subjectiveMarks));

  if (params.assessment === "no-attempt" && !hasExplicitMarks) return 0;

  if (hasExplicitMarks) {
    const raw = Math.max(0, Number(params.subjectiveMarks));
    const cap =
      params.explicitMaxMarks !== undefined &&
      Number.isFinite(params.explicitMaxMarks) &&
      params.explicitMaxMarks > 0
        ? params.explicitMaxMarks
        : undefined;
    const capped = cap !== undefined ? Math.min(cap, raw) : raw;
    return Number(capped.toFixed(6));
  }

  if (!params.isAttempted) return 0;
  const fallbackCap =
    Number.isFinite(params.maxMarks) && params.maxMarks > 0
      ? params.maxMarks
      : 0;
  if (params.assessment === "strong") return Number(fallbackCap.toFixed(6));
  if (params.assessment === "partial") {
    return Number((fallbackCap * 0.5).toFixed(6));
  }
  return 0;
}

/**
 * Compute aggregate score, attempted marks yield (%), and band counts
 * for a subjective attempt. Uses one shared formula across MCP, UI, Dashboard,
 * and History analytics.
 */
export function computeSubjectiveAttemptMetrics(
  attempt: Pick<
    Attempt,
    | "answers"
    | "totalQuestions"
    | "totalMarks"
    | "maxScore"
    | "userSubmissionPdfUrl"
    | "userSubmissionPageUrls"
  >,
  paper?: QuestionPaper | null,
): {
  score: number;
  maxScore: number;
  attemptedMaxMarks: number;
  percentagePct: number;
  attemptYieldPct: number;
  answered: number;
  strongCount: number;
  partialCount: number;
  needsWorkCount: number;
  unattempted: number;
} {
  const hasSubmissionFile = Boolean(
    attempt.userSubmissionPdfUrl ||
    (attempt.userSubmissionPageUrls &&
      attempt.userSubmissionPageUrls.length > 0),
  );
  const totalQ = Math.max(
    attempt.totalQuestions || 0,
    paper?.totalQuestions || 0,
    paper?.parsedQuestions?.length || 0,
  );
  const resolvedTotalMarks = resolveSubjectivePaperTotalMarks(
    paper?.parsedQuestions,
    paper?.totalMarks || attempt.totalMarks || attempt.maxScore,
    totalQ,
  );
  const fallbackPerQ = totalQ > 0 ? resolvedTotalMarks / totalQ : 10;

  let score = 0;
  let gradedMaxMarks = 0;
  let answered = 0;
  let strongCount = 0;
  let partialCount = 0;
  let needsWorkCount = 0;

  const qNos = new Set<number>();
  for (let i = 1; i <= totalQ; i++) qNos.add(i);
  for (const key of Object.keys(attempt.answers || {})) {
    const n = Number(key);
    if (Number.isInteger(n) && n > 0) qNos.add(n);
  }

  for (const qNo of qNos) {
    const ans = attempt.answers?.[qNo];
    const explicitMax = getExplicitSubjectiveQuestionMaxMarks(qNo, paper, ans);
    const qMax =
      explicitMax ?? getSubjectiveQuestionMaxMarks(qNo, paper, fallbackPerQ);
    const attempted = isSubjectiveQuestionAttempted(ans, hasSubmissionFile);
    const isGraded =
      ans !== undefined &&
      ((ans.subjectiveMarks !== undefined &&
        ans.subjectiveMarks !== null &&
        Number.isFinite(Number(ans.subjectiveMarks))) ||
        (ans.subjectiveAssessment !== undefined &&
          ans.subjectiveAssessment !== "no-attempt"));

    if (attempted) {
      answered += 1;
      if (ans?.subjectiveAssessment === "strong") strongCount += 1;
      else if (ans?.subjectiveAssessment === "partial") partialCount += 1;
      else if (ans?.subjectiveAssessment === "needs-work") needsWorkCount += 1;
    }
    if (attempted || isGraded) {
      gradedMaxMarks += qMax;
    }
    score += getSubjectiveQuestionScoredMarks({
      maxMarks: qMax,
      explicitMaxMarks: explicitMax,
      assessment: ans?.subjectiveAssessment,
      subjectiveMarks: ans?.subjectiveMarks,
      isAttempted: attempted,
    });
  }

  // Avoid floating-point epsilon noise without rounding 0.25 / 0.75 marks
  score = Number(score.toFixed(6));
  const maxScore = Number(resolvedTotalMarks.toFixed(6));
  gradedMaxMarks = Number(gradedMaxMarks.toFixed(6));

  return {
    score,
    maxScore,
    attemptedMaxMarks: gradedMaxMarks,
    percentagePct:
      maxScore > 0 ? Math.round((score / maxScore) * 10000) / 100 : 0,
    attemptYieldPct:
      gradedMaxMarks > 0
        ? Math.round((score / gradedMaxMarks) * 10000) / 100
        : 0,
    answered,
    strongCount,
    partialCount,
    needsWorkCount,
    unattempted: Math.max(0, totalQ - answered),
  };
}
