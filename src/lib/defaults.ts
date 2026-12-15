import { isClozeAttempt } from "./attemptAnalytics";
import { Attempt, QuestionPaper, SubjectiveAssessment } from "./types";
import { SAMPLE_MARKDOWN_PAPER } from "../data/sampleMarkdownPaper";

export const SUBJECTIVE_ASSESSMENT_META: Record<
  SubjectiveAssessment,
  { label: string; fraction: number; description: string }
> = {
  strong: {
    label: "Strong match",
    fraction: 1,
    description: "Most key points and the required structure are present.",
  },
  partial: {
    label: "Partial match",
    fraction: 0.5,
    description:
      "Some important points are present, but the answer needs work.",
  },
  "needs-work": {
    label: "Needs work",
    fraction: 0,
    description: "The response misses most of the points in the explanation.",
  },
  "no-attempt": {
    label: "No attempt",
    fraction: 0,
    description: "Leave this at zero when the question was not attempted.",
  },
};

export function getSubjectiveAssessmentFraction(
  assessment?: SubjectiveAssessment,
): number {
  return assessment ? SUBJECTIVE_ASSESSMENT_META[assessment].fraction : 0;
}

/**
 * Returns true if an attempt is a Mistake Re-Test (which is only for review/practice
 * and excluded from official score pointers & projections).
 */
export function isRetestAttempt(
  attempt: Attempt,
  paper?: QuestionPaper | null,
): boolean {
  if (attempt.paperId?.startsWith("retest-")) return true;
  if (/^\[re-?test\]/i.test((attempt.paperLabel || "").trim())) return true;
  if (paper?.id?.startsWith("retest-")) return true;
  if (/^\[re-?test\]/i.test((paper?.title || paper?.label || "").trim()))
    return true;
  return false;
}

/**
 * Returns true only for completed, non-abandoned, non-retest Mock attempts.
 * Practice sessions, re-tests, and abandoned mocks (no finishedAt or 0 answered)
 * are excluded from all score KPIs, projections, and analytics pointers.
 */
export function isCompletedMockAttempt(
  attempt: Attempt,
  paper?: QuestionPaper | null,
): boolean {
  return (
    attempt.mode === "mock" &&
    Boolean(attempt.finishedAt) &&
    (attempt.answered || 0) > 0 &&
    !isRetestAttempt(attempt, paper)
  );
}

export function isOfficialMockAttempt(
  attempt: Attempt,
  paper?: QuestionPaper | null,
): boolean {
  return (
    isCompletedMockAttempt(attempt, paper) && !isClozeAttempt(attempt, paper)
  );
}

export function normalizeClozeText(text: string): string {
  if (!text) return "";
  return text
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface ClozeEvaluationResult {
  isCorrect: boolean | null;
  scoreFraction: number;
  partial?: boolean;
}

export function evaluateClozeMatch(
  userAnswer?: string | null,
  refAnswer?: string | null,
  explanation?: string | null,
): ClozeEvaluationResult {
  if (!userAnswer || !userAnswer.trim()) {
    return { isCorrect: null, scoreFraction: 0 };
  }

  const uNorm = normalizeClozeText(userAnswer);
  if (!uNorm) return { isCorrect: null, scoreFraction: 0 };

  const targets: string[] = [];
  if (refAnswer && refAnswer.trim()) {
    targets.push(refAnswer.trim());
    refAnswer.split(/\s*(?:\/|;|\bor\b)\s*/i).forEach((t) => {
      const trimmed = t.trim();
      if (trimmed && !targets.includes(trimmed)) targets.push(trimmed);
    });
  }

  // 1. Direct or substring match on reference answer variants
  for (const t of targets) {
    const tNorm = normalizeClozeText(t);
    if (!tNorm) continue;
    if (uNorm === tNorm) {
      return { isCorrect: true, scoreFraction: 1.0 };
    }
    if (tNorm.length >= 4 || /\d+/.test(tNorm)) {
      if (uNorm.includes(tNorm) || tNorm.includes(uNorm)) {
        return { isCorrect: true, scoreFraction: 1.0 };
      }
    }
  }

  // 2. Token overlap analysis against targets
  const uWords = new Set(uNorm.split(" ").filter((w) => w.length > 2));
  if (uWords.size > 0 && targets.length > 0) {
    for (const t of targets) {
      const tNorm = normalizeClozeText(t);
      const tWords = new Set(tNorm.split(" ").filter((w) => w.length > 2));
      if (tWords.size === 0) continue;
      let matchCount = 0;
      for (const w of uWords) {
        if (tWords.has(w)) matchCount++;
      }
      const recall = matchCount / tWords.size;
      const precision = matchCount / uWords.size;
      if (recall >= 0.75 || (recall >= 0.5 && precision >= 0.5)) {
        return { isCorrect: true, scoreFraction: 1.0 };
      }
      if (recall >= 0.4 || matchCount >= 2) {
        return { isCorrect: true, scoreFraction: 0.5, partial: true };
      }
    }
  }

  // 3. Fallback to explanation if reference answer was absent or uninformative
  if (explanation && (!refAnswer || refAnswer.trim().length < 3)) {
    const expNorm = normalizeClozeText(explanation);
    if (uNorm.length >= 4 && expNorm.includes(uNorm)) {
      return { isCorrect: true, scoreFraction: 1.0 };
    }
  }

  // If no reference answer or explanation exists at all, cannot evaluate automatically
  if (!refAnswer && !explanation) {
    return { isCorrect: null, scoreFraction: 0 };
  }

  return { isCorrect: false, scoreFraction: 0 };
}

export function parseAnswerKeyDetailed(text: string): {
  answers: Record<number, string>;
  explanations: Record<number, string>;
} {
  const answers: Record<number, string> = {};
  const explanations: Record<number, string> = {};
  if (!text) return { answers, explanations };

  // Supports:
  // 1. A """ explanation """
  // 2. 1971 census """ explanation """
  // 3. """ 1971 census """
  // 4. """ Answer: 1971 census \n Explanation: ... """
  // 5. 1. A / 1. 1971 census
  const pattern =
    /(?:^|\n)\s*(\d+)[\.\)\s\-\:\t]+(?:\s*([^\n\"“]+?))?(?:\s*[\"“]{3,}([\s\S]*?)[\"”]{3,})?(?=\s*(?:\n\s*\d+[\.\)\s\-\:\t]+|$))/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const qNo = parseInt(match[1], 10);
    const before = match[2]?.trim();
    const inside =
      match[3] !== undefined
        ? match[3].replace(/^[\"“”\s]+|[\"“”\s,]+$/g, "").trim()
        : undefined;

    if (inside !== undefined && inside.length > 0) {
      explanations[qNo] = inside;
    }

    if (before) {
      const upper = before.toUpperCase();
      answers[qNo] = ["A", "B", "C", "D"].includes(upper) ? upper : before;
    } else if (inside) {
      const ansMatch = inside.match(
        /^(?:Answer|Ans|Key|Reference|Correct\s*Answer)\s*[:\-]\s*([^\n]+)/i,
      );
      if (ansMatch) {
        const extracted = ansMatch[1].trim();
        const upper = extracted.toUpperCase();
        answers[qNo] = ["A", "B", "C", "D"].includes(upper) ? upper : extracted;
      } else if (!inside.includes("\n") && inside.length <= 120) {
        const upper = inside.toUpperCase();
        answers[qNo] = ["A", "B", "C", "D"].includes(upper) ? upper : inside;
      }
    }
  }
  return { answers, explanations };
}

export function parseAnswerKeyText(text: string): Record<number, string> {
  return parseAnswerKeyDetailed(text).answers;
}

export function parseAnswerKeyExplanations(
  text: string,
): Record<number, string> {
  return parseAnswerKeyDetailed(text).explanations;
}

export function formatTimeSeconds(seconds: number): string {
  if (isNaN(seconds) || seconds < 0) seconds = 0;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

/** Percentage of the available marks earned, including negative scores. */
export function getAttemptPercentage(
  attempt: Pick<Attempt, "score" | "maxScore">,
): number {
  if (!attempt.maxScore || attempt.maxScore <= 0) return 0;
  return Math.round((attempt.score / attempt.maxScore) * 1000) / 10;
}

/** Determine whether a paper or attempt is a CSAT (UPSC Prelims Paper-II) assessment */
export function isCsatPaper(
  paper?: {
    label?: string;
    title?: string;
    subject?: string;
    category?: string;
  } | null,
  attempt?: { paperLabel?: string; category?: string } | null,
): boolean {
  const category = (attempt?.category || paper?.category || "").toLowerCase();
  if (category === "mains") return false;
  const label = (
    attempt?.paperLabel ||
    paper?.label ||
    paper?.title ||
    ""
  ).toLowerCase();
  const subj = (paper?.subject || "").toLowerCase();
  return (
    label.includes("csat") ||
    label.includes("paper 2") ||
    label.includes("paper-2") ||
    label.includes("paper ii") ||
    subj.includes("csat")
  );
}

export interface PaperCutoffStatus {
  hasCutoff: boolean;
  isCsat: boolean;
  cutoffType: "percentage" | "marks";
  cutoffValue: number;
  cutoffCleared: boolean;
  badgeText: string;
}

export function getPaperCutoffStatus(
  paper?: QuestionPaper | null,
  attempt?: Attempt | null,
): PaperCutoffStatus | null {
  // Cutoff status & qualification tag must appear ONLY after a test is attempted
  if (!attempt) return null;

  // 1. Explicit cutoff configured on paper or attempt takes top precedence!
  const cutoffValue = paper?.cutoffValue ?? attempt?.cutoffValue;
  const cutoffType = paper?.cutoffType || attempt?.cutoffType || "percentage";
  const cutoffEnabled = Boolean(
    paper?.cutoffEnabled ||
    attempt?.cutoffEnabled ||
    (cutoffValue !== undefined &&
      Number.isFinite(cutoffValue) &&
      cutoffValue > 0),
  );

  if (
    cutoffEnabled &&
    cutoffValue !== undefined &&
    Number.isFinite(cutoffValue)
  ) {
    const measure = attempt
      ? cutoffType === "marks"
        ? attempt.score
        : getAttemptPercentage(attempt)
      : null;
    const cutoffCleared = measure !== null && measure >= cutoffValue;
    return {
      hasCutoff: true,
      isCsat: isCsatPaper(paper, attempt),
      cutoffType,
      cutoffValue,
      cutoffCleared,
      badgeText: cutoffCleared ? "Qualified" : "Not Qualified",
    };
  }

  // 2. In CSAT (if no custom cutoff configured), UPSC standard qualifying threshold is 33.33%
  const isCsat = isCsatPaper(paper, attempt);
  if (isCsat) {
    const cutoffValue = 33.33;
    const percentage = attempt ? getAttemptPercentage(attempt) : null;
    const cutoffCleared = percentage !== null && percentage >= cutoffValue;
    return {
      hasCutoff: true,
      isCsat: true,
      cutoffType: "percentage",
      cutoffValue: 33.33,
      cutoffCleared,
      badgeText: cutoffCleared ? "Qualified" : "Not Qualified",
    };
  }

  return null;
}

export function getStandardTimeMinutes(
  category?: string,
  examType?: string,
): number {
  return category === "prelims" || examType === "objective" ? 120 : 180;
}

export function hasAnswerKey(paper: QuestionPaper): boolean {
  if (paper.examType === "subjective") return false;
  if (paper.answerKey && Object.keys(paper.answerKey).length > 0) return true;
  if (paper.answerKeyText && paper.answerKeyText.trim().length > 0) return true;
  if (paper.akUrl && paper.akUrl.trim().length > 0) return true;
  return false;
}

export function hasSolution(paper: QuestionPaper): boolean {
  return Boolean(paper.exsUrl && paper.exsUrl.trim().length > 0);
}

const monthNames = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const twoDigits = (n: number) => String(n).padStart(2, "0");

export function formatCalendarDate(d: Date): string {
  return `${twoDigits(d.getDate())} ${monthNames[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatDateTime(value: string | Date): string {
  const dateOnly =
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const d = new Date(dateOnly ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return String(value);
  const day = formatCalendarDate(d);
  return dateOnly
    ? day
    : `${day} ${twoDigits(d.getHours())}:${twoDigits(d.getMinutes())}`;
}

// Available paper years in repository: 2026, 2025, 2024
export const SUPPORTED_YEARS = ["2026", "2025", "2024"];

/**
 * Helper to extract clean human-readable identifier from custom paper id
 */
export function formatCustomIdentifier(paperId: string): string {
  if (!paperId) return "";
  // Case 1: custom_userId_year_identifier
  const matchWithUser = paperId.match(/^custom_[a-f0-9]+_\d{4}_(.+)$/i);
  if (matchWithUser && matchWithUser[1]) {
    return matchWithUser[1]
      .replace(/_/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }
  // Case 2: custom_year_identifier_timestamp
  const matchWithTimestamp = paperId.match(/^custom_\d{4}_(.+)_[a-z0-9]+$/i);
  if (matchWithTimestamp && matchWithTimestamp[1]) {
    return matchWithTimestamp[1]
      .replace(/_/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }
  // Case 3: custom_identifier
  const matchGeneric = paperId.match(/^custom_(.+)$/i);
  if (matchGeneric && matchGeneric[1]) {
    return matchGeneric[1]
      .replace(/_/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return paperId;
}

/**
 * Helper to identify if a paper was uploaded by the user
 */
export function isUserUploadedPaper(paper: QuestionPaper): boolean {
  if (!paper || !paper.id) return false;
  return Boolean(
    paper.isCustom ||
    paper.userId ||
    paper.id.startsWith("custom_") ||
    paper.subject === "Custom Practice",
  );
}

/**
 * Helper to get the user-facing title for any paper.
 * For user-uploaded custom papers, guarantees that the user-entered Identifier / Name
 * is displayed rather than hardcoded presets like "2026 – GS I".
 */
export function getPaperDisplayTitle(paper: QuestionPaper): string {
  if (!paper) return "";
  if (isUserUploadedPaper(paper)) {
    // If paper.label or paper.title exists and is not the generic "2026 – GS I", use it
    if (
      paper.label &&
      !paper.label.match(/^\d{4}\s*–\s*(GS\s*I|GS\s*II\s*CSAT|Mains.*)$/i)
    ) {
      return paper.label;
    }
    if (
      paper.title &&
      !paper.title.match(/^\d{4}\s*–\s*(GS\s*I|GS\s*II\s*CSAT|Mains.*)$/i)
    ) {
      return paper.title;
    }
    // Extract identifier from id
    const fromId = formatCustomIdentifier(paper.id);
    if (fromId) return fromId;
  }
  return paper.label || `${paper.year} – ${paper.subject}`;
}

/** Returns a safe, human-readable filename for downloading a paper PDF. */
export function getPaperDownloadFilename(paper: QuestionPaper): string {
  const baseName = getPaperDisplayTitle(paper)
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .trim()
    .slice(0, 120);

  return `${baseName || "question-paper"}.pdf`;
}

/**
 * Checks if a question paper is part of the completely free tier.
 * Only 2026 Prelims papers (GS Paper I & CSAT Paper II) and all user-uploaded custom papers are free.
 * Official archival papers (2024, 2025, and all Mains papers) require Pro Vault access.
 */
export function isPaperFree(paper: QuestionPaper): boolean {
  if (isUserUploadedPaper(paper)) {
    return true;
  }
  return paper.year === "2026" && paper.category === "prelims";
}

// Comprehensive built-in papers with exact UPSC exam-specific rules
export const INITIAL_PAPERS: QuestionPaper[] = [
  SAMPLE_MARKDOWN_PAPER,
  {
    id: "2026_prelims_general_studies_paper_i",
    year: "2026",
    category: "prelims",
    examType: "objective",
    subject: "GS I",
    label: "2026 – Prelims GS I",
    totalQuestions: 100,
    totalMarks: 200,
    correctMarks: 2,
    incorrectMarks: 0.667,
    timeMinutes: 120,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2026/prelims/general_studies_paper_i.pdf",
    akUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/answer_keys/2026/prelims/general_studies_paper_i.txt",
    answerKey: {},
  },
  {
    id: "2026_prelims_general_studies_paper_ii",
    year: "2026",
    category: "prelims",
    examType: "objective",
    subject: "GS II CSAT",
    label: "2026 – Prelims GS II CSAT",
    totalQuestions: 80,
    totalMarks: 200,
    correctMarks: 2.5,
    incorrectMarks: 0.833,
    timeMinutes: 120,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2026/prelims/general_studies_paper_ii.pdf",
    akUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/answer_keys/2026/prelims/general_studies_paper_ii.txt",
    exsUrl: "/solutions/2026/prelims/general_studies_paper_ii.pdf",
    answerKey: {},
  },
  {
    id: "2026_mains_essay",
    year: "2026",
    category: "mains",
    examType: "subjective",
    subject: "Essay",
    label: "2026 – Mains Essay",
    totalQuestions: 2,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2026/mains/essay.pdf",
    answerKey: {},
  },
  {
    id: "2026_mains_general_studies_paper_i",
    year: "2026",
    category: "mains",
    examType: "subjective",
    subject: "Mains GS I",
    label: "2026 – Mains GS I",
    totalQuestions: 20,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2026/mains/general_studies_paper_i.pdf",
    answerKey: {},
  },
  {
    id: "2026_mains_general_studies_paper_ii",
    year: "2026",
    category: "mains",
    examType: "subjective",
    subject: "Mains GS II",
    label: "2026 – Mains GS II",
    totalQuestions: 20,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2026/mains/general_studies_paper_ii.pdf",
    answerKey: {},
  },
  {
    id: "2026_mains_general_studies_paper_iii",
    year: "2026",
    category: "mains",
    examType: "subjective",
    subject: "Mains GS III",
    label: "2026 – Mains GS III",
    totalQuestions: 20,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2026/mains/general_studies_paper_iii.pdf",
    answerKey: {},
  },
  {
    id: "2026_mains_general_studies_paper_iv",
    year: "2026",
    category: "mains",
    examType: "subjective",
    subject: "Mains GS IV (Ethics)",
    label: "2026 – Mains GS IV (Ethics)",
    totalQuestions: 19,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2026/mains/general_studies_paper_iv.pdf",
    answerKey: {},
  },
  {
    id: "2026_mains_geography_paper_i",
    year: "2026",
    category: "mains",
    examType: "subjective",
    subject: "Geography Paper I",
    label: "2026 – Mains Geography Paper I",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2026/mains/geography_paper_i.pdf",
    answerKey: {},
  },
  {
    id: "2026_mains_geography_paper_ii",
    year: "2026",
    category: "mains",
    examType: "subjective",
    subject: "Geography Paper II",
    label: "2026 – Mains Geography Paper II",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2026/mains/geography_paper_ii.pdf",
    answerKey: {},
  },
  {
    id: "2026_mains_gujarati_compulsory",
    year: "2026",
    category: "mains",
    examType: "subjective",
    subject: "Gujarati (Compulsory)",
    label: "2026 – Mains Gujarati (Compulsory)",
    totalQuestions: 6,
    totalMarks: 300,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2026/mains/gujarati_compulsory.pdf",
    answerKey: {},
  },
  {
    id: "2026_mains_gujarati_literature_paper_i",
    year: "2026",
    category: "mains",
    examType: "subjective",
    subject: "Gujarati Lit Paper I",
    label: "2026 – Mains Gujarati Lit Paper I",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2026/mains/gujarati_literature_paper_i.pdf",
    answerKey: {},
  },
  {
    id: "2026_mains_gujarati_literature_paper_ii",
    year: "2026",
    category: "mains",
    examType: "subjective",
    subject: "Gujarati Lit Paper II",
    label: "2026 – Mains Gujarati Lit Paper II",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2026/mains/gujarati_literature_paper_ii.pdf",
    answerKey: {},
  },
  {
    id: "2026_mains_political_science_and_international_relations_paper_i",
    year: "2026",
    category: "mains",
    examType: "subjective",
    subject: "PSIR Paper I",
    label: "2026 – Mains PSIR Paper I",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2026/mains/political_science_and_international_relations_paper_i.pdf",
    answerKey: {},
  },
  {
    id: "2026_mains_political_science_and_international_relations_paper_ii",
    year: "2026",
    category: "mains",
    examType: "subjective",
    subject: "PSIR Paper II",
    label: "2026 – Mains PSIR Paper II",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2026/mains/political_science_and_international_relations_paper_ii.pdf",
    answerKey: {},
  },
  {
    id: "2026_mains_sociology_paper_i",
    year: "2026",
    category: "mains",
    examType: "subjective",
    subject: "Sociology Paper I",
    label: "2026 – Mains Sociology Paper I",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2026/mains/sociology_paper_i.pdf",
    answerKey: {},
  },
  {
    id: "2026_mains_sociology_paper_ii",
    year: "2026",
    category: "mains",
    examType: "subjective",
    subject: "Sociology Paper II",
    label: "2026 – Mains Sociology Paper II",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2026/mains/sociology_paper_ii.pdf",
    answerKey: {},
  },
  {
    id: "2025_prelims_general_studies_paper_i",
    year: "2025",
    category: "prelims",
    examType: "objective",
    subject: "GS I",
    label: "2025 – Prelims GS I",
    totalQuestions: 100,
    totalMarks: 200,
    correctMarks: 2,
    incorrectMarks: 0.667,
    timeMinutes: 120,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2025/prelims/general_studies_paper_i.pdf",
    akUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/answer_keys/2025/prelims/general_studies_paper_i.txt",
    answerKey: {},
  },
  {
    id: "2025_prelims_general_studies_paper_ii",
    year: "2025",
    category: "prelims",
    examType: "objective",
    subject: "GS II CSAT",
    label: "2025 – Prelims GS II CSAT",
    totalQuestions: 80,
    totalMarks: 200,
    correctMarks: 2.5,
    incorrectMarks: 0.833,
    timeMinutes: 120,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2025/prelims/general_studies_paper_ii.pdf",
    akUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/answer_keys/2025/prelims/general_studies_paper_ii.txt",
    exsUrl: "/solutions/2025/prelims/general_studies_paper_ii.pdf",
    answerKey: {},
  },
  {
    id: "2025_mains_essay",
    year: "2025",
    category: "mains",
    examType: "subjective",
    subject: "Essay",
    label: "2025 – Mains Essay",
    totalQuestions: 2,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2025/mains/essay.pdf",
    answerKey: {},
  },
  {
    id: "2025_mains_general_studies_paper_i",
    year: "2025",
    category: "mains",
    examType: "subjective",
    subject: "Mains GS I",
    label: "2025 – Mains GS I",
    totalQuestions: 20,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2025/mains/general_studies_paper_i.pdf",
    answerKey: {},
  },
  {
    id: "2025_mains_general_studies_paper_ii",
    year: "2025",
    category: "mains",
    examType: "subjective",
    subject: "Mains GS II",
    label: "2025 – Mains GS II",
    totalQuestions: 20,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2025/mains/general_studies_paper_ii.pdf",
    answerKey: {},
  },
  {
    id: "2025_mains_general_studies_paper_iii",
    year: "2025",
    category: "mains",
    examType: "subjective",
    subject: "Mains GS III",
    label: "2025 – Mains GS III",
    totalQuestions: 20,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2025/mains/general_studies_paper_iii.pdf",
    answerKey: {},
  },
  {
    id: "2025_mains_general_studies_paper_iv",
    year: "2025",
    category: "mains",
    examType: "subjective",
    subject: "Mains GS IV (Ethics)",
    label: "2025 – Mains GS IV (Ethics)",
    totalQuestions: 19,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2025/mains/general_studies_paper_iv.pdf",
    answerKey: {},
  },
  {
    id: "2025_mains_geography_paper_i",
    year: "2025",
    category: "mains",
    examType: "subjective",
    subject: "Geography Paper I",
    label: "2025 – Mains Geography Paper I",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2025/mains/geography_paper_i.pdf",
    answerKey: {},
  },
  {
    id: "2025_mains_geography_paper_ii",
    year: "2025",
    category: "mains",
    examType: "subjective",
    subject: "Geography Paper II",
    label: "2025 – Mains Geography Paper II",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2025/mains/geography_paper_ii.pdf",
    answerKey: {},
  },
  {
    id: "2025_mains_gujarati_compulsory",
    year: "2025",
    category: "mains",
    examType: "subjective",
    subject: "Gujarati (Compulsory)",
    label: "2025 – Mains Gujarati (Compulsory)",
    totalQuestions: 6,
    totalMarks: 300,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2025/mains/gujarati_compulsory.pdf",
    answerKey: {},
  },
  {
    id: "2025_mains_gujarati_literature_paper_i",
    year: "2025",
    category: "mains",
    examType: "subjective",
    subject: "Gujarati Lit Paper I",
    label: "2025 – Mains Gujarati Lit Paper I",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2025/mains/gujarati_literature_paper_i.pdf",
    answerKey: {},
  },
  {
    id: "2025_mains_gujarati_literature_paper_ii",
    year: "2025",
    category: "mains",
    examType: "subjective",
    subject: "Gujarati Lit Paper II",
    label: "2025 – Mains Gujarati Lit Paper II",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2025/mains/gujarati_literature_paper_ii.pdf",
    answerKey: {},
  },
  {
    id: "2025_mains_political_science_and_international_relation_paper_i",
    year: "2025",
    category: "mains",
    examType: "subjective",
    subject: "PSIR Paper I",
    label: "2025 – Mains PSIR Paper I",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2025/mains/political_science_and_international_relation_paper_i.pdf",
    answerKey: {},
  },
  {
    id: "2025_mains_political_science_and_international_relation_paper_ii",
    year: "2025",
    category: "mains",
    examType: "subjective",
    subject: "PSIR Paper II",
    label: "2025 – Mains PSIR Paper II",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2025/mains/political_science_and_international_relation_paper_ii.pdf",
    answerKey: {},
  },
  {
    id: "2025_mains_sociology_paper_i",
    year: "2025",
    category: "mains",
    examType: "subjective",
    subject: "Sociology Paper I",
    label: "2025 – Mains Sociology Paper I",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2025/mains/sociology_paper_i.pdf",
    answerKey: {},
  },
  {
    id: "2025_mains_sociology_paper_ii",
    year: "2025",
    category: "mains",
    examType: "subjective",
    subject: "Sociology Paper II",
    label: "2025 – Mains Sociology Paper II",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2025/mains/sociology_paper_ii.pdf",
    answerKey: {},
  },
  {
    id: "2024_prelims_general_studies_paper_i",
    year: "2024",
    category: "prelims",
    examType: "objective",
    subject: "GS I",
    label: "2024 – Prelims GS I",
    totalQuestions: 100,
    totalMarks: 200,
    correctMarks: 2,
    incorrectMarks: 0.667,
    timeMinutes: 120,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2024/prelims/general_studies_paper_i.pdf",
    answerKey: {},
  },
  {
    id: "2024_prelims_general_studies_paper_ii",
    year: "2024",
    category: "prelims",
    examType: "objective",
    subject: "GS II CSAT",
    label: "2024 – Prelims GS II CSAT",
    totalQuestions: 80,
    totalMarks: 200,
    correctMarks: 2.5,
    incorrectMarks: 0.833,
    timeMinutes: 120,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2024/prelims/general_studies_paper_ii.pdf",
    answerKey: {},
  },
  {
    id: "2024_mains_essay",
    year: "2024",
    category: "mains",
    examType: "subjective",
    subject: "Essay",
    label: "2024 – Mains Essay",
    totalQuestions: 2,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2024/mains/essay.pdf",
    answerKey: {},
  },
  {
    id: "2024_mains_general_studies_paper_i",
    year: "2024",
    category: "mains",
    examType: "subjective",
    subject: "Mains GS I",
    label: "2024 – Mains GS I",
    totalQuestions: 20,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2024/mains/general_studies_paper_i.pdf",
    answerKey: {},
  },
  {
    id: "2024_mains_general_studies_paper_ii",
    year: "2024",
    category: "mains",
    examType: "subjective",
    subject: "Mains GS II",
    label: "2024 – Mains GS II",
    totalQuestions: 20,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2024/mains/general_studies_paper_ii.pdf",
    answerKey: {},
  },
  {
    id: "2024_mains_general_studies_paper_iii",
    year: "2024",
    category: "mains",
    examType: "subjective",
    subject: "Mains GS III",
    label: "2024 – Mains GS III",
    totalQuestions: 20,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2024/mains/general_studies_paper_iii.pdf",
    answerKey: {},
  },
  {
    id: "2024_mains_general_studies_paper_iv",
    year: "2024",
    category: "mains",
    examType: "subjective",
    subject: "Mains GS IV (Ethics)",
    label: "2024 – Mains GS IV (Ethics)",
    totalQuestions: 19,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2024/mains/general_studies_paper_iv.pdf",
    answerKey: {},
  },
  {
    id: "2024_mains_geography_paper_i",
    year: "2024",
    category: "mains",
    examType: "subjective",
    subject: "Geography Paper I",
    label: "2024 – Mains Geography Paper I",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2024/mains/geography_paper_i.pdf",
    answerKey: {},
  },
  {
    id: "2024_mains_geography_paper_ii",
    year: "2024",
    category: "mains",
    examType: "subjective",
    subject: "Geography Paper II",
    label: "2024 – Mains Geography Paper II",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2024/mains/geography_paper_ii.pdf",
    answerKey: {},
  },
  {
    id: "2024_mains_gujarati_compulsory",
    year: "2024",
    category: "mains",
    examType: "subjective",
    subject: "Gujarati (Compulsory)",
    label: "2024 – Mains Gujarati (Compulsory)",
    totalQuestions: 6,
    totalMarks: 300,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2024/mains/gujarati_compulsory.pdf",
    answerKey: {},
  },
  {
    id: "2024_mains_gujarati_literature_paper_i",
    year: "2024",
    category: "mains",
    examType: "subjective",
    subject: "Gujarati Lit Paper I",
    label: "2024 – Mains Gujarati Lit Paper I",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2024/mains/gujarati_literature_paper_i.pdf",
    answerKey: {},
  },
  {
    id: "2024_mains_gujarati_literature_paper_ii",
    year: "2024",
    category: "mains",
    examType: "subjective",
    subject: "Gujarati Lit Paper II",
    label: "2024 – Mains Gujarati Lit Paper II",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2024/mains/gujarati_literature_paper_ii.pdf",
    answerKey: {},
  },
  {
    id: "2024_mains_political_science_and_international_relations_paper_i",
    year: "2024",
    category: "mains",
    examType: "subjective",
    subject: "PSIR Paper I",
    label: "2024 – Mains PSIR Paper I",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2024/mains/political_science_and_international_relations_paper_i.pdf",
    answerKey: {},
  },
  {
    id: "2024_mains_political_science_and_international_relations_paper_ii",
    year: "2024",
    category: "mains",
    examType: "subjective",
    subject: "PSIR Paper II",
    label: "2024 – Mains PSIR Paper II",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2024/mains/political_science_and_international_relations_paper_ii.pdf",
    answerKey: {},
  },
  {
    id: "2024_mains_sociology_paper_i",
    year: "2024",
    category: "mains",
    examType: "subjective",
    subject: "Sociology Paper I",
    label: "2024 – Mains Sociology Paper I",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2024/mains/sociology_paper_i.pdf",
    answerKey: {},
  },
  {
    id: "2024_mains_sociology_paper_ii",
    year: "2024",
    category: "mains",
    examType: "subjective",
    subject: "Sociology Paper II",
    label: "2024 – Mains Sociology Paper II",
    totalQuestions: 8,
    totalMarks: 250,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 180,
    qpUrl:
      "https://ysfxntczlyomrpiuutmo.supabase.co/storage/v1/object/public/papers/papers/2024/mains/sociology_paper_ii.pdf",
    answerKey: {},
  },
];
