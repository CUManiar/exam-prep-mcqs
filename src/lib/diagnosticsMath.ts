import type { Attempt, QuestionPaper } from "./types";
import { inferPaperStream } from "./paperStream.ts";

export type UpscCutoffCategory = "UR" | "EWS" | "OBC" | "SC" | "ST";

export interface UpscCategoryBenchmark {
  category: UpscCutoffCategory;
  label: string;
  cutoff: number;
  borderlineLow: number;
  borderlineHigh: number;
  safe: number;
  note: string;
}

/**
 * Calibrated from official UPSC CSE Prelims GS Paper-I cutoffs (2019-2025):
 * UR 2025 reached 92.66 (range 87.54-92.66 ex-2023), EWS 92.00, OBC 89.34, SC 84.00, ST 82.66.
 */
export const UPSC_CATEGORY_BENCHMARKS: Record<
  UpscCutoffCategory,
  UpscCategoryBenchmark
> = {
  UR: {
    category: "UR",
    label: "UR",
    cutoff: 93,
    borderlineLow: 88,
    borderlineHigh: 96,
    safe: 105,
    note: "2025 UR cutoff was 92.66",
  },
  EWS: {
    category: "EWS",
    label: "EWS",
    cutoff: 92,
    borderlineLow: 86,
    borderlineHigh: 95,
    safe: 104,
    note: "2025 EWS cutoff was 92.00",
  },
  OBC: {
    category: "OBC",
    label: "OBC",
    cutoff: 90,
    borderlineLow: 85,
    borderlineHigh: 93,
    safe: 102,
    note: "2025 OBC cutoff was 89.34",
  },
  SC: {
    category: "SC",
    label: "SC",
    cutoff: 84,
    borderlineLow: 79,
    borderlineHigh: 87,
    safe: 96,
    note: "2025 SC cutoff was 84.00",
  },
  ST: {
    category: "ST",
    label: "ST",
    cutoff: 83,
    borderlineLow: 74,
    borderlineHigh: 86,
    safe: 95,
    note: "2025 ST cutoff was 82.66",
  },
};

export type GsCutoffBandStatus =
  "below" | "borderline" | "likely-clear" | "safe";

export function evaluateGsCutoffBand(
  score: number,
  category: UpscCutoffCategory = "UR",
): {
  status: GsCutoffBandStatus;
  label: string;
  benchmark: UpscCategoryBenchmark;
} {
  const benchmark =
    UPSC_CATEGORY_BENCHMARKS[category] || UPSC_CATEGORY_BENCHMARKS.UR;
  if (score >= benchmark.safe) {
    return { status: "safe", label: "Safe", benchmark };
  }
  if (score >= benchmark.borderlineHigh) {
    return { status: "likely-clear", label: "Likely Clear", benchmark };
  }
  if (score >= benchmark.borderlineLow) {
    return { status: "borderline", label: "Borderline", benchmark };
  }
  return { status: "below", label: "Below", benchmark };
}

export interface StreamProjectionMetrics {
  predictedScore: number;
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
  priorWindowCount: number;
  averageMockAccuracy: number;
}

export interface ReliabilitySample {
  value: number;
  /** Statistical sample weight in [0.25, 1.0] based on mock question count vs full paper. */
  reliability: number;
}

/**
 * Split sorted (newest-first) attempts into 3-item recent vs prior baseline windows
 * (falling back to 1 when fewer than 4 attempts exist).
 */
export function splitRecentPriorWindow<T>(items: T[]): {
  recent: T[];
  prior: T[];
} {
  if (items.length <= 1) {
    return { recent: items, prior: [] };
  }
  const split = items.length >= 4 ? 3 : 1;
  return {
    recent: items.slice(0, split),
    prior: items.slice(split, split * 2),
  };
}

/**
 * Statistical reliability weight based on questions in the paper vs a full paper
 * (100 Qs for GS, 80 Qs for CSAT). Inclusive of sectional/topical tests while
 * preventing small 10-25 Q quizzes from distorting full-paper forecasts.
 */
export function computeQuestionReliability(
  questionCount: number,
  standardFullQuestions: number,
): number {
  if (!Number.isFinite(questionCount) || questionCount <= 0) return 0.5;
  const ratio = questionCount / Math.max(1, standardFullQuestions);
  return Math.max(0.25, Math.min(1, ratio));
}

/**
 * Reliability-weighted mean of samples.
 */
export function computeReliabilityWeightedMean(
  samples: ReliabilitySample[],
): number {
  if (samples.length === 0) return 0;
  let wSum = 0;
  let vSum = 0;
  for (const s of samples) {
    const w = Math.max(0.05, s.reliability);
    wSum += w;
    vSum += w * s.value;
  }
  return Math.round((vSum / Math.max(0.05, wSum)) * 10) / 10;
}

/**
 * Inclusive forecasting engine: Reliability-Weighted EWMA + Damped WLS Trend
 * over up to the latest 8 observations (newest-first).
 * - Decays older mocks smoothly (`decay = 0.72` per step)
 * - Weights each test by sample size reliability (`[0.25..1.0]`)
 * - Adds a damped weighted linear regression slope (horizon = 1.2 steps)
 *   clamped cleanly to `[minVal, maxVal]` so sharp recoveries respond without overshoot.
 */
export function computeEwmaDampedPrediction(
  samplesNewestFirst: ReliabilitySample[],
  options: {
    decay?: number;
    damping?: number;
    maxTrendDelta?: number;
    minVal?: number;
    maxVal?: number;
    maxWindow?: number;
  } = {},
): number {
  const {
    decay = 0.72,
    damping = 1.15,
    maxTrendDelta = 15,
    minVal = -Infinity,
    maxVal = Infinity,
    maxWindow = 8,
  } = options;

  const active = samplesNewestFirst.slice(0, maxWindow);
  if (active.length === 0) return 0;

  const weighted = active.map((s, idx) => ({
    value: s.value,
    t: active.length - 1 - idx, // chronological index: oldest = 0, newest = k - 1
    w: Math.pow(decay, idx) * Math.max(0.1, s.reliability),
  }));

  const wSum = weighted.reduce((acc, item) => acc + item.w, 0);
  if (wSum <= 0) return 0;

  const ewma =
    weighted.reduce((acc, item) => acc + item.w * item.value, 0) / wSum;

  let trendAdjustment = 0;
  if (weighted.length >= 3) {
    const tBar =
      weighted.reduce((acc, item) => acc + item.w * item.t, 0) / wSum;
    let num = 0;
    let den = 0;
    for (const item of weighted) {
      const dt = item.t - tBar;
      num += item.w * dt * (item.value - ewma);
      den += item.w * dt * dt;
    }
    const slope = den > 1e-6 ? num / den : 0;
    trendAdjustment = Math.max(
      -maxTrendDelta,
      Math.min(maxTrendDelta, slope * damping),
    );
  }

  const raw = Math.max(minVal, Math.min(maxVal, ewma + trendAdjustment));
  return Math.round(raw * 10) / 10;
}

/**
 * Relative percentage change between a current metric and a prior baseline.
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
 * Compute inclusive Was -> Now -> Predicted metrics across variable-mark and
 * variable-length GS and CSAT mocks.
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

  const fullQs = targetStream === "CSAT" ? 80 : 100;
  const toSample = (a: Attempt): ReliabilitySample => ({
    value: a.maxScore > 0 ? (a.score / a.maxScore) * 200 : 0,
    reliability: computeQuestionReliability(
      a.totalQuestions || a.answered || fullQs,
      fullQs,
    ),
  });

  const { recent, prior } = splitRecentPriorWindow(mocks);
  const recentAvgScore = computeReliabilityWeightedMean(recent.map(toSample));
  const priorAvgScore =
    prior.length > 0
      ? computeReliabilityWeightedMean(prior.map(toSample))
      : null;

  const predictedScore = computeEwmaDampedPrediction(mocks.map(toSample), {
    decay: 0.72,
    damping: 1.15,
    maxTrendDelta: 15,
    minVal: -66.7,
    maxVal: 200,
    maxWindow: 8,
  });

  const trendDelta =
    priorAvgScore !== null
      ? Math.round((recentAvgScore - priorAvgScore) * 10) / 10
      : null;
  const trendDeltaPct = computePercentDelta(recentAvgScore, priorAvgScore, 200);

  const cutoffMargin = Math.round((predictedScore - cutoffBenchmark) * 10) / 10;
  const safetyMargin = Math.round((predictedScore - safetyBenchmark) * 10) / 10;

  return {
    predictedScore,
    cutoffBenchmark,
    safetyBenchmark,
    cutoffMargin,
    safetyMargin,
    trendDelta,
    trendDeltaPct,
    recentAvgScore,
    priorAvgScore,
    isQualifying: predictedScore >= cutoffBenchmark,
    isSafeBuffer: predictedScore >= safetyBenchmark,
    mockCount: mocks.length,
    recentWindowCount: recent.length,
    priorWindowCount: prior.length,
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

  const toSureSample = (att: Attempt): ReliabilitySample => {
    const errs = att.incorrect || 0;
    let sureWrong = 0;
    for (const ans of Object.values(att.answers || {})) {
      if (ans.confidence === "sure" && ans.isCorrect === false) {
        sureWrong++;
      }
    }
    return {
      value: errs > 0 ? Math.round((sureWrong / errs) * 100) : 0,
      reliability: errs > 0 ? Math.max(0.25, Math.min(1, errs / 20)) : 0.25,
    };
  };

  const calcAggregateRate = (slice: Attempt[]) => {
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
  const recentRate = calcAggregateRate(recent);
  const priorRate = prior.length > 0 ? calcAggregateRate(prior) : null;
  const predictedRate = Math.round(
    computeEwmaDampedPrediction(completedNewestFirst.map(toSureSample), {
      decay: 0.72,
      damping: 1.15,
      maxTrendDelta: 8,
      minVal: 0,
      maxVal: 100,
      maxWindow: 8,
    }),
  );
  const rateDelta = priorRate !== null ? recentRate - priorRate : null;

  const topBlindspotSubject = Object.entries(subjectSureMistakes).sort(
    (a, b) => b[1] - a[1],
  )[0];
  const marksLostToSureMistakes =
    Math.round(totalSureMistakes * 2.667 * 10) / 10;

  return {
    totalSureAttempts,
    totalSureMistakes,
    predictedRate,
    recentRate,
    priorRate,
    rateDelta,
    recentWindowCount: recent.length,
    priorWindowCount: prior.length,
    marksLostToSureMistakes,
    topSubject: topBlindspotSubject ? topBlindspotSubject[0] : null,
    topSubjectCount: topBlindspotSubject ? topBlindspotSubject[1] : 0,
  };
}

export function computeNegativeLeakageMetrics(completedNewestFirst: Attempt[]) {
  const mocks = completedNewestFirst.filter((a) => a.mode === "mock");
  const sourceAttempts = mocks.length > 0 ? mocks : completedNewestFirst;

  const attemptPenalty = (a: Attempt) =>
    Math.round((a.incorrect || 0) * (a.incorrectMarks || 0.667) * 10) / 10;
  const toPenaltySample = (a: Attempt): ReliabilitySample => ({
    value: attemptPenalty(a),
    reliability: computeQuestionReliability(
      a.totalQuestions || a.answered || 100,
      100,
    ),
  });

  const totalNegatives = sourceAttempts.reduce(
    (sum, a) => sum + (a.incorrect || 0),
    0,
  );
  const penaltyMarks =
    Math.round(
      sourceAttempts.reduce((sum, a) => sum + attemptPenalty(a), 0) * 10,
    ) / 10;

  const { recent, prior } = splitRecentPriorWindow(sourceAttempts);
  const recentAvgPenaltyPerMock = computeReliabilityWeightedMean(
    recent.map(toPenaltySample),
  );
  const priorAvgPenaltyPerMock =
    prior.length > 0
      ? computeReliabilityWeightedMean(prior.map(toPenaltySample))
      : null;

  const predictedPenaltyPerMock = computeEwmaDampedPrediction(
    sourceAttempts.map(toPenaltySample),
    {
      decay: 0.72,
      damping: 1.15,
      maxTrendDelta: 2,
      minVal: 0,
      maxVal: 66.7,
      maxWindow: 8,
    },
  );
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
    predictedPenaltyPerMock,
    recentAvgPenaltyPerMock,
    priorAvgPenaltyPerMock,
    penaltyDeltaPct,
    recentWindowCount: recent.length,
    priorWindowCount: prior.length,
    realizedScore,
    cleanPotentialScore,
    mockCount: sourceAttempts.length,
  };
}
