import type { Attempt, QuestionPaper } from "./types";
import { inferPaperStream } from "./paperStream.ts";

export interface StreamProjectionMetrics {
  projectedScore: number;
  cutoffBenchmark: number;
  safetyBenchmark: number;
  cutoffMargin: number;
  safetyMargin: number;
  trendDelta: number | null;
  trendDeltaPct: number | null;
  recentAvgScore: number;
  priorAvgScore: number | null;
  isQualifying: boolean;
  isSafeBuffer: boolean;
  mockCount: number;
  recentWindowCount: number;
  averageMockAccuracy: number;
}

/**
 * Split sorted (newest-first) attempts into consistent recent vs prior windows.
 * Uses up to 5 recent items compared against up to 5 immediately prior items.
 */
export function splitRecentPriorWindow<T>(items: T[]): {
  recent: T[];
  prior: T[];
} {
  if (items.length <= 1) {
    return { recent: items, prior: [] };
  }
  const split = Math.min(5, Math.ceil(items.length / 2));
  return {
    recent: items.slice(0, split),
    prior: items.slice(split, split * 2),
  };
}

/**
 * Relative percentage change between a current metric and a prior baseline.
 * Returns null when prior baseline is missing or <= 0 (fallback denom used if supplied).
 */
export function computePercentDelta(
  current: number,
  prior: number | null,
  zeroBaselineFallbackDenom?: number,
): number | null {
  if (prior === null || !Number.isFinite(current) || !Number.isFinite(prior)) {
    return null;
  }
  const denom =
    Math.abs(prior) > 0.0001
      ? Math.abs(prior)
      : zeroBaselineFallbackDenom && zeroBaselineFallbackDenom > 0
        ? zeroBaselineFallbackDenom
        : 0;
  if (denom <= 0) return null;
  return Math.round(((current - prior) / denom) * 1000) / 10;
}

/**
 * Compute uniform GS / CSAT stream projection using the exact same recent window
 * for headline score, cutoff margins, and trend comparison.
 */
export function computeStreamProjectionMetrics(
  completedNewestFirst: Attempt[],
  targetStream: "GS" | "CSAT",
  cutoffBenchmark: number,
  safetyBenchmark: number,
): StreamProjectionMetrics | null {
  const mocks = completedNewestFirst.filter((a) => {
    if (a.mode !== "mock") return false;
    const stream =
      a.paperStream ||
      inferPaperStream({
        category: a.category,
        examType: a.examType,
        label: a.paperLabel,
        subject: a.paperLabel,
      }).paperStream;
    return stream === targetStream;
  });
  if (mocks.length === 0) return null;

  const { recent, prior } = splitRecentPriorWindow(mocks);
  const avgNorm = (arr: Attempt[]) =>
    Math.round(
      (arr.reduce(
        (s, m) => s + (m.maxScore > 0 ? (m.score / m.maxScore) * 200 : 0),
        0,
      ) /
        Math.max(1, arr.length)) *
        10,
    ) / 10;

  const recentAvgScore = avgNorm(recent);
  const priorAvgScore = prior.length > 0 ? avgNorm(prior) : null;
  const trendDelta =
    priorAvgScore !== null
      ? Math.round((recentAvgScore - priorAvgScore) * 10) / 10
      : null;
  const trendDeltaPct = computePercentDelta(recentAvgScore, priorAvgScore, 200);

  const cutoffMargin = Math.round((recentAvgScore - cutoffBenchmark) * 10) / 10;
  const safetyMargin = Math.round((recentAvgScore - safetyBenchmark) * 10) / 10;

  return {
    projectedScore: recentAvgScore,
    cutoffBenchmark,
    safetyBenchmark,
    cutoffMargin,
    safetyMargin,
    trendDelta,
    trendDeltaPct,
    recentAvgScore,
    priorAvgScore,
    isQualifying: recentAvgScore >= cutoffBenchmark,
    isSafeBuffer: recentAvgScore >= safetyBenchmark,
    mockCount: mocks.length,
    recentWindowCount: recent.length,
    averageMockAccuracy:
      Math.round(
        (recent.reduce((sum, m) => sum + (m.accuracyPct || 0), 0) /
          Math.max(1, recent.length)) *
          10,
      ) / 10,
  };
}

export function normalizeDiagnosticSubject(subj: string): string {
  const s = (subj || "").trim().toLowerCase();
  if (s.includes("polity") || s.includes("constitution")) return "Polity";
  if (s.includes("economy") || s.includes("economics")) return "Economy";
  if (s.includes("geography")) return "Geography";
  if (
    s.includes("history") ||
    s.includes("culture") ||
    s.includes("ancient") ||
    s.includes("modern")
  )
    return "History";
  if (
    s.includes("environment") ||
    s.includes("ecology") ||
    s.includes("biodiversity")
  )
    return "Environment";
  if (s.includes("science") || s.includes("tech")) return "Science & Tech";
  if (s.includes("csat") || s.includes("aptitude") || s.includes("reasoning"))
    return "CSAT";
  return "General Studies";
}

export function computeOverconfidenceMetrics(
  completedNewestFirst: Attempt[],
  papers: QuestionPaper[],
) {
  let totalSureAttempts = 0;
  let totalSureMistakes = 0;
  const subjectSureMistakes: Record<string, number> = {};

  completedNewestFirst.forEach((att) => {
    const matchedPaper = papers.find((p) => p.id === att.paperId);
    const paperSubject = normalizeDiagnosticSubject(
      matchedPaper?.subject || att.paperLabel || "",
    );

    if (att.answers) {
      Object.values(att.answers).forEach((ans) => {
        if (ans.confidence === "sure") {
          totalSureAttempts++;
          if (ans.isCorrect === false) {
            totalSureMistakes++;
            const subj = normalizeDiagnosticSubject(
              ans.subject || paperSubject,
            );
            subjectSureMistakes[subj] = (subjectSureMistakes[subj] || 0) + 1;
          }
        }
      });
    }
  });

  const calcRate = (slice: Attempt[]) => {
    let sureWrong = 0;
    let errs = 0;
    for (const att of slice) {
      errs += att.incorrect || 0;
      for (const ans of Object.values(att.answers || {})) {
        if (ans.confidence === "sure" && ans.isCorrect === false) {
          sureWrong++;
        }
      }
    }
    return errs > 0 ? Math.round((sureWrong / errs) * 100) : 0;
  };

  const { recent, prior } = splitRecentPriorWindow(completedNewestFirst);
  const recentRate = calcRate(recent);
  const priorRate = prior.length > 0 ? calcRate(prior) : null;
  const rateDelta = priorRate !== null ? recentRate - priorRate : null;

  const topBlindspotSubject = Object.entries(subjectSureMistakes).sort(
    (a, b) => b[1] - a[1],
  )[0];
  const marksLostToSureMistakes =
    Math.round(totalSureMistakes * 2.667 * 10) / 10;

  return {
    totalSureAttempts,
    totalSureMistakes,
    overconfidenceRate: recentRate,
    rateDelta,
    recentRate,
    priorRate,
    recentWindowCount: recent.length,
    marksLostToSureMistakes,
    topSubject: topBlindspotSubject ? topBlindspotSubject[0] : null,
    topSubjectCount: topBlindspotSubject ? topBlindspotSubject[1] : 0,
  };
}

export function computeNegativeLeakageMetrics(completedNewestFirst: Attempt[]) {
  const mocks = completedNewestFirst.filter((a) => a.mode === "mock");
  const sourceAttempts = mocks.length > 0 ? mocks : completedNewestFirst;

  const totalNegatives = sourceAttempts.reduce(
    (sum, a) => sum + (a.incorrect || 0),
    0,
  );
  const penaltyMarks =
    Math.round(
      sourceAttempts.reduce(
        (sum, a) => sum + (a.incorrect || 0) * (a.incorrectMarks || 0.667),
        0,
      ) * 10,
    ) / 10;

  const avgPen = (arr: Attempt[]) =>
    Math.round(
      (arr.reduce(
        (sum, a) => sum + (a.incorrect || 0) * (a.incorrectMarks || 0.667),
        0,
      ) /
        Math.max(1, arr.length)) *
        10,
    ) / 10;

  const { recent, prior } = splitRecentPriorWindow(sourceAttempts);
  const recentAvgPenaltyPerMock = avgPen(recent);
  const priorAvgPenaltyPerMock = prior.length > 0 ? avgPen(prior) : null;
  const penaltyDeltaPct = computePercentDelta(
    recentAvgPenaltyPerMock,
    priorAvgPenaltyPerMock,
    10,
  );

  const realizedScore = Math.round(
    sourceAttempts.reduce((sum, a) => sum + a.score, 0),
  );
  const cleanPotentialScore = Math.round(realizedScore + penaltyMarks);

  return {
    totalNegatives,
    penaltyMarks,
    avgPenaltyPerMock: recentAvgPenaltyPerMock,
    recentAvgPenaltyPerMock,
    priorAvgPenaltyPerMock,
    penaltyDeltaPct,
    recentWindowCount: recent.length,
    realizedScore,
    cleanPotentialScore,
    mockCount: sourceAttempts.length,
  };
}
