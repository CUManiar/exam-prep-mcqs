"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Attempt, QuestionPaper } from "../../lib/types";
import { inferPaperStream } from "../../lib/paperStream";
import { isOfficialMockAttempt } from "../../lib/defaults";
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

function normalizeSubject(subj: string): string {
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

type CardId = "gs" | "csat" | "overconfidence" | "negative" | "rolling";

interface DiagnosticCardConfig {
  id: CardId;
  label: string;
  accentBorder: string;
  iconWrap: string;
  infoHoverColor: string;
  icon: typeof Target;
  mainValue: ReactNode;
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
  popoverAlign: "left" | "center" | "right";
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
    <div className="space-y-2">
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
      <div className="space-y-1.5 pt-1 font-mono text-[11px]">
        {card.detailRows.map((row) => (
          <div
            key={row.label}
            className="flex items-center justify-between gap-2 text-slate-400"
          >
            <span className="truncate">{row.label}</span>
            <span
              className={`shrink-0 ${row.valueClass || "text-white font-bold"}`}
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
        className={`pt-2 border-t border-slate-800 text-[10px] ${card.detailTipClass}`}
      >
        💡 {card.detailTip}
      </div>
    </div>
  );
}

export function StrategicDiagnosticsWidget({
  attempts,
  papers,
}: StrategicDiagnosticsWidgetProps) {
  const [activeCard, setActiveCard] = useState<CardId | null>(null);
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

  // 1. PROJECTED PRELIMS SCORES — SEPARATE GS (92 / 105) & CSAT (66.67 / 75)
  const computeStreamProjection = (
    targetStream: "GS" | "CSAT",
    cutoffBenchmark: number,
    safetyBenchmark: number,
  ) => {
    const mocks = completed.filter((a) => {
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

    // Last 5 mocks with recency weighting (5x, 4x, 3x, 2x, 1x)
    const recent = mocks.slice(0, 5);
    let weightedSum = 0;
    let weightTotal = 0;

    recent.forEach((m, idx) => {
      const weight = recent.length - idx;
      const normalizedScore = m.maxScore > 0 ? (m.score / m.maxScore) * 200 : 0;
      weightedSum += normalizedScore * weight;
      weightTotal += weight;
    });

    const projectedScore =
      Math.round((weightedSum / Math.max(1, weightTotal)) * 10) / 10;
    const cutoffMargin =
      Math.round((projectedScore - cutoffBenchmark) * 10) / 10;
    const safetyMargin =
      Math.round((projectedScore - safetyBenchmark) * 10) / 10;

    let trendDelta: number | null = null;
    let recentAvgScore: number | null = null;
    let priorAvgScore: number | null = null;
    if (mocks.length >= 2) {
      const split = mocks.length >= 4 ? 3 : 1;
      const head = mocks.slice(0, split);
      const tail = mocks.slice(split, split * 2);
      const avgNorm = (arr: Attempt[]) =>
        Math.round(
          (arr.reduce(
            (s, m) => s + (m.maxScore > 0 ? (m.score / m.maxScore) * 200 : 0),
            0,
          ) /
            arr.length) *
            10,
        ) / 10;
      recentAvgScore = avgNorm(head);
      priorAvgScore = avgNorm(tail);
      trendDelta = Math.round((recentAvgScore - priorAvgScore) * 10) / 10;
    }

    return {
      projectedScore,
      cutoffBenchmark,
      safetyBenchmark,
      cutoffMargin,
      safetyMargin,
      trendDelta,
      recentAvgScore,
      priorAvgScore,
      isQualifying: projectedScore >= cutoffBenchmark,
      isSafeBuffer: projectedScore >= safetyBenchmark,
      mockCount: recent.length,
      averageMockAccuracy:
        Math.round(
          (recent.reduce((sum, m) => sum + (m.accuracyPct || 0), 0) /
            recent.length) *
            10,
        ) / 10,
    };
  };

  const projectedGS = useMemo(
    () => computeStreamProjection("GS", 92.0, 105.0),
    [completed],
  );
  const projectedCSAT = useMemo(
    () => computeStreamProjection("CSAT", 66.67, 75.0),
    [completed],
  );

  // 2. WRONG ANSWERS TAGGED "SURE" (Overconfidence Trap)
  const sureMistakesAnalysis = useMemo(() => {
    let totalSureAttempts = 0;
    let totalSureMistakes = 0;
    let totalMistakesOverall = 0;
    const subjectSureMistakes: Record<string, number> = {};

    completed.forEach((att) => {
      const matchedPaper = papers.find((p) => p.id === att.paperId);
      const paperSubject = normalizeSubject(
        matchedPaper?.subject || att.paperLabel || "",
      );

      totalMistakesOverall += att.incorrect || 0;

      if (att.answers) {
        Object.values(att.answers).forEach((ans) => {
          if (ans.confidence === "sure") {
            totalSureAttempts++;
            if (ans.isCorrect === false) {
              totalSureMistakes++;
              const subj = normalizeSubject(ans.subject || paperSubject);
              subjectSureMistakes[subj] = (subjectSureMistakes[subj] || 0) + 1;
            }
          }
        });
      }
    });

    const overconfidenceRate =
      totalMistakesOverall > 0
        ? Math.round((totalSureMistakes / totalMistakesOverall) * 100)
        : 0;

    const topBlindspotSubject = Object.entries(subjectSureMistakes).sort(
      (a, b) => b[1] - a[1],
    )[0];

    const marksLostToSureMistakes =
      Math.round(totalSureMistakes * 2.667 * 10) / 10;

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

    let rateDelta: number | null = null;
    let recentRate: number | null = null;
    let priorRate: number | null = null;
    if (completed.length >= 4) {
      recentRate = calcRate(completed.slice(0, 5));
      priorRate = calcRate(completed.slice(5, 10));
      rateDelta = recentRate - priorRate;
    }

    return {
      totalSureAttempts,
      totalSureMistakes,
      overconfidenceRate,
      rateDelta,
      recentRate,
      priorRate,
      marksLostToSureMistakes,
      topSubject: topBlindspotSubject ? topBlindspotSubject[0] : null,
      topSubjectCount: topBlindspotSubject ? topBlindspotSubject[1] : 0,
    };
  }, [completed, papers]);

  // 3. MARKS LOST TO NEGATIVES (Negative Leakage Audit)
  const negativeLeakage = useMemo(() => {
    const mocks = completed.filter((a) => a.mode === "mock");
    const sourceAttempts = mocks.length > 0 ? mocks : completed;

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
    const avgPenaltyPerMock =
      Math.round((penaltyMarks / Math.max(1, sourceAttempts.length)) * 10) / 10;

    const avgPen = (arr: Attempt[]) =>
      Math.round(
        (arr.reduce(
          (sum, a) => sum + (a.incorrect || 0) * (a.incorrectMarks || 0.667),
          0,
        ) /
          Math.max(1, arr.length)) *
          10,
      ) / 10;

    const recentSlice = sourceAttempts.slice(0, 5);
    const priorSlice = sourceAttempts.slice(5, 10);
    const recentAvgPenaltyPerMock = avgPen(recentSlice);
    const priorAvgPenaltyPerMock =
      priorSlice.length > 0 ? avgPen(priorSlice) : null;
    const penaltyDelta =
      priorAvgPenaltyPerMock !== null
        ? Math.round((recentAvgPenaltyPerMock - priorAvgPenaltyPerMock) * 10) /
          10
        : null;

    const realizedScore = Math.round(
      sourceAttempts.reduce((sum, a) => sum + a.score, 0),
    );
    const cleanPotentialScore = Math.round(realizedScore + penaltyMarks);

    return {
      totalNegatives,
      penaltyMarks,
      avgPenaltyPerMock,
      recentAvgPenaltyPerMock,
      priorAvgPenaltyPerMock,
      penaltyDelta,
      realizedScore,
      cleanPotentialScore,
      mockCount: sourceAttempts.length,
    };
  }, [completed]);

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

    activeAttempts.forEach((att) => {
      const matchedPaper = papers.find((p) => p.id === att.paperId);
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

  const sureAccuracyPct =
    sureMistakesAnalysis.totalSureAttempts > 0
      ? Math.round(
          ((sureMistakesAnalysis.totalSureAttempts -
            sureMistakesAnalysis.totalSureMistakes) /
            sureMistakesAnalysis.totalSureAttempts) *
            100,
        )
      : 100;

  const cards: DiagnosticCardConfig[] = [
    {
      id: "gs",
      label: "GS Prelims",
      accentBorder: "hover:border-indigo-300",
      iconWrap: "bg-indigo-50 ring-indigo-200/70 text-indigo-600",
      infoHoverColor: "group-hover:text-indigo-500",
      icon: Target,
      mainValue: (
        <>
          {projectedGS ? `${projectedGS.projectedScore}` : "—"}
          <span className="text-xs font-normal text-slate-400 ml-1">/ 200</span>
        </>
      ),
      trend:
        projectedGS &&
        projectedGS.trendDelta !== null &&
        projectedGS.priorAvgScore !== null &&
        projectedGS.recentAvgScore !== null
          ? {
              tone:
                projectedGS.trendDelta > 1
                  ? "good"
                  : projectedGS.trendDelta < -1
                    ? "bad"
                    : "neutral",
              badgeText:
                projectedGS.trendDelta > 1
                  ? `↗ Improving (+${projectedGS.trendDelta})`
                  : projectedGS.trendDelta < -1
                    ? `↘ Degrading (${projectedGS.trendDelta})`
                    : "→ Steady",
              comparisonText: `Prior avg ${projectedGS.priorAvgScore} → Now ${projectedGS.recentAvgScore}`,
            }
          : null,
      subline: projectedGS ? (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-medium">
          <span
            className={
              projectedGS.cutoffMargin >= 0
                ? "text-emerald-700 font-semibold"
                : "text-rose-700 font-semibold"
            }
          >
            92: {projectedGS.cutoffMargin >= 0 ? "+" : ""}
            {projectedGS.cutoffMargin}
          </span>
          <span
            className={
              projectedGS.safetyMargin >= 0
                ? "text-emerald-700 font-semibold"
                : "text-amber-700 font-semibold"
            }
          >
            105: {projectedGS.safetyMargin >= 0 ? "+" : ""}
            {projectedGS.safetyMargin}
          </span>
        </div>
      ) : (
        <span className="text-[11px] text-slate-500">Need ≥1 GS mock</span>
      ),
      detailTitle: "GS Prelims Predictability",
      detailHeaderRight: `${projectedGS?.mockCount ?? 0} GS mocks`,
      detailDescription:
        "Recency-weighted GS Paper-I projection (200 marks) evaluated on two factors: Cut-to-Cut (92.0) and Margin of Safety (105.0).",
      detailRows: [
        ...(projectedGS?.priorAvgScore !== null &&
        projectedGS?.recentAvgScore !== null &&
        projectedGS
          ? [
              {
                label: "Recent vs Prior Avg:",
                value: `${projectedGS.priorAvgScore} → ${projectedGS.recentAvgScore}`,
                valueClass: "text-white font-bold",
              },
            ]
          : []),
        {
          label: "1. Cut-to-Cut (92.0):",
          value: projectedGS
            ? `${projectedGS.cutoffMargin >= 0 ? "+" : ""}${projectedGS.cutoffMargin} pts (${projectedGS.isQualifying ? "Pass" : "Short"})`
            : "—",
          valueClass: projectedGS?.isQualifying
            ? "text-emerald-400 font-bold"
            : "text-rose-400 font-bold",
        },
        {
          label: "2. Margin of Safety (105.0):",
          value: projectedGS
            ? `${projectedGS.safetyMargin >= 0 ? "+" : ""}${projectedGS.safetyMargin} pts (${projectedGS.isSafeBuffer ? "Safe" : "Gap"})`
            : "—",
          valueClass: projectedGS?.isSafeBuffer
            ? "text-emerald-400 font-bold"
            : "text-amber-400 font-bold",
        },
        {
          label: "GS Mock Accuracy:",
          value: `${projectedGS?.averageMockAccuracy ?? 0}%`,
          valueClass: "text-white font-bold",
        },
      ],
      detailTip:
        "Tip: Target 105+ to absorb UPSC key variations and tough shifts.",
      detailTipClass: "text-indigo-300",
      popoverAlign: "left",
    },
    {
      id: "csat",
      label: "CSAT Prelims",
      accentBorder: "hover:border-cyan-300",
      iconWrap: "bg-cyan-50 ring-cyan-200/70 text-cyan-700",
      infoHoverColor: "group-hover:text-cyan-600",
      icon: Target,
      mainValue: (
        <>
          {projectedCSAT ? `${projectedCSAT.projectedScore}` : "—"}
          <span className="text-xs font-normal text-slate-400 ml-1">/ 200</span>
        </>
      ),
      trend:
        projectedCSAT &&
        projectedCSAT.trendDelta !== null &&
        projectedCSAT.priorAvgScore !== null &&
        projectedCSAT.recentAvgScore !== null
          ? {
              tone:
                projectedCSAT.trendDelta > 1
                  ? "good"
                  : projectedCSAT.trendDelta < -1
                    ? "bad"
                    : "neutral",
              badgeText:
                projectedCSAT.trendDelta > 1
                  ? `↗ Improving (+${projectedCSAT.trendDelta})`
                  : projectedCSAT.trendDelta < -1
                    ? `↘ Degrading (${projectedCSAT.trendDelta})`
                    : "→ Steady",
              comparisonText: `Prior avg ${projectedCSAT.priorAvgScore} → Now ${projectedCSAT.recentAvgScore}`,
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
            66.7: {projectedCSAT.cutoffMargin >= 0 ? "+" : ""}
            {projectedCSAT.cutoffMargin}
          </span>
          <span
            className={
              projectedCSAT.safetyMargin >= 0
                ? "text-emerald-700 font-semibold"
                : "text-amber-700 font-semibold"
            }
          >
            75: {projectedCSAT.safetyMargin >= 0 ? "+" : ""}
            {projectedCSAT.safetyMargin}
          </span>
        </div>
      ) : (
        <span className="text-[11px] text-slate-500">Need ≥1 CSAT mock</span>
      ),
      detailTitle: "CSAT Prelims Predictability",
      detailHeaderRight: `${projectedCSAT?.mockCount ?? 0} CSAT mocks`,
      detailDescription:
        "Recency-weighted CSAT Paper-II projection (200 marks) evaluated on Cut-to-Cut (66.67) and Margin of Safety (75.0).",
      detailRows: [
        ...(projectedCSAT?.priorAvgScore !== null &&
        projectedCSAT?.recentAvgScore !== null &&
        projectedCSAT
          ? [
              {
                label: "Recent vs Prior Avg:",
                value: `${projectedCSAT.priorAvgScore} → ${projectedCSAT.recentAvgScore}`,
                valueClass: "text-white font-bold",
              },
            ]
          : []),
        {
          label: "1. Cut-to-Cut (66.67):",
          value: projectedCSAT
            ? `${projectedCSAT.cutoffMargin >= 0 ? "+" : ""}${projectedCSAT.cutoffMargin} pts (${projectedCSAT.isQualifying ? "Qualifying" : "Risk"})`
            : "—",
          valueClass: projectedCSAT?.isQualifying
            ? "text-emerald-400 font-bold"
            : "text-rose-400 font-bold",
        },
        {
          label: "2. Margin of Safety (75.0):",
          value: projectedCSAT
            ? `${projectedCSAT.safetyMargin >= 0 ? "+" : ""}${projectedCSAT.safetyMargin} pts (${projectedCSAT.isSafeBuffer ? "Safe" : "Gap"})`
            : "—",
          valueClass: projectedCSAT?.isSafeBuffer
            ? "text-emerald-400 font-bold"
            : "text-amber-400 font-bold",
        },
        {
          label: "CSAT Mock Accuracy:",
          value: `${projectedCSAT?.averageMockAccuracy ?? 0}%`,
          valueClass: "text-white font-bold",
        },
      ],
      detailTip:
        "Tip: Hold 75+ in CSAT mocks so comprehension ambiguity never endangers qualifying.",
      detailTipClass: "text-cyan-300",
      popoverAlign: "left",
    },
    {
      id: "overconfidence",
      label: "Overconfidence",
      accentBorder: "hover:border-amber-300",
      iconWrap: "bg-amber-50 ring-amber-200/70 text-amber-600",
      infoHoverColor: "group-hover:text-amber-500",
      icon: AlertTriangle,
      mainValue: (
        <>
          {sureMistakesAnalysis.overconfidenceRate}%
          <span className="text-xs font-normal text-slate-400 ml-1">
            of errors
          </span>
        </>
      ),
      trend:
        sureMistakesAnalysis.rateDelta !== null &&
        sureMistakesAnalysis.priorRate !== null &&
        sureMistakesAnalysis.recentRate !== null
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
                    : "→ Steady",
              comparisonText: `Prior 5: ${sureMistakesAnalysis.priorRate}% → Recent 5: ${sureMistakesAnalysis.recentRate}%`,
            }
          : null,
      subline: (
        <span className="text-[11px] font-medium text-amber-800">
          {sureMistakesAnalysis.totalSureMistakes} &ldquo;Sure&rdquo; errors
          total
        </span>
      ),
      detailTitle: "Overconfidence & Blindspots",
      detailHeaderRight: `${sureMistakesAnalysis.totalSureMistakes} False Positives`,
      detailDescription:
        'Questions marked with 100% certainty ("Sure") that were answered incorrectly in your assessments.',
      detailRows: [
        ...(sureMistakesAnalysis.priorRate !== null &&
        sureMistakesAnalysis.recentRate !== null
          ? [
              {
                label: "Recent 5 vs Prior 5:",
                value: `${sureMistakesAnalysis.priorRate}% → ${sureMistakesAnalysis.recentRate}%`,
                valueClass: "text-white font-bold",
              },
            ]
          : []),
        {
          label: "Estimated Marks Lost:",
          value: `~${sureMistakesAnalysis.marksLostToSureMistakes} marks`,
          valueClass: "text-rose-400 font-bold",
        },
        {
          label: "Top Blindspot Area:",
          value: sureMistakesAnalysis.topSubject
            ? `${sureMistakesAnalysis.topSubject} (${sureMistakesAnalysis.topSubjectCount})`
            : "No major blindspot",
          valueClass: "text-white font-bold",
        },
        {
          label: "Certainty Accuracy:",
          value: `${sureAccuracyPct}%`,
          valueClass: "text-amber-300 font-bold",
        },
      ],
      detailTip:
        'Tip: Review "Sure" mistakes first — eliminate false preconceptions before cramming new data.',
      detailTipClass: "text-amber-300",
      popoverAlign: "center",
    },
    {
      id: "negative",
      label: "Negative Leakage",
      accentBorder: "hover:border-rose-300",
      iconWrap: "bg-rose-50 ring-rose-200/70 text-rose-600",
      infoHoverColor: "group-hover:text-rose-500",
      icon: TrendingDown,
      mainValue: (
        <>
          -{negativeLeakage.recentAvgPenaltyPerMock}
          <span className="text-xs font-normal text-slate-400 ml-1">
            / mock
          </span>
        </>
      ),
      trend:
        negativeLeakage.penaltyDelta !== null &&
        negativeLeakage.priorAvgPenaltyPerMock !== null
          ? {
              tone:
                negativeLeakage.penaltyDelta < -0.3
                  ? "good"
                  : negativeLeakage.penaltyDelta > 0.3
                    ? "bad"
                    : "neutral",
              badgeText:
                negativeLeakage.penaltyDelta < -0.3
                  ? `↘ Improving (-${Math.abs(negativeLeakage.penaltyDelta)})`
                  : negativeLeakage.penaltyDelta > 0.3
                    ? `↗ Degrading (+${negativeLeakage.penaltyDelta})`
                    : "→ Steady",
              comparisonText: `Prior 5: -${negativeLeakage.priorAvgPenaltyPerMock} → Now: -${negativeLeakage.recentAvgPenaltyPerMock}/mock`,
            }
          : null,
      subline: (
        <span className="text-[11px] font-medium text-rose-700">
          -{negativeLeakage.penaltyMarks} pts total ({negativeLeakage.mockCount}{" "}
          mocks)
        </span>
      ),
      detailTitle: "Negative Penalty Leakage",
      detailHeaderRight: `-${negativeLeakage.penaltyMarks} Marks`,
      detailDescription:
        "Marks deducted due to negative penalty across your mock attempts.",
      detailRows: [
        ...(negativeLeakage.priorAvgPenaltyPerMock !== null
          ? [
              {
                label: "Recent 5 vs Prior 5:",
                value: `-${negativeLeakage.priorAvgPenaltyPerMock} → -${negativeLeakage.recentAvgPenaltyPerMock} / mock`,
                valueClass: "text-white font-bold",
              },
            ]
          : []),
        {
          label: "Realized Score:",
          value: `${negativeLeakage.realizedScore} marks`,
          valueClass: "text-white font-bold",
        },
        {
          label: "Clean Potential Score:",
          value: `${negativeLeakage.cleanPotentialScore} marks`,
          valueClass: "text-emerald-400 font-bold",
        },
        {
          label: "Recoverable Marks:",
          value: `+${negativeLeakage.penaltyMarks} pts`,
          valueClass: "text-rose-400 font-bold",
        },
      ],
      detailTip:
        "Tip: In tight Prelims margins, eliminating blind 1/4 guesses alone recovers 8–15 marks.",
      detailTipClass: "text-rose-300",
      popoverAlign: "center",
    },
    {
      id: "rolling",
      label: "Rolling 4W Acc",
      accentBorder: "hover:border-emerald-300",
      iconWrap: "bg-emerald-50 ring-emerald-200/70 text-emerald-600",
      infoHoverColor: "group-hover:text-emerald-500",
      icon: Zap,
      mainValue: <>{rollingSubjectAccuracy.overallAccuracyPct}%</>,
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
                    : "→ Steady",
              comparisonText: `Prior 28d: ${rollingSubjectAccuracy.prevAccuracyPct}% → Now: ${rollingSubjectAccuracy.overallAccuracyPct}%`,
            }
          : null,
      subline: (
        <span className="text-[11px] font-medium text-emerald-700">
          {rollingSubjectAccuracy.isUsingAllFallback ? "Recent" : "Last 28d"} (
          {rollingSubjectAccuracy.totalQs} Qs)
        </span>
      ),
      detailTitle: "Rolling 4-Week Subject Accuracy",
      detailHeaderRight: `${rollingSubjectAccuracy.overallAccuracyPct}% avg`,
      detailDescription:
        "Subject-wise accuracy breakdown for recent attempts over the last 28 days.",
      detailRows: [
        ...(rollingSubjectAccuracy.prevAccuracyPct !== null
          ? [
              {
                label: "Last 28d vs Prior 28d:",
                value: `${rollingSubjectAccuracy.prevAccuracyPct}% → ${rollingSubjectAccuracy.overallAccuracyPct}%`,
                valueClass: "text-white font-bold",
              },
            ]
          : []),
        ...rollingSubjectAccuracy.subjects.slice(0, 4).map((subj) => ({
          label: `${subj.subject}:`,
          value: `${subj.accuracyPct}% (${subj.total} Qs)`,
          valueClass:
            subj.accuracyPct >= 70
              ? "text-emerald-400 font-bold"
              : subj.accuracyPct >= 50
                ? "text-amber-400 font-bold"
                : "text-rose-400 font-bold",
        })),
      ],
      detailTip:
        "Tip: Maintain ≥65% accuracy across high-yield subjects (Polity & Economy).",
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

              {/* Primary Metric Value */}
              <div className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 tabular-nums leading-tight">
                {card.mainValue}
              </div>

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
