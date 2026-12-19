import type { Attempt, QuestionPaper } from "./types";

import { parseQuestionnaireMarkdown } from "./markdownPaperParser";

const clozeLabel = /(?:^|[^a-z])cloze(?:$|[^a-z])/i;
const choice = /^\(?[a-d]\)?$/i;

export function getObjectiveQuestionFormat(
  paper: QuestionPaper,
): "mcq" | "cloze" | "mixed" | null {
  if (paper.examType !== "objective") return null;

  const parsed = paper.parsedQuestions?.length
    ? paper.parsedQuestions
    : paper.markdownContent
      ? parseQuestionnaireMarkdown(paper.markdownContent)
      : [];

  if (parsed.length > 0) {
    const hasMcq = parsed.some((q) => Object.keys(q.options || {}).length > 0);
    const hasCloze = parsed.some(
      (q) => Object.keys(q.options || {}).length === 0,
    );
    if (hasMcq && hasCloze) return "mixed";
    if (hasCloze) return "cloze";
    return "mcq";
  }

  if (clozeLabel.test(paper.label) || clozeLabel.test(paper.title ?? ""))
    return "cloze";
  if (!paper.qpUrl?.startsWith("local://")) return "mcq";
  const keys = Object.values(paper.answerKey ?? {})
    .map((v) => v.trim())
    .filter(Boolean);
  if (!keys.some((key) => !choice.test(key))) return "mcq";
  return keys.some((key) => choice.test(key)) ? "mixed" : "cloze";
}

/** Classify whole papers only. Mixed MCQ sets and Mains stay in analytics. */
export function isClozeAttempt(
  attempt: Attempt,
  paper?: QuestionPaper | null,
): boolean {
  if (
    attempt.category === "mains" ||
    attempt.examType === "subjective" ||
    paper?.category === "mains" ||
    paper?.examType === "subjective"
  )
    return false;

  if (paper) {
    const format = getObjectiveQuestionFormat(paper);
    if (format === "cloze") return true;
    if (
      format === "mixed" ||
      paper.parsedQuestions?.length ||
      paper.markdownContent
    )
      return false;
  }

  // Older attempts may no longer have a matching paper.
  if (clozeLabel.test(attempt.paperLabel)) return true;
  const answers = Object.values(attempt.answers ?? {})
    .map((a) => a.selected?.trim())
    .filter((answer): answer is string => Boolean(answer));
  return (
    answers.length > 0 &&
    answers.every((answer) => !choice.test(answer) && answer !== "attempted")
  );
}
