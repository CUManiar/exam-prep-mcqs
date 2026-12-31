"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Attempt, QuestionPaper } from "../../lib/types";
import { isOfficialMockAttempt } from "../../lib/defaults";
import {
  computeEwmaDampedPrediction,
  computeNegativeLeakageMetrics,
  computeOverconfidenceMetrics,
  computeQuestionReliability,
  computeStreamProjectionMetrics,
  evaluateGsCutoffBand,
  normalizeDiagnosticSubject,
  UPSC_CATEGORY_BENCHMARKS,
  UpscCutoffCategory,
} from "../../lib/diagnosticsMath";
import {
  AlertTriangle,
  ChevronDown,
  Info,
  Target,
  TrendingDown,
  Zap,
} from "lucide-react";

interface StrategicDiagnosticsWidgetProps {
  attempts: Attempt[];
  papers: QuestionPaper[];
}

const normalizeSubject = normalizeDiagnosticSubject;

type CardId = "gs" | "csat" | "overconfidence" | "negative" | "rolling";

interface ForecastRangeBarConfig {
  min: number;
  max: number;
  cutoff: number;
  safe: number;
  value: number;
  cutoffLabel: string;
  safeLabel: string;
  tone: "safe" | "borderline" | "risk";
  inverted?: boolean;
}

interface DiagnosticCardConfig {
  id: CardId;
  label: string;
  accentBorder: string;
  iconWrap: string;
  infoHoverColor: string;
  icon: typeof Target;
  mainValue: ReactNode;
  rangeBar?: ForecastRangeBarConfig | null;
  trend?: {
    tone: "good" | "bad" | "neutral";
    badgeText: string;
    comparisonText: string;
  } | null;
  subline: ReactNode;
  detailTitle: string;
  detailHeaderRight: string;
  detailDescription: string;
  detailRows: Array<{ label: string; value: string; valueClass?: string }>;
  detailTip: string;
  detailTipClass: string;
  detailMethodNote?: string;
  popoverAlign: "left" | "center" | "right";
}

function ForecastRangeBar({
  bar,
  dark = false,
}: {
  bar: ForecastRangeBarConfig;
  dark?: boolean;
}) {
  const span = Math.max(1, bar.max - bar.min);
  const clampPct = (v: number) =>
    Math.min(100, Math.max(0, ((v - bar.min) / span) * 100));
  const cutoffPct = clampPct(bar.cutoff);
  const safePct = clampPct(bar.safe);
  const valuePct = clampPct(bar.value);

  const dotColor =
    bar.tone === "safe"
      ? "bg-emerald-500 ring-emerald-200"
      : bar.tone === "borderline"
        ? "bg-amber-500 ring-amber-200"
        : "bg-rose-500 ring-rose-200";

  const leftEdge = Math.min(cutoffPct, safePct);
  const rightEdge = Math.max(cutoffPct, safePct);

  return (
    <div className="space-y-1">
      <div
        className={`relative h-2 w-full rounded-full overflow-hidden ${
          dark ? "bg-slate-800" : "bg-slate-100"
        }`}
      >
        {/* Left zone */}
        <div
          className={`absolute inset-y-0 left-0 ${
            bar.inverted
              ? dark
                ? "bg-emerald-500/35"
                : "bg-emerald-200/85"
              : dark
                ? "bg-rose-500/35"
                : "bg-rose-200/80"
          }`}
          style={{ width: `${leftEdge}%` }}
        />
        {/* Middle / borderline zone */}
        <div
          className={`absolute inset-y-0 ${
            dark ? "bg-amber-500/35" : "bg-amber-200/85"
          }`}
          style={{
            left: `${leftEdge}%`,
            width: `${Math.max(0, rightEdge - leftEdge)}%`,
          }}
        />
        {/* Right zone */}
        <div
          className={`absolute inset-y-0 right-0 ${
            bar.inverted
              ? dark
                ? "bg-rose-500/35"
                : "bg-rose-200/80"
              : dark
                ? "bg-emerald-500/35"
                : "bg-emerald-200/85"
          }`}
          style={{ left: `${rightEdge}%` }}
        />
        {/* Threshold vertical ticks */}
        <div
          className={`absolute inset-y-0 w-px ${dark ? "bg-slate-300/80" : "bg-slate-500/70"}`}
          style={{ left: `${leftEdge}%` }}
          title={bar.cutoffLabel}
        />
        <div
          className={`absolute inset-y-0 w-px ${dark ? "bg-emerald-300/90" : "bg-emerald-700/70"}`}
          style={{ left: `${rightEdge}%` }}
          title={bar.safeLabel}
        />
        {/* User forecast marker */}
        <span
          className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3 w-3 rounded-full border-2 border-white ring-2 shadow-xs ${dotColor}`}
          style={{ left: `${valuePct}%` }}
        />
      </div>
      <div
        className={`flex items-center justify-between text-[10px] font-medium tabular-nums ${
          dark ? "text-slate-400" : "text-slate-500"
        }`}
      >
        <span>{bar.cutoffLabel}</span>
        <span>{bar.safeLabel}</span>
      </div>
    </div>
  );
}

function DiagnosticDetailsContent({
  card,
  hasRollingSubjects,
}: {
  card: DiagnosticCardConfig;
  hasRollingSubjects: boolean;
}) {
  const Icon = card.icon;
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
        <span className="font-bold text-white text-xs flex items-center gap-1.5">
          <Icon className="h-3.5 w-3.5 text-indigo-400" />
          {card.detailTitle}
        </span>
        <span className="font-mono text-[10px] text-slate-400 shrink-0">
          {card.detailHeaderRight}
        </span>
      </div>
      <p className="text-[11px] text-slate-300 leading-relaxed">
        {card.detailDescription}
      </p>
      {card.rangeBar && <ForecastRangeBar bar={card.rangeBar} dark />}
      <div className="space-y-1.5 pt-0.5 font-mono text-[11px]">
        {card.detailRows.map((row) => (
          <div
            key={row.label}
            className="flex items-center justify-between gap-3 text-slate-400"
          >
            <span className="whitespace-nowrap">{row.label}</span>
            <span
              className={`shrink-0 text-right ${row.valueClass || "text-white font-bold"}`}
            >
              {row.value}
            </span>
          </div>
        ))}
        {card.id === "rolling" && !hasRollingSubjects && (
          <div className="text-slate-400 italic">
            Complete more assessments to populate subject trends.
          </div>
        )}
      </div>
      <div
        className={`pt-2 border-t border-slate-800 text-[10px] leading-snug ${card.detailTipClass}`}
      >
        {card.detailTip}
      </div>
      {card.detailMethodNote && (
        <details className="pt-1 border-t border-slate-800/80 text-[10px] text-slate-400">
          <summary className="cursor-pointer font-semibold text-slate-300 hover:text-white select-none">
            How calculated
          </summary>
          <p className="mt-1 leading-relaxed text-slate-400">
            {card.detailMethodNote}
          </p>
        </details>
      )}
    </div>
  );
}

export function StrategicDiagnosticsWidget({
  attempts,
  papers,
}: StrategicDiagnosticsWidgetProps) {
  const [activeCard, setActiveCard] = useState<CardId | null>(null);
  const [gsCategory, setGsCategory] = useState<UpscCutoffCategory>(() => {
    if (typeof window === "undefined") return "UR";
    const saved = localStorage.getItem(
      "exam_prep_cutoff_category",
    ) as UpscCutoffCategory | null;
    return saved && saved in UPSC_CATEGORY_BENCHMARKS ? saved : "UR";
  });
  const handleSelectGsCategory = (cat: UpscCutoffCategory) => {
    setGsCategory(cat);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("exam_prep_cutoff_category", cat);
      } catch {}
    }
  };
  const gsBenchmark = UPSC_CATEGORY_BENCHMARKS[gsCategory];
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!activeCard) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        sectionRef.current &&
        !sectionRef.current.contains(e.target as Node)
      ) {
        setActiveCard(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActiveCard(null);
    };
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeCard]);

  const completed = useMemo(() => {
    const paperMap = new Map(papers.map((p) => [p.id, p]));
    return [...attempts]
      .filter((a) => isOfficialMockAttempt(a, paperMap.get(a.paperId)))
      .sort(
        (a, b) =>
          new Date(b.finishedAt || b.startedAt).getTime() -
          new Date(a.finishedAt || a.startedAt).getTime(),
      );
  }, [attempts, papers]);

  // 1. PROJECTED PRELIMS SCORES — GS (Category 2025 benchmark + borderline band) & CSAT (66.67 / 75)
  const projectedGS = useMemo(
    () =>
      computeStreamProjectionMetrics(
        completed,
        "GS",
        gsBenchmark.cutoff,
        gsBenchmark.safe,
      ),
    [completed, gsBenchmark.cutoff, gsBenchmark.safe],
  );
  const gsBand = useMemo(
    () =>
      projectedGS
        ? evaluateGsCutoffBand(projectedGS.predictedScore, gsCategory)
        : null,
    [projectedGS, gsCategory],
  );
  const projectedCSAT = useMemo(
    () => computeStreamProjectionMetrics(completed, "CSAT", 66.67, 75.0),
    [completed],
  );

  // 2. WRONG ANSWERS TAGGED "SURE" (Overconfidence Trap)
  const sureMistakesAnalysis = useMemo(
    () => computeOverconfidenceMetrics(completed, papers),
    [completed, papers],
  );

  // 3. MARKS LOST TO NEGATIVES (Negative Leakage Audit)
  const negativeLeakage = useMemo(
    () => computeNegativeLeakageMetrics(completed),
    [completed],
  );

  // 4. ACCURACY BY SUBJECT (Rolling 4 Weeks / 28 Days)
  const rollingSubjectAccuracy = useMemo(() => {
    const fourWeeksAgo = new Date();
    fourWeeksAgo.setDate(fourWeeksAgo.getDate() - 28);
    const minTimestamp = fourWeeksAgo.getTime();

    const recentAttempts = completed.filter((a) => {
      const t = new Date(a.finishedAt || a.startedAt).getTime();
      return !Number.isNaN(t) && t >= minTimestamp;
    });

    const activeAttempts =
      recentAttempts.length > 0 ? recentAttempts : completed.slice(0, 10);
    const isUsingAllFallback = recentAttempts.length === 0;

    let totalQs = 0;
    let totalCorrect = 0;
    const subjectMap: Record<
      string,
      { subject: string; correct: number; total: number }
    > = {};

    const paperMap = new Map(papers.map((p) => [p.id, p]));
    activeAttempts.forEach((att) => {
      const matchedPaper = paperMap.get(att.paperId);
      const defaultSubj = normalizeSubject(
        matchedPaper?.subject || att.paperLabel || "",
      );

      totalQs += att.answered || 0;
      totalCorrect += att.correct || 0;

      if (att.answers && Object.keys(att.answers).length > 0) {
        Object.values(att.answers).forEach((ans) => {
          if (ans.selected !== null && ans.selected !== undefined) {
            const subj = normalizeSubject(ans.subject || defaultSubj);
            if (!subjectMap[subj]) {
              subjectMap[subj] = { subject: subj, correct: 0, total: 0 };
            }
            subjectMap[subj].total++;
            if (ans.isCorrect) subjectMap[subj].correct++;
          }
        });
      } else {
        if (!subjectMap[defaultSubj]) {
          subjectMap[defaultSubj] = {
            subject: defaultSubj,
            correct: 0,
            total: 0,
          };
        }
        subjectMap[defaultSubj].total += att.answered || 0;
        subjectMap[defaultSubj].correct += att.correct || 0;
      }
    });

    const overallAccuracyPct =
      totalQs > 0 ? Math.round((totalCorrect / totalQs) * 100) : 0;

    const accSamples = activeAttempts.map((a) => {
      const qCount = a.answered || 0;
      const val =
        typeof a.accuracyPct === "number" && Number.isFinite(a.accuracyPct)
          ? a.accuracyPct
          : qCount > 0
            ? Math.round(((a.correct || 0) / qCount) * 100)
            : 0;
      return {
        value: val,
        reliability: computeQuestionReliability(
          a.answered || a.totalQuestions || 80,
          80,
        ),
      };
    });
    const predictedAccuracyPct =
      accSamples.length > 0
        ? Math.round(
            computeEwmaDampedPrediction(accSamples, {
              decay: 0.72,
              damping: 1.15,
              maxTrendDelta: 8,
              minVal: 0,
              maxVal: 100,
              maxWindow: 8,
            }),
          )
        : overallAccuracyPct;

    // Compare against prior 28-day window (days 29–56)
    const eightWeeksAgo = new Date();
    eightWeeksAgo.setDate(eightWeeksAgo.getDate() - 56);
    const prevAttempts = completed.filter((a) => {
      const t = new Date(a.finishedAt || a.startedAt).getTime();
      return (
        !Number.isNaN(t) && t >= eightWeeksAgo.getTime() && t < minTimestamp
      );
    });
    let accDelta: number | null = null;
    let prevAccuracyPct: number | null = null;
    if (prevAttempts.length > 0 && !isUsingAllFallback) {
      const prevQs = prevAttempts.reduce((s, a) => s + (a.answered || 0), 0);
      const prevCorrect = prevAttempts.reduce(
        (s, a) => s + (a.correct || 0),
        0,
      );
      if (prevQs > 0) {
        prevAccuracyPct = Math.round((prevCorrect / prevQs) * 100);
        accDelta = overallAccuracyPct - prevAccuracyPct;
      }
    }

    const subjectsList = Object.values(subjectMap)
      .filter((s) => s.total >= 3)
      .map((s) => ({
        ...s,
        accuracyPct: Math.round((s.correct / s.total) * 100),
      }))
      .sort((a, b) => b.accuracyPct - a.accuracyPct);

    return {
      predictedAccuracyPct,
      overallAccuracyPct,
      prevAccuracyPct,
      accDelta,
      totalQs,
      isUsingAllFallback,
      subjects: subjectsList,
      topSubject: subjectsList[0] || null,
      weakestSubject:
        subjectsList.length > 1 ? subjectsList[subjectsList.length - 1] : null,
    };
  }, [completed, papers]);

  const cards: DiagnosticCardConfig[] = [
    {
      id: "gs",
      label: "GS Forecast",
      accentBorder: "hover:border-indigo-300",
      iconWrap: "bg-indigo-50 ring-indigo-200/70 text-indigo-600",
      infoHoverColor: "group-hover:text-indigo-500",
      icon: Target,
      mainValue: (
        <>
          {projectedGS ? `${projectedGS.predictedScore}` : "—"}
          <span className="text-xs font-normal text-slate-400 ml-1">/ 200</span>
          {projectedGS && (
            <span
              className={`ml-1.5 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide align-middle ${
                projectedGS.isSafeBuffer
                  ? "bg-emerald-50 text-emerald-700"
                  : projectedGS.cutoffMargin >= 0
                    ? "bg-amber-50 text-amber-700"
                    : "bg-rose-50 text-rose-700"
              }`}
            >
              {projectedGS.isSafeBuffer
                ? "Safe"
                : projectedGS.cutoffMargin >= 0
                  ? "Border"
                  : "Risk"}
            </span>
          )}
        </>
      ),
      trend:
        projectedGS &&
        projectedGS.trendDeltaPct !== null &&
        projectedGS.priorAvgScore !== null
          ? {
              tone:
                projectedGS.trendDeltaPct > 1
                  ? "good"
                  : projectedGS.trendDeltaPct < -1
                    ? "bad"
                    : "neutral",
              badgeText:
                projectedGS.trendDeltaPct > 1
                  ? `↗ Improving (+${projectedGS.trendDeltaPct}%)`
                  : projectedGS.trendDeltaPct < -1
                    ? `↘ Degrading (${projectedGS.trendDeltaPct}%)`
                    : "→ Steady (0%)",
              comparisonText: `Was ${projectedGS.priorAvgScore} → Now ${projectedGS.recentAvgScore}`,
            }
          : null,
      subline:
        projectedGS && gsBand ? (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium">
            <span
              className={
                gsBand.status === "safe" || gsBand.status === "likely-clear"
                  ? "text-emerald-700 font-semibold"
                  : gsBand.status === "borderline"
                    ? "text-amber-700 font-semibold"
                    : "text-rose-700 font-semibold"
              }
              title={`Borderline zone ${gsBenchmark.borderlineLow}–${gsBenchmark.borderlineHigh} (${gsBenchmark.note})`}
            >
              {gsCategory} {gsBenchmark.cutoff}:{" "}
              {projectedGS.cutoffMargin >= 0 ? "+" : ""}
              {projectedGS.cutoffMargin}
            </span>
            <span
              className={
                projectedGS.safetyMargin >= 0
                  ? "text-emerald-700 font-semibold"
                  : "text-amber-700 font-semibold"
              }
            >
              Safe {gsBenchmark.safe}:{" "}
              {projectedGS.safetyMargin >= 0 ? "+" : ""}
              {projectedGS.safetyMargin}
            </span>
          </div>
        ) : (
          <span className="text-[11px] text-slate-500">Need ≥1 GS mock</span>
        ),
      detailTitle: `GS Exam Forecast (${gsBenchmark.label})`,
      detailHeaderRight: `${projectedGS?.mockCount ?? 0} mocks`,
      detailDescription: "Your likely score in the next full GS mock.",
      detailMethodNote: `Smoothed across up to 8 recent mocks (newer & longer mocks carry higher weight) so one spike does not skew your forecast. ${gsBenchmark.note}; borderline band ${gsBenchmark.borderlineLow}–${gsBenchmark.borderlineHigh}.`,
      rangeBar: projectedGS
        ? {
            min: Math.max(0, Math.min(gsBenchmark.borderlineLow - 25, projectedGS.predictedScore - 15)),
            max: Math.min(200, Math.max(gsBenchmark.safe + 20, projectedGS.predictedScore + 15)),
            cutoff: gsBenchmark.cutoff,
            safe: gsBenchmark.safe,
            value: projectedGS.predictedScore,
            cutoffLabel: `${gsCategory} Cutoff ${gsBenchmark.cutoff}`,
            safeLabel: `Safe ${gsBenchmark.safe}+`,
            tone:
              projectedGS.isSafeBuffer
                ? "safe"
                : projectedGS.cutoffMargin >= 0
                  ? "borderline"
                  : "risk",
          }
        : null,
      detailRows: [
        ...(projectedGS?.priorAvgScore !== null && projectedGS
          ? [
              {
                label: `Prior ${projectedGS.priorWindowCount} avg`,
                value: `${projectedGS.priorAvgScore}`,
                valueClass: "text-slate-300 font-semibold",
              },
            ]
          : []),
        ...(projectedGS
          ? [
              {
                label: `Last ${projectedGS.recentWindowCount} avg`,
                value: `${projectedGS.recentAvgScore}${
                  projectedGS.trendDeltaPct !== null
                    ? ` (${projectedGS.trendDeltaPct >= 0 ? "+" : ""}${projectedGS.trendDeltaPct}%)`
                    : ""
                }`,
                valueClass: "text-white font-bold",
              },
              {
                label: "Forecast",
                value: `${projectedGS.predictedScore} / 200`,
                valueClass: "text-indigo-300 font-bold",
              },
            ]
          : []),
        {
          label: `vs ${gsCategory} ${gsBenchmark.cutoff}`,
          value:
            projectedGS && gsBand
              ? `${projectedGS.cutoffMargin >= 0 ? "+" : ""}${projectedGS.cutoffMargin} (${gsBand.label})`
              : "—",
          valueClass:
            gsBand?.status === "safe" || gsBand?.status === "likely-clear"
              ? "text-emerald-400 font-bold"
              : gsBand?.status === "borderline"
                ? "text-amber-300 font-bold"
                : "text-rose-400 font-bold",
        },
        {
          label: `vs Safe ${gsBenchmark.safe}`,
          value: projectedGS
            ? `${projectedGS.safetyMargin >= 0 ? "+" : ""}${projectedGS.safetyMargin} (${projectedGS.isSafeBuffer ? "Buffer" : "Gap"})`
            : "—",
          valueClass: projectedGS?.isSafeBuffer
            ? "text-emerald-400 font-bold"
            : "text-amber-400 font-bold",
        },
      ],
      detailTip: projectedGS
        ? projectedGS.isSafeBuffer
          ? `Buffer: +${projectedGS.safetyMargin} above safe target (${gsBenchmark.safe}+).`
          : `Gap: ${Math.abs(projectedGS.safetyMargin)} marks below safe target (${gsBenchmark.safe}+).`
        : `Aim for ${gsBenchmark.safe}+ to absorb official key variance.`,
      detailTipClass: projectedGS?.isSafeBuffer
        ? "text-emerald-300"
        : "text-amber-300",
      popoverAlign: "left",
    },
    {
      id: "csat",
      label: "CSAT Forecast",
      accentBorder: "hover:border-cyan-300",
      iconWrap: "bg-cyan-50 ring-cyan-200/70 text-cyan-700",
      infoHoverColor: "group-hover:text-cyan-600",
      icon: Target,
      mainValue: (
        <>
          {projectedCSAT ? `${projectedCSAT.predictedScore}` : "—"}
          <span className="text-xs font-normal text-slate-400 ml-1">/ 200</span>
          {projectedCSAT && (
            <span
              className={`ml-1.5 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide align-middle ${
                projectedCSAT.isSafeBuffer
                  ? "bg-emerald-50 text-emerald-700"
                  : projectedCSAT.isQualifying
                    ? "bg-amber-50 text-amber-700"
                    : "bg-rose-50 text-rose-700"
              }`}
            >
              {projectedCSAT.isSafeBuffer
                ? "Safe"
                : projectedCSAT.isQualifying
                  ? "Border"
                  : "Risk"}
            </span>
          )}
        </>
      ),
      trend:
        projectedCSAT &&
        projectedCSAT.trendDeltaPct !== null &&
        projectedCSAT.priorAvgScore !== null
          ? {
              tone:
                projectedCSAT.trendDeltaPct > 1
                  ? "good"
                  : projectedCSAT.trendDeltaPct < -1
                    ? "bad"
                    : "neutral",
              badgeText:
                projectedCSAT.trendDeltaPct > 1
                  ? `↗ Improving (+${projectedCSAT.trendDeltaPct}%)`
                  : projectedCSAT.trendDeltaPct < -1
                    ? `↘ Degrading (${projectedCSAT.trendDeltaPct}%)`
                    : "→ Steady (0%)",
              comparisonText: `Was ${projectedCSAT.priorAvgScore} → Now ${projectedCSAT.recentAvgScore}`,
            }
          : null,
      subline: projectedCSAT ? (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-medium">
          <span
            className={
              projectedCSAT.cutoffMargin >= 0
                ? "text-emerald-700 font-semibold"
                : "text-rose-700 font-semibold"
            }
          >
            Pass 66.7: {projectedCSAT.cutoffMargin >= 0 ? "+" : ""}
            {projectedCSAT.cutoffMargin}
          </span>
          <span
            className={
              projectedCSAT.safetyMargin >= 0
                ? "text-emerald-700 font-semibold"
                : "text-amber-700 font-semibold"
            }
          >
            Safe 75: {projectedCSAT.safetyMargin >= 0 ? "+" : ""}
            {projectedCSAT.safetyMargin}
          </span>
        </div>
      ) : (
        <span className="text-[11px] text-slate-500">Need ≥1 CSAT mock</span>
      ),
      detailTitle: "CSAT Exam Forecast",
      detailHeaderRight: `${projectedCSAT?.mockCount ?? 0} mocks`,
      detailDescription: "Your likely score in the next full CSAT mock.",
      detailMethodNote:
        "Smoothed across up to 8 recent mocks (newer & longer mocks carry higher weight, all normalized /200). Qualifying mark is 66.7.",
      rangeBar: projectedCSAT
        ? {
            min: Math.max(0, Math.min(45, projectedCSAT.predictedScore - 15)),
            max: Math.min(200, Math.max(95, projectedCSAT.predictedScore + 15)),
            cutoff: 66.7,
            safe: 75,
            value: projectedCSAT.predictedScore,
            cutoffLabel: "Pass 66.7",
            safeLabel: "Safe 75+",
            tone: projectedCSAT.isSafeBuffer
              ? "safe"
              : projectedCSAT.isQualifying
                ? "borderline"
                : "risk",
          }
        : null,
      detailRows: [
        ...(projectedCSAT?.priorAvgScore !== null && projectedCSAT
          ? [
              {
                label: `Prior ${projectedCSAT.priorWindowCount} avg`,
                value: `${projectedCSAT.priorAvgScore}`,
                valueClass: "text-slate-300 font-semibold",
              },
            ]
          : []),
        ...(projectedCSAT
          ? [
              {
                label: `Last ${projectedCSAT.recentWindowCount} avg`,
                value: `${projectedCSAT.recentAvgScore}${
                  projectedCSAT.trendDeltaPct !== null
                    ? ` (${projectedCSAT.trendDeltaPct >= 0 ? "+" : ""}${projectedCSAT.trendDeltaPct}%)`
                    : ""
                }`,
                valueClass: "text-white font-bold",
              },
              {
                label: "Forecast",
                value: `${projectedCSAT.predictedScore} / 200`,
                valueClass: "text-cyan-300 font-bold",
              },
            ]
          : []),
        {
          label: "vs Pass 66.7",
          value: projectedCSAT
            ? `${projectedCSAT.cutoffMargin >= 0 ? "+" : ""}${projectedCSAT.cutoffMargin} (${projectedCSAT.isQualifying ? "Pass" : "Risk"})`
            : "—",
          valueClass: projectedCSAT?.isQualifying
            ? "text-emerald-400 font-bold"
            : "text-rose-400 font-bold",
        },
        {
          label: "vs Safe 75",
          value: projectedCSAT
            ? `${projectedCSAT.safetyMargin >= 0 ? "+" : ""}${projectedCSAT.safetyMargin} (${projectedCSAT.isSafeBuffer ? "Buffer" : "Gap"})`
            : "—",
          valueClass: projectedCSAT?.isSafeBuffer
            ? "text-emerald-400 font-bold"
            : "text-amber-400 font-bold",
        },
      ],
      detailTip: projectedCSAT
        ? projectedCSAT.isSafeBuffer
          ? `Buffer: +${projectedCSAT.safetyMargin} above safe qualifying mark (75+).`
          : `Gap: ${Math.abs(projectedCSAT.safetyMargin)} marks below safe target (75+).`
        : "Hold 75+ predicted so passage ambiguity never risks qualifying.",
      detailTipClass: projectedCSAT?.isSafeBuffer
        ? "text-emerald-300"
        : "text-amber-300",
      popoverAlign: "left",
    },
    {
      id: "overconfidence",
      label: "Sure-Error Trap",
      accentBorder: "hover:border-amber-300",
      iconWrap: "bg-amber-50 ring-amber-200/70 text-amber-600",
      infoHoverColor: "group-hover:text-amber-500",
      icon: AlertTriangle,
      mainValue: (
        <>
          {sureMistakesAnalysis.predictedRate}%
          <span className="text-xs font-normal text-slate-400 ml-1">
            of errors
          </span>
          <span
            className={`ml-1.5 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide align-middle ${
              sureMistakesAnalysis.predictedRate <= 20
                ? "bg-emerald-50 text-emerald-700"
                : sureMistakesAnalysis.predictedRate <= 35
                  ? "bg-amber-50 text-amber-700"
                  : "bg-rose-50 text-rose-700"
            }`}
          >
            {sureMistakesAnalysis.predictedRate <= 20
              ? "Low"
              : sureMistakesAnalysis.predictedRate <= 35
                ? "Watch"
                : "High"}
          </span>
        </>
      ),
      rangeBar: {
        min: 0,
        max: 60,
        cutoff: 35,
        safe: 20,
        value: Math.min(60, Math.max(0, sureMistakesAnalysis.predictedRate)),
        cutoffLabel: "Low ≤20%",
        safeLabel: "High 35%+",
        inverted: true,
        tone:
          sureMistakesAnalysis.predictedRate <= 20
            ? "safe"
            : sureMistakesAnalysis.predictedRate <= 35
              ? "borderline"
              : "risk",
      },
      trend:
        sureMistakesAnalysis.rateDelta !== null &&
        sureMistakesAnalysis.priorRate !== null
          ? {
              tone:
                sureMistakesAnalysis.rateDelta < -2
                  ? "good"
                  : sureMistakesAnalysis.rateDelta > 2
                    ? "bad"
                    : "neutral",
              badgeText:
                sureMistakesAnalysis.rateDelta < -2
                  ? `↘ Improving (${sureMistakesAnalysis.rateDelta}%)`
                  : sureMistakesAnalysis.rateDelta > 2
                    ? `↗ Degrading (+${sureMistakesAnalysis.rateDelta}%)`
                    : "→ Steady (0%)",
              comparisonText: `Was ${sureMistakesAnalysis.priorRate}% → Now ${sureMistakesAnalysis.recentRate}%`,
            }
          : null,
      subline: (
        <span className="text-[11px] font-medium text-amber-800">
          {sureMistakesAnalysis.totalSureMistakes} &ldquo;Sure&rdquo; errors
          total
        </span>
      ),
      detailTitle: "Sure-Error Trap Forecast",
      detailHeaderRight: `${sureMistakesAnalysis.totalSureMistakes} total`,
      detailDescription:
        "Share of wrong answers you were completely sure about.",
      detailMethodNote:
        "Smoothed across recent mocks weighting newer & longer attempts higher. Lower percentage means better calibration.",
      detailRows: [
        ...(sureMistakesAnalysis.priorRate !== null
          ? [
              {
                label: `Prior ${sureMistakesAnalysis.priorWindowCount} avg`,
                value: `${sureMistakesAnalysis.priorRate}%`,
                valueClass: "text-slate-300 font-semibold",
              },
            ]
          : []),
        {
          label: `Last ${sureMistakesAnalysis.recentWindowCount} avg`,
          value: `${sureMistakesAnalysis.recentRate}%`,
          valueClass: "text-white font-bold",
        },
        {
          label: "Forecast",
          value: `${sureMistakesAnalysis.predictedRate}% of errors`,
          valueClass: "text-amber-300 font-bold",
        },
        {
          label: "Top blindspot",
          value: sureMistakesAnalysis.topSubject
            ? `${sureMistakesAnalysis.topSubject} (${sureMistakesAnalysis.topSubjectCount})`
            : "None yet",
          valueClass: "text-white font-bold",
        },
      ],
      detailTip:
        'Review "Sure" mistakes first — fixing false certainty gains easy marks.',
      detailTipClass: "text-amber-300",
      popoverAlign: "center",
    },
    {
      id: "negative",
      label: "Negative Drain",
      accentBorder: "hover:border-rose-300",
      iconWrap: "bg-rose-50 ring-rose-200/70 text-rose-600",
      infoHoverColor: "group-hover:text-rose-500",
      icon: TrendingDown,
      mainValue: (
        <>
          -{negativeLeakage.predictedPenaltyPerMock}
          <span className="text-xs font-normal text-slate-400 ml-1">
            / mock
          </span>
          <span
            className={`ml-1.5 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide align-middle ${
              negativeLeakage.predictedPenaltyPerMock <= 12
                ? "bg-emerald-50 text-emerald-700"
                : negativeLeakage.predictedPenaltyPerMock <= 22
                  ? "bg-amber-50 text-amber-700"
                  : "bg-rose-50 text-rose-700"
            }`}
          >
            {negativeLeakage.predictedPenaltyPerMock <= 12
              ? "Low"
              : negativeLeakage.predictedPenaltyPerMock <= 22
                ? "Watch"
                : "High"}
          </span>
        </>
      ),
      rangeBar: {
        min: 0,
        max: Math.max(35, Math.ceil(negativeLeakage.predictedPenaltyPerMock + 8)),
        cutoff: 22,
        safe: 12,
        value: Math.max(0, negativeLeakage.predictedPenaltyPerMock),
        cutoffLabel: "Low ≤12",
        safeLabel: "High 22+",
        inverted: true,
        tone:
          negativeLeakage.predictedPenaltyPerMock <= 12
            ? "safe"
            : negativeLeakage.predictedPenaltyPerMock <= 22
              ? "borderline"
              : "risk",
      },
      trend:
        negativeLeakage.penaltyDeltaPct !== null &&
        negativeLeakage.priorAvgPenaltyPerMock !== null
          ? {
              tone:
                negativeLeakage.penaltyDeltaPct < -2
                  ? "good"
                  : negativeLeakage.penaltyDeltaPct > 2
                    ? "bad"
                    : "neutral",
              badgeText:
                negativeLeakage.penaltyDeltaPct < -2
                  ? `↘ Improving (${negativeLeakage.penaltyDeltaPct}%)`
                  : negativeLeakage.penaltyDeltaPct > 2
                    ? `↗ Degrading (+${negativeLeakage.penaltyDeltaPct}%)`
                    : "→ Steady (0%)",
              comparisonText: `Was -${negativeLeakage.priorAvgPenaltyPerMock} → Now -${negativeLeakage.recentAvgPenaltyPerMock}`,
            }
          : null,
      subline: (
        <span className="text-[11px] font-medium text-rose-700">
          -{negativeLeakage.penaltyMarks} pts total ({negativeLeakage.mockCount}{" "}
          mocks)
        </span>
      ),
      detailTitle: "Negative Drain Forecast",
      detailHeaderRight: `-${negativeLeakage.penaltyMarks} total`,
      detailDescription:
        "Marks likely lost to negative marking in your next mock.",
      detailMethodNote:
        "Smoothed from recent mock penalty totals (newer & longer mocks carry higher weight). Lower drain lifts net score directly.",
      detailRows: [
        ...(negativeLeakage.priorAvgPenaltyPerMock !== null
          ? [
              {
                label: `Prior ${negativeLeakage.priorWindowCount} avg`,
                value: `-${negativeLeakage.priorAvgPenaltyPerMock}`,
                valueClass: "text-slate-300 font-semibold",
              },
            ]
          : []),
        {
          label: `Last ${negativeLeakage.recentWindowCount} avg`,
          value: `-${negativeLeakage.recentAvgPenaltyPerMock}`,
          valueClass: "text-white font-bold",
        },
        {
          label: "Forecast",
          value: `-${negativeLeakage.predictedPenaltyPerMock} / mock`,
          valueClass: "text-rose-300 font-bold",
        },
        {
          label: "Clean score",
          value: `${negativeLeakage.cleanPotentialScore} marks`,
          valueClass: "text-emerald-400 font-bold",
        },
      ],
      detailTip: "Skipping blind guesses recovers 8–15 marks immediately.",
      detailTipClass: "text-rose-300",
      popoverAlign: "center",
    },
    {
      id: "rolling",
      label: "4W Accuracy",
      accentBorder: "hover:border-emerald-300",
      iconWrap: "bg-emerald-50 ring-emerald-200/70 text-emerald-600",
      infoHoverColor: "group-hover:text-emerald-500",
      icon: Zap,
      mainValue: (
        <>
          {rollingSubjectAccuracy.predictedAccuracyPct}%
          <span
            className={`ml-1.5 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide align-middle ${
              rollingSubjectAccuracy.predictedAccuracyPct >= 65
                ? "bg-emerald-50 text-emerald-700"
                : rollingSubjectAccuracy.predictedAccuracyPct >= 50
                  ? "bg-amber-50 text-amber-700"
                  : "bg-rose-50 text-rose-700"
            }`}
          >
            {rollingSubjectAccuracy.predictedAccuracyPct >= 65
              ? "Strong"
              : rollingSubjectAccuracy.predictedAccuracyPct >= 50
                ? "Border"
                : "Risk"}
          </span>
        </>
      ),
      rangeBar: {
        min: 20,
        max: 100,
        cutoff: 50,
        safe: 65,
        value: Math.min(100, Math.max(20, rollingSubjectAccuracy.predictedAccuracyPct)),
        cutoffLabel: "Risk <50%",
        safeLabel: "Strong 65%+",
        tone:
          rollingSubjectAccuracy.predictedAccuracyPct >= 65
            ? "safe"
            : rollingSubjectAccuracy.predictedAccuracyPct >= 50
              ? "borderline"
              : "risk",
      },
      trend:
        rollingSubjectAccuracy.accDelta !== null &&
        rollingSubjectAccuracy.prevAccuracyPct !== null
          ? {
              tone:
                rollingSubjectAccuracy.accDelta > 1
                  ? "good"
                  : rollingSubjectAccuracy.accDelta < -1
                    ? "bad"
                    : "neutral",
              badgeText:
                rollingSubjectAccuracy.accDelta > 1
                  ? `↗ Improving (+${rollingSubjectAccuracy.accDelta}%)`
                  : rollingSubjectAccuracy.accDelta < -1
                    ? `↘ Degrading (${rollingSubjectAccuracy.accDelta}%)`
                    : "→ Steady (0%)",
              comparisonText: `Was ${rollingSubjectAccuracy.prevAccuracyPct}% → Now ${rollingSubjectAccuracy.overallAccuracyPct}%`,
            }
          : null,
      subline: (
        <span className="text-[11px] font-medium text-emerald-700">
          {rollingSubjectAccuracy.isUsingAllFallback ? "Recent" : "Last 28d"} (
          {rollingSubjectAccuracy.totalQs} Qs)
        </span>
      ),
      detailTitle: "4-Week Accuracy Forecast",
      detailHeaderRight: `${rollingSubjectAccuracy.overallAccuracyPct}% now`,
      detailDescription:
        "Share of attempted questions you are likely to answer right.",
      detailMethodNote:
        "Compares your prior 28 days, current 28 days, and latest 3 attempts weighted by question count.",
      detailRows: [
        ...(rollingSubjectAccuracy.prevAccuracyPct !== null
          ? [
              {
                label: "Prior 28d",
                value: `${rollingSubjectAccuracy.prevAccuracyPct}%`,
                valueClass: "text-slate-300 font-semibold",
              },
            ]
          : []),
        {
          label: "Last 28d",
          value: `${rollingSubjectAccuracy.overallAccuracyPct}%`,
          valueClass: "text-white font-bold",
        },
        {
          label: "Forecast",
          value: `${rollingSubjectAccuracy.predictedAccuracyPct}%`,
          valueClass: "text-emerald-300 font-bold",
        },
        ...rollingSubjectAccuracy.subjects.slice(0, 2).map((subj) => ({
          label: subj.subject,
          value: `${subj.accuracyPct}% (${subj.total} Qs)`,
          valueClass:
            subj.accuracyPct >= 70
              ? "text-emerald-400 font-bold"
              : subj.accuracyPct >= 50
                ? "text-amber-400 font-bold"
                : "text-rose-400 font-bold",
        })),
      ],
      detailTip: "Hold 65%+ accuracy on core subjects to stabilize scores.",
      detailTipClass: "text-emerald-300",
      popoverAlign: "right",
    },
  ];

  const toneClasses = {
    good: "bg-emerald-50 text-emerald-700 border-emerald-200",
    bad: "bg-rose-50 text-rose-700 border-rose-200",
    neutral: "bg-slate-50 text-slate-600 border-slate-200",
  };

  return (
    <section
      ref={sectionRef}
      aria-label="Strategic diagnostics"
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 w-full min-w-0"
    >
      {cards.map((card) => {
        const Icon = card.icon;
        const isOpen = activeCard === card.id;
        const popoverPosition =
          card.popoverAlign === "right"
            ? "right-0"
            : card.popoverAlign === "center"
              ? "left-1/2 -translate-x-1/2"
              : "left-0";
        const arrowPosition =
          card.popoverAlign === "right"
            ? "right-8"
            : card.popoverAlign === "center"
              ? "left-1/2 -translate-x-1/2"
              : "left-8";

        return (
          <div
            key={card.id}
            className={`group relative surface-card flex flex-col justify-between p-3.5 sm:p-4 rounded-xl sm:rounded-2xl border transition-all min-w-0 ${
              isOpen
                ? "border-indigo-300 shadow-sm ring-1 ring-indigo-100"
                : `border-slate-200/90 ${card.accentBorder} hover:shadow-sm`
            }`}
          >
            <div className="space-y-1.5 min-w-0">
              {/* Top Header Row: Icon + Full Label + Details Toggle */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ring-1 ${card.iconWrap}`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 leading-tight">
                    {card.label}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {card.id === "gs" && (
                    <select
                      aria-label="GS cutoff category"
                      value={gsCategory}
                      onChange={(e) =>
                        handleSelectGsCategory(
                          e.target.value as UpscCutoffCategory,
                        )
                      }
                      title="Select UPSC category cutoff target (2025 calibrated)"
                      className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 focus:border-indigo-400 focus:outline-none cursor-pointer"
                    >
                      {(
                        Object.keys(
                          UPSC_CATEGORY_BENCHMARKS,
                        ) as UpscCutoffCategory[]
                      ).map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-label={`Show details for ${card.label}`}
                    onClick={() => setActiveCard(isOpen ? null : card.id)}
                    className={`inline-flex items-center gap-0.5 rounded-lg px-1.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer shrink-0 ${
                      isOpen
                        ? "bg-indigo-50 text-indigo-700"
                        : `text-slate-400 hover:bg-slate-100 hover:text-slate-700 ${card.infoHoverColor}`
                    }`}
                    title="Tap or hover for diagnostic breakdown"
                  >
                    <Info className="h-3.5 w-3.5" aria-hidden="true" />
                    <ChevronDown
                      className={`h-3 w-3 xl:hidden transition-transform ${isOpen ? "rotate-180" : ""}`}
                      aria-hidden="true"
                    />
                  </button>
                </div>
              </div>

              {/* Primary Metric Value */}
              <div className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 tabular-nums leading-tight">
                {card.mainValue}
              </div>

              {/* Compact Visual Range Gauge (Forecast cards) */}
              {card.rangeBar && (
                <div className="pt-1">
                  <ForecastRangeBar bar={card.rangeBar} />
                </div>
              )}

              {/* Trend Pill + Explicit Prior -> Current Number Comparison */}
              {card.trend && (
                <div className="space-y-1 pt-0.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${toneClasses[card.trend.tone]}`}
                  >
                    {card.trend.badgeText}
                  </span>
                  <p className="text-[11px] font-medium text-slate-600 tabular-nums">
                    {card.trend.comparisonText}
                  </p>
                </div>
              )}
            </div>

            {/* Footer Subline */}
            <div className="mt-2 pt-2 border-t border-slate-100">
              {card.subline}
            </div>

            {/* Inline Expandable Details on Mobile & Tablet (< xl) */}
            {isOpen && (
              <div className="xl:hidden mt-3 rounded-xl bg-slate-900 text-slate-100 p-3.5 text-xs shadow-inner">
                <DiagnosticDetailsContent
                  card={card}
                  hasRollingSubjects={
                    rollingSubjectAccuracy.subjects.length > 0
                  }
                />
              </div>
            )}

            {/* Desktop Hover or Pinned Click Popover (xl+) */}
            <div
              className={`hidden xl:block transition-all duration-200 ease-out absolute z-40 top-full mt-2.5 ${popoverPosition} w-80 rounded-2xl bg-slate-900/95 text-slate-100 p-4 shadow-2xl backdrop-blur-md border border-slate-800 text-xs ${
                isOpen
                  ? "visible opacity-100 pointer-events-auto"
                  : "pointer-events-none invisible opacity-0 xl:group-hover:visible xl:group-hover:opacity-100 xl:group-hover:pointer-events-auto"
              }`}
            >
              <div
                className={`absolute -top-1.5 ${arrowPosition} w-3 h-3 bg-slate-900 border-t border-l border-slate-800 rotate-45`}
              />
              <DiagnosticDetailsContent
                card={card}
                hasRollingSubjects={rollingSubjectAccuracy.subjects.length > 0}
              />
            </div>
          </div>
        );
      })}
    </section>
  );
}
