import type { ExamShuffleState, QuestionPaper } from "./types";

const DISPLAY_OPTION_LABELS = ["A", "B", "C", "D", "E", "F"];

/**
 * Matches options whose correctness depends on fixed positions
 * (e.g. "All of the above", "Both A and B", "None of these").
 * When any option in a question matches, its option order stays fixed
 * so shuffling never breaks question validity.
 */
const POSITIONAL_OPTION_RE =
  /\b(all\s+of\s+the\s+above|all\s+the\s+above|none\s+of\s+the\s+above|none\s+of\s+these|all\s+of\s+these|both\s+(?:option\s*)?\(?[a-d]\)?\s+(?:and|&)\s+\(?[a-d]\)?|either\s+(?:option\s*)?\(?[a-d]\)?\s+or\s+\(?[a-d]\)?|neither\s+(?:option\s*)?\(?[a-d]\)?\s+nor\s+\(?[a-d]\)?|\(?[a-d]\)?\s+and\s+\(?[a-d]\)?\s+above)\b/i;

function fisherYatesShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function canShufflePaper(paper?: QuestionPaper | null): boolean {
  if (!paper) return false;
  if (paper.parsedQuestions && paper.parsedQuestions.length > 0) {
    return (
      paper.parsedQuestions.length > 1 ||
      paper.parsedQuestions.some(
        (q) => q.options && Object.keys(q.options).length > 1,
      )
    );
  }
  return Boolean(paper.markdownContent && paper.markdownContent.trim().length > 0);
}

export function shouldKeepOptionsFixed(options?: Record<string, string>): boolean {
  if (!options) return true;
  const values = Object.values(options);
  if (values.length <= 1) return true;
  return values.some((val) => POSITIONAL_OPTION_RE.test(val || ""));
}

/**
 * Generates an ephemeral, non-mutating display permutation for a paper.
 * Original paper data, question numbers, answer keys, and explanations are
 * never modified and no duplicate paper is created.
 */
export function createExamShuffleState(
  paper: QuestionPaper,
  config?: {
    shuffleQuestions?: boolean;
    shuffleOptions?: boolean;
  },
): ExamShuffleState {
  const shuffleQuestions = config?.shuffleQuestions !== false;
  const shuffleOptions = config?.shuffleOptions !== false;

  const total = Math.max(
    paper.totalQuestions || 0,
    paper.parsedQuestions?.length || 0,
  );
  const baseOrder = Array.from({ length: total }, (_, idx) => idx + 1);
  const questionOrder =
    shuffleQuestions && baseOrder.length > 1
      ? fisherYatesShuffle(baseOrder)
      : baseOrder;

  const optionOrderByQuestion: Record<number, string[]> = {};
  if (paper.parsedQuestions && paper.parsedQuestions.length > 0) {
    for (const q of paper.parsedQuestions) {
      const keys = Object.keys(q.options || {})
        .map((k) => k.toUpperCase())
        .sort();
      if (keys.length > 1) {
        optionOrderByQuestion[q.questionNo] =
          shuffleOptions && !shouldKeepOptionsFixed(q.options)
            ? fisherYatesShuffle(keys)
            : keys;
      }
    }
  }

  return {
    enabled: true,
    questionOrder,
    optionOrderByQuestion,
    seed: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
  };
}

export function getQuestionOrderList(
  shuffleState: ExamShuffleState | null | undefined,
  totalQuestions: number,
): number[] {
  if (
    shuffleState?.enabled &&
    Array.isArray(shuffleState.questionOrder) &&
    shuffleState.questionOrder.length > 0
  ) {
    return shuffleState.questionOrder;
  }
  return Array.from({ length: totalQuestions }, (_, i) => i + 1);
}

/** 1-based visual position (e.g. Q1..QN) for an original question number. */
export function getDisplayPositionForQuestion(
  shuffleState: ExamShuffleState | null | undefined,
  origQNo: number,
  totalQuestions: number,
): number {
  if (!shuffleState?.enabled) return origQNo;
  const idx = shuffleState.questionOrder.indexOf(origQNo);
  if (idx >= 0) return idx + 1;
  return Math.min(Math.max(1, origQNo), Math.max(1, totalQuestions));
}

/** Returns the adjacent original questionNo in the current visual order. */
export function getAdjacentOriginalQuestion(
  shuffleState: ExamShuffleState | null | undefined,
  currentOrigQNo: number,
  delta: number,
  totalQuestions: number,
): number | null {
  const order = getQuestionOrderList(shuffleState, totalQuestions);
  const idx = order.indexOf(currentOrigQNo);
  if (idx < 0) return null;
  const nextIdx = idx + delta;
  if (nextIdx < 0 || nextIdx >= order.length) return null;
  return order[nextIdx];
}

/** Returns ordered original option keys for a question. */
export function getOrderedOptionKeys(
  shuffleState: ExamShuffleState | null | undefined,
  origQNo: number,
  options?: Record<string, string>,
): string[] {
  const available = Object.keys(options || {})
    .map((k) => k.toUpperCase())
    .sort();
  if (!shuffleState?.enabled) return available;
  const mapped = shuffleState.optionOrderByQuestion[origQNo];
  if (Array.isArray(mapped) && mapped.length === available.length) {
    const validSet = new Set(available);
    if (mapped.every((k) => validSet.has(k))) return mapped;
  }
  return available;
}

/**
 * Given an original option key (e.g. "C"), returns the visual letter
 * shown to the user (e.g. "A") when options are shuffled.
 */
export function getVisualOptionLabel(
  shuffleState: ExamShuffleState | null | undefined,
  origQNo: number,
  origOptKey: string | null | undefined,
  options?: Record<string, string>,
): string {
  if (!origOptKey) return "";
  const upper = origOptKey.toUpperCase();
  if (!shuffleState?.enabled) return upper;
  const order = getOrderedOptionKeys(shuffleState, origQNo, options);
  const idx = order.indexOf(upper);
  if (idx < 0) return upper;
  return DISPLAY_OPTION_LABELS[idx] || upper;
}

export function getDisplayOptionLetter(index: number): string {
  return DISPLAY_OPTION_LABELS[index] || String.fromCharCode(65 + index);
}
