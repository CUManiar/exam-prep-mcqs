"use client";

import { useMemo, useState } from "react";
import {
  TrendingUp,
  TrendingDown,
  Minus,
  Layers,
  ChevronDown,
  ChevronUp,
  ArrowUpRight,
  AlertTriangle,
  Sparkles,
  Target,
  Activity,
} from "lucide-react";
import { Attempt, QuestionPaper } from "../../lib/types";
import { formatDateTime, getAttemptPercentage } from "../../lib/defaults";
import { inferPaperStream } from "../../lib/paperStream";
import { PreparationDirectionBreakdown } from "./PreparationDirectionBreakdown";

interface LongitudinalTrendChartProps {
  attempts: Attempt[];
  papers?: QuestionPaper[];
  onSelectAttempt?: (attempt: Attempt) => void;
  examMode?: "objective" | "subjective";
}

type SubjectFilter =
  | "all"
  | "gs1"
  | "csat"
  | "gs2"
  | "gs3"
  | "gs4"
  | "essay"
  | "optional"
  | "mains";
type MetricType = "scorePct" | "accuracy" | "score";
type HorizonType = "10" | "20" | "all";

interface AttemptDiagnostics {
  scorePct: number;
  accuracyPct: number;
  attemptRatePct: number;
  penaltyLost: number;
  avgTimeSec: number | null;
  lowConfCount: number;
  lowConfWrong: number;
  alteredHarm: number;
  alteredBenefit: number;
  shortDate: string;
}

function getAttemptDiagnostics(
  att: Attempt,
  paper?: QuestionPaper,
): AttemptDiagnostics {
  const scorePct = getAttemptPercentage(att);
  const accuracyPct = Math.round((att.accuracyPct || 0) * 10) / 10;
  const attemptRatePct =
    att.totalQuestions > 0
      ? Math.round(((att.answered || 0) / att.totalQuestions) * 1000) / 10
      : 0;
  const negMarks =
    paper?.incorrectMarks !== undefined && paper.incorrectMarks >= 0
      ? Number(paper.incorrectMarks)
      : (att.incorrectMarks ?? 0.667);
  const penaltyLost = Math.round((att.incorrect || 0) * negMarks * 10) / 10;
  const avgTimeSec = att.avgTimePerQuestion
    ? Math.round(att.avgTimePerQuestion)
    : att.answered > 0 && att.durationSeconds > 0
      ? Math.round(att.durationSeconds / att.answered)
      : null;

  let lowConfCount = 0;
  let lowConfWrong = 0;
  for (const ans of Object.values(att.answers || {})) {
    if (ans.confidence === "50-50" || ans.confidence === "guess") {
      lowConfCount += 1;
      if (ans.isCorrect === false) lowConfWrong += 1;
    }
  }

  let shortDate = "";
  try {
    shortDate = formatDateTime(new Date(att.startedAt));
  } catch {
    shortDate = "";
  }

  return {
    scorePct,
    accuracyPct,
    attemptRatePct,
    penaltyLost,
    avgTimeSec,
    lowConfCount,
    lowConfWrong,
    alteredHarm: att.alteredHarmCount || 0,
    alteredBenefit: att.alteredBenefitCount || 0,
    shortDate,
  };
}

function buildCauseEffectReasons(
  curr: Attempt,
  currDiag: AttemptDiagnostics,
  prevDiag: AttemptDiagnostics | null,
  avgScorePct: number,
  isSubjectiveMode: boolean,
): string[] {
  const reasons: string[] = [];
  const vsPrev = prevDiag
    ? Math.round((currDiag.scorePct - prevDiag.scorePct) * 10) / 10
    : null;
  const vsAvg = Math.round((currDiag.scorePct - avgScorePct) * 10) / 10;

  if (isSubjectiveMode) {
    const strong = curr.correct || 0;
    const partial = curr.partial || 0;
    const needsWork = curr.incorrect || 0;
    if (prevDiag && vsPrev !== null) {
      const yieldDelta =
        Math.round((currDiag.accuracyPct - prevDiag.accuracyPct) * 10) / 10;
      if (vsPrev <= -5) {
        reasons.push(
          `Overall score fell ${Math.abs(vsPrev)}% (${prevDiag.scorePct}% → ${currDiag.scorePct}%), with attempt yield shifting by ${yieldDelta}%.`,
        );
      } else if (vsPrev >= 5) {
        reasons.push(
          `Score rose +${vsPrev}% (${prevDiag.scorePct}% → ${currDiag.scorePct}%) on stronger attempt yield (${currDiag.accuracyPct}%).`,
        );
      }
    }
    if (currDiag.attemptRatePct < 80 && curr.totalQuestions > 0) {
      reasons.push(
        `Completion rate was ${currDiag.attemptRatePct}% (${curr.answered}/${curr.totalQuestions} Qs attempted); unattempted questions capped total marks.`,
      );
    }
    if (needsWork > strong) {
      reasons.push(
        `Quality mix weighted toward Needs Work (${needsWork} vs ${strong} Strong, ${partial} Partial) — deepen structure and examples.`,
      );
    } else if (strong > 0) {
      reasons.push(
        `Answer mix recorded ${strong} Strong, ${partial} Partial, and ${needsWork} Needs Work responses (${vsAvg >= 0 ? "+" : ""}${vsAvg}% vs window avg).`,
      );
    } else if (reasons.length === 0) {
      reasons.push(
        `Evaluated at ${currDiag.scorePct}% overall (${curr.score}/${curr.maxScore} marks) across ${curr.answered}/${curr.totalQuestions} questions.`,
      );
    }
    return reasons.slice(0, 3);
  }

  if (prevDiag && vsPrev !== null) {
    const accDelta =
      Math.round((currDiag.accuracyPct - prevDiag.accuracyPct) * 10) / 10;
    const attDelta =
      Math.round((currDiag.attemptRatePct - prevDiag.attemptRatePct) * 10) / 10;

    if (vsPrev <= -5) {
      if (accDelta <= -5) {
        reasons.push(
          `Accuracy dropped ${Math.abs(accDelta)}% (${prevDiag.accuracyPct}% → ${currDiag.accuracyPct}%), costing ${currDiag.penaltyLost} pts in negative marks (${curr.incorrect} wrong).`,
        );
      }
      if (attDelta <= -10) {
        reasons.push(
          `Lower attempt volume (${currDiag.attemptRatePct}% vs ${prevDiag.attemptRatePct}% prior) capped total scoring ceiling.`,
        );
      } else if (attDelta >= 10 && accDelta < 0) {
        reasons.push(
          `Over-attempting (+${attDelta}% attempts) diluted accuracy and increased wrong-answer drag.`,
        );
      }
    } else if (vsPrev >= 5) {
      if (accDelta >= 5) {
        reasons.push(
          `Accuracy jumped +${accDelta}% (${prevDiag.accuracyPct}% → ${currDiag.accuracyPct}%), cutting negative-mark drag to ${currDiag.penaltyLost} pts.`,
        );
      }
      if (attDelta >= 8 && accDelta >= -2) {
        reasons.push(
          `Higher attempt rate (${currDiag.attemptRatePct}% vs ${prevDiag.attemptRatePct}% prior) converted well without hurting accuracy.`,
        );
      }
    }
  }

  if (reasons.length === 0) {
    if (currDiag.penaltyLost >= 15) {
      reasons.push(
        `Heavy negative-marking drag: ${curr.incorrect} wrong answers erased ${currDiag.penaltyLost} pts (${vsAvg >= 0 ? "+" : ""}${vsAvg}% vs window avg).`,
      );
    } else if (currDiag.attemptRatePct > 0 && currDiag.attemptRatePct < 55) {
      reasons.push(
        `Conservative attempt rate (${currDiag.attemptRatePct}% attempted) left scoring potential on the table despite ${currDiag.accuracyPct}% accuracy.`,
      );
    } else if (currDiag.accuracyPct >= 70) {
      reasons.push(
        `Strong precision (${currDiag.accuracyPct}% accuracy across ${curr.answered}/${curr.totalQuestions} questions) kept penalty low at ${currDiag.penaltyLost} pts.`,
      );
    } else {
      reasons.push(
        `Balanced execution: ${currDiag.attemptRatePct}% attempt rate at ${currDiag.accuracyPct}% accuracy (${curr.correct} right, ${curr.incorrect} wrong).`,
      );
    }
  }

  if (
    currDiag.lowConfCount >= 5 &&
    currDiag.lowConfWrong / currDiag.lowConfCount >= 0.55
  ) {
    reasons.push(
      `Low-confidence guesses misfired: ${currDiag.lowConfWrong}/${currDiag.lowConfCount} 50:50 & Guess answers were wrong.`,
    );
  }

  if (currDiag.alteredHarm > currDiag.alteredBenefit) {
    reasons.push(
      `Second-guessing hurt score: ${currDiag.alteredHarm} answer changes harmed vs ${currDiag.alteredBenefit} helped.`,
    );
  }

  if (
    currDiag.avgTimeSec !== null &&
    currDiag.avgTimeSec < 35 &&
    currDiag.accuracyPct < 55
  ) {
    reasons.push(
      `Fast pacing (${currDiag.avgTimeSec}s/Q) correlated with lower accuracy — slow down on multi-statement traps.`,
    );
  }

  return reasons.slice(0, 3);
}

export function LongitudinalTrendChart({
  attempts,
  papers = [],
  onSelectAttempt,
  examMode = "objective",
}: LongitudinalTrendChartProps) {
  const isSubjective = examMode === "subjective";
  const [isExpanded, setIsExpanded] = useState(false);
  const [subjectFilter, setSubjectFilter] = useState<SubjectFilter>("all");
  const [metric, setMetric] = useState<MetricType>("scorePct");
  const [horizon, setHorizon] = useState<HorizonType>("all");
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const paperMap = useMemo(() => {
    const map = new Map<string, QuestionPaper>();
    for (const p of papers) map.set(p.id, p);
    return map;
  }, [papers]);

  // Filter and sort attempts chronologically
  const chronologicalAttempts = useMemo(() => {
    const sorted = [...attempts]
      .filter((a) => a.finishedAt)
      .sort(
        (a, b) =>
          new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime(),
      );

    if (subjectFilter === "all") return sorted;

    return sorted.filter((a) => {
      const label = a.paperLabel.toLowerCase();
      const p = paperMap.get(a.paperId);
      const subject = (p?.subject || "").toLowerCase();

      if (isSubjective) {
        const stream = inferPaperStream({
          paperStream: a.paperStream || p?.paperStream,
          optionalName: a.optionalName || p?.optionalName,
          category: a.category || p?.category,
          examType: a.examType || p?.examType,
          subject: p?.subject,
          title: p?.title || a.paperLabel,
          label: a.paperLabel,
        }).paperStream;

        if (subjectFilter === "gs1") return stream === "GS1";
        if (subjectFilter === "gs2") return stream === "GS2";
        if (subjectFilter === "gs3") return stream === "GS3";
        if (subjectFilter === "gs4") return stream === "GS4";
        if (subjectFilter === "essay") return stream === "Essay";
        if (subjectFilter === "optional") return stream === "Optional";
        return true;
      }

      if (subjectFilter === "gs1") {
        return (
          label.includes("gs i") ||
          label.includes("gs 1") ||
          label.includes("gs-1") ||
          label.includes("general studies i") ||
          (subject.includes("gs i") && !subject.includes("mains"))
        );
      }
      if (subjectFilter === "csat") {
        return (
          label.includes("csat") ||
          label.includes("gs ii") ||
          label.includes("gs 2") ||
          label.includes("gs-2") ||
          subject.includes("csat")
        );
      }
      if (subjectFilter === "mains") {
        return (
          label.includes("mains") ||
          subject.includes("mains") ||
          p?.category === "mains"
        );
      }
      return true;
    });
  }, [attempts, subjectFilter, paperMap, isSubjective]);

  // Windowed attempts respecting selected horizon
  const displayedAttempts = useMemo(() => {
    if (horizon === "10") return chronologicalAttempts.slice(-10);
    if (horizon === "20") return chronologicalAttempts.slice(-20);
    return chronologicalAttempts;
  }, [chronologicalAttempts, horizon]);

  // Trajectory stats
  const stats = useMemo(() => {
    if (displayedAttempts.length < 2) return null;
    const first = displayedAttempts[0];
    const last = displayedAttempts[displayedAttempts.length - 1];
    const firstPct = getAttemptPercentage(first);
    const lastPct = getAttemptPercentage(last);
    const scorePctDelta = Math.round((lastPct - firstPct) * 10) / 10;
    const scoreDelta = Math.round((last.score - first.score) * 10) / 10;
    const accuracyDelta =
      Math.round((last.accuracyPct - first.accuracyPct) * 10) / 10;

    const recentWindow = displayedAttempts.slice(-5);
    const recentAvgPct =
      Math.round(
        (recentWindow.reduce((s, a) => s + getAttemptPercentage(a), 0) /
          recentWindow.length) *
          10,
      ) / 10;
    const recentAvgScore =
      Math.round(
        (recentWindow.reduce((s, a) => s + a.score, 0) / recentWindow.length) *
          10,
      ) / 10;
    const recentAvgAcc =
      Math.round(
        (recentWindow.reduce((s, a) => s + a.accuracyPct, 0) /
          recentWindow.length) *
          10,
      ) / 10;

    return {
      scorePctDelta,
      scoreDelta,
      accuracyDelta,
      recentAvgPct,
      recentAvgScore,
      recentAvgAcc,
      isImproving:
        metric === "scorePct"
          ? scorePctDelta > 0
          : metric === "score"
            ? scoreDelta > 0
            : accuracyDelta > 0,
      totalTracked: displayedAttempts.length,
      allTotalTracked: chronologicalAttempts.length,
    };
  }, [displayedAttempts, chronologicalAttempts.length, metric]);

  // Chart layout dimensions
  const width = 680;
  const height = 200;
  const padding = { top: 25, right: 35, bottom: 42, left: 45 };
  const chartWidth = width - padding.left - padding.right;
  const chartHeight = height - padding.top - padding.bottom;

  const getMetricValue = (a: Attempt) =>
    metric === "scorePct"
      ? getAttemptPercentage(a)
      : metric === "accuracy"
        ? a.accuracyPct
        : a.score;

  // Metric range calculation
  const values = useMemo(() => {
    return displayedAttempts.map((a) => getMetricValue(a));
  }, [displayedAttempts, metric]);

  const { minVal, maxVal, cutoffVal } = useMemo(() => {
    if (values.length === 0) {
      return { minVal: 0, maxVal: 100, cutoffVal: null };
    }

    let cutoff: number | null = null;
    if (!isSubjective) {
      if (metric === "score") {
        if (subjectFilter === "csat") cutoff = 66.67;
        else if (subjectFilter === "gs1") cutoff = 100.0;
      } else if (metric === "scorePct") {
        if (subjectFilter === "csat") cutoff = 33.3;
        else if (subjectFilter === "gs1") cutoff = 50.0;
      }
    }

    const dataMin = Math.min(...values);
    const dataMax = Math.max(...values);

    let min =
      metric === "accuracy"
        ? Math.min(20, dataMin)
        : metric === "scorePct"
          ? Math.min(0, dataMin)
          : Math.min(0, dataMin);
    let max =
      metric === "accuracy" || metric === "scorePct"
        ? Math.max(100, dataMax)
        : Math.max(cutoff ? cutoff + 20 : 120, dataMax * 1.15);

    if (min === max) {
      max = min + 50;
    }

    return { minVal: min, maxVal: max, cutoffVal: cutoff };
  }, [values, metric, subjectFilter, isSubjective]);

  // Points mapping for SVG
  const points = useMemo(() => {
    if (displayedAttempts.length === 0) return [];
    const len = displayedAttempts.length;

    return displayedAttempts.map((att, i) => {
      const val = getMetricValue(att);
      const x =
        len === 1
          ? padding.left + chartWidth / 2
          : padding.left + (i / (len - 1)) * chartWidth;
      const normalizedY = (val - minVal) / (maxVal - minVal || 1);
      const y = padding.top + chartHeight - normalizedY * chartHeight;
      return { x, y, val, attempt: att, index: i };
    });
  }, [
    displayedAttempts,
    metric,
    minVal,
    maxVal,
    chartWidth,
    chartHeight,
    padding,
  ]);

  // Generate SVG path strings (actual curve + 3-attempt rolling average)
  const { linePath, areaPath, rollingLinePath } = useMemo(() => {
    if (points.length === 0) {
      return { linePath: "", areaPath: "", rollingLinePath: "" };
    }
    if (points.length === 1) {
      return {
        linePath: `M ${points[0].x} ${points[0].y}`,
        areaPath: "",
        rollingLinePath: "",
      };
    }

    const first = points[0];
    const last = points[points.length - 1];

    let d = `M ${first.x} ${first.y}`;
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      const cpX = (prev.x + curr.x) / 2;
      d += ` C ${cpX} ${prev.y}, ${cpX} ${curr.y}, ${curr.x} ${curr.y}`;
    }

    const bottomY = padding.top + chartHeight;
    const a = `${d} L ${last.x} ${bottomY} L ${first.x} ${bottomY} Z`;

    // 3-attempt moving average for signal vs noise
    let rollingD = "";
    if (points.length >= 3) {
      const rollingPts = points.map((pt, idx) => {
        const start = Math.max(0, idx - 2);
        const slice = points.slice(start, idx + 1);
        const avgVal =
          slice.reduce((sum, item) => sum + item.val, 0) / slice.length;
        const normY = (avgVal - minVal) / (maxVal - minVal || 1);
        const y = padding.top + chartHeight - normY * chartHeight;
        return { x: pt.x, y };
      });
      rollingD = `M ${rollingPts[0].x} ${rollingPts[0].y}`;
      for (let i = 1; i < rollingPts.length; i++) {
        const prev = rollingPts[i - 1];
        const curr = rollingPts[i];
        const cpX = (prev.x + curr.x) / 2;
        rollingD += ` C ${cpX} ${prev.y}, ${cpX} ${curr.y}, ${curr.x} ${curr.y}`;
      }
    }

    return { linePath: d, areaPath: a, rollingLinePath: rollingD };
  }, [points, padding, chartHeight, minVal, maxVal]);

  // Cutoff horizontal reference line Y
  const cutoffY = useMemo(() => {
    if (cutoffVal === null) return null;
    const norm = (cutoffVal - minVal) / (maxVal - minVal || 1);
    return padding.top + chartHeight - norm * chartHeight;
  }, [cutoffVal, minVal, maxVal, chartHeight, padding]);

  const diagnosticsList = useMemo(
    () =>
      displayedAttempts.map((att) =>
        getAttemptDiagnostics(att, paperMap.get(att.paperId)),
      ),
    [displayedAttempts, paperMap],
  );

  const windowAvgScorePct = useMemo(() => {
    if (diagnosticsList.length === 0) return 0;
    return (
      Math.round(
        (diagnosticsList.reduce((s, d) => s + d.scorePct, 0) /
          diagnosticsList.length) *
          10,
      ) / 10
    );
  }, [diagnosticsList]);

  const activeInspectIndex = useMemo(() => {
    if (displayedAttempts.length === 0) return null;
    if (hoveredIndex !== null && hoveredIndex < displayedAttempts.length) {
      return hoveredIndex;
    }
    if (selectedIndex !== null && selectedIndex < displayedAttempts.length) {
      return selectedIndex;
    }
    return displayedAttempts.length - 1;
  }, [displayedAttempts.length, hoveredIndex, selectedIndex]);

  const inspectedData = useMemo(() => {
    if (activeInspectIndex === null) return null;
    const attempt = displayedAttempts[activeInspectIndex];
    const diag = diagnosticsList[activeInspectIndex];
    const prevAttempt =
      activeInspectIndex > 0 ? displayedAttempts[activeInspectIndex - 1] : null;
    const prevDiag =
      activeInspectIndex > 0 ? diagnosticsList[activeInspectIndex - 1] : null;
    const reasons = buildCauseEffectReasons(
      attempt,
      diag,
      prevDiag,
      windowAvgScorePct,
      isSubjective,
    );
    const deltaVsPrev = prevDiag
      ? Math.round((diag.scorePct - prevDiag.scorePct) * 10) / 10
      : null;
    return {
      index: activeInspectIndex,
      attempt,
      diag,
      prevAttempt,
      prevDiag,
      reasons,
      deltaVsPrev,
    };
  }, [
    activeInspectIndex,
    displayedAttempts,
    diagnosticsList,
    windowAvgScorePct,
    isSubjective,
  ]);

  const overallCauseEffect = useMemo(() => {
    if (displayedAttempts.length < 2) return null;
    const paired = displayedAttempts.map((att, idx) => ({
      att,
      diag: diagnosticsList[idx],
    }));
    const sorted = [...paired].sort(
      (a, b) => a.diag.scorePct - b.diag.scorePct,
    );
    const bucketSize = Math.max(1, Math.floor(sorted.length / 3));
    const bottom = sorted.slice(0, bucketSize);
    const top = sorted.slice(-bucketSize);

    const avg = (
      arr: typeof paired,
      fn: (x: (typeof paired)[number]) => number,
    ) =>
      Math.round((arr.reduce((s, x) => s + fn(x), 0) / arr.length) * 10) / 10;

    const topAcc = avg(top, (x) => x.diag.accuracyPct);
    const botAcc = avg(bottom, (x) => x.diag.accuracyPct);
    const topAtt = avg(top, (x) => x.diag.attemptRatePct);
    const botAtt = avg(bottom, (x) => x.diag.attemptRatePct);
    const topPen = avg(top, (x) => x.diag.penaltyLost);
    const botPen = avg(bottom, (x) => x.diag.penaltyLost);

    const accGap = Math.round((topAcc - botAcc) * 10) / 10;
    const attGap = Math.round((topAtt - botAtt) * 10) / 10;

    const minPct = sorted[0].diag.scorePct;
    const maxPct = sorted[sorted.length - 1].diag.scorePct;
    const swingRange = Math.round((maxPct - minPct) * 10) / 10;

    const cutoffPctTarget = isSubjective
      ? null
      : subjectFilter === "csat"
        ? 33.3
        : 50.0;
    const clearedCount =
      cutoffPctTarget !== null
        ? paired.filter((x) => x.diag.scorePct >= cutoffPctTarget).length
        : null;

    let primaryLever = isSubjective
      ? "Content Depth & Yield Conversion"
      : "Accuracy & Negative Marking Control";
    let prescription = isSubjective
      ? `Top papers convert ${topAcc}% yield on attempted marks vs ${botAcc}% in weaker ones. Expand high-yield structure and examples.`
      : `Bottom mocks lose ${botPen} pts on average to wrong answers vs ${topPen} pts in top mocks. Cap low-confidence guesses.`;
    if (attGap >= 15 && accGap < 12) {
      primaryLever = isSubjective
        ? "Paper Completion & Coverage"
        : "Attempt Volume & Coverage";
      prescription = isSubjective
        ? `Top tests attempt ${topAtt}% vs ${botAtt}% in lower ones. Maintain pacing so final questions aren't left unwritten.`
        : `Top mocks attempt ${topAtt}% vs ${botAtt}% in bottom mocks. Aim for higher first-pass coverage before second-guessing.`;
    } else if (accGap >= 12) {
      primaryLever = isSubjective
        ? "Answer Precision & Directive Fit"
        : "Precision & Trap Avoidance";
      prescription = isSubjective
        ? `Attempt yield swings from ${botAcc}% to ${topAcc}% between lower and upper subjective papers.`
        : `Accuracy swings from ${botAcc}% to ${topAcc}% between your bottom and top mocks (costing ${botPen} pts in penalties).`;
    }

    return {
      topAcc,
      botAcc,
      topAtt,
      botAtt,
      topPen,
      botPen,
      swingRange,
      clearedCount,
      totalCount: paired.length,
      cutoffPctTarget,
      primaryLever,
      prescription,
    };
  }, [displayedAttempts, diagnosticsList, subjectFilter, isSubjective]);

  const activeHoverPoint = hoveredIndex !== null ? points[hoveredIndex] : null;

  if (attempts.length === 0) {
    return null;
  }

  const activeDelta =
    stats === null
      ? null
      : metric === "scorePct"
        ? stats.scorePctDelta
        : metric === "accuracy"
          ? stats.accuracyDelta
          : stats.scoreDelta;
  const activeDeltaSuffix = metric === "score" ? " pts net" : "% net";

  return (
    <div className="bi-card rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-2xs space-y-4">
      {/* Collapsible Header Bar */}
      <div
        className={`space-y-3 ${
          isExpanded ? "pb-3 border-b border-slate-100" : ""
        }`}
      >
        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          aria-expanded={isExpanded}
          className="w-full flex items-center justify-between gap-2.5 text-left cursor-pointer group min-h-[40px]"
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 border border-indigo-200/60 text-indigo-600 shrink-0">
              <TrendingUp className="h-3.5 w-3.5" />
            </span>
            <div className="space-y-0.5 min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-xs sm:text-sm font-bold text-slate-900 tracking-tight group-hover:text-indigo-700 transition-colors">
                  Longitudinal Performance &amp; Direction
                </h3>
                {stats && activeDelta !== null && (
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      activeDelta > 0
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : activeDelta < 0
                          ? "bg-rose-50 text-rose-700 border border-rose-200"
                          : "bg-slate-100 text-slate-700 border border-slate-200"
                    }`}
                  >
                    {activeDelta > 0 ? (
                      <TrendingUp className="h-2.5 w-2.5" />
                    ) : activeDelta < 0 ? (
                      <TrendingDown className="h-2.5 w-2.5" />
                    ) : (
                      <Minus className="h-2.5 w-2.5" />
                    )}
                    {activeDelta > 0 ? `+${activeDelta}` : activeDelta}
                    {activeDeltaSuffix}
                  </span>
                )}
                {!isExpanded && stats && (
                  <span className="hidden md:inline-flex items-center text-[10px] font-mono font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
                    Recent 5 Avg:{" "}
                    {metric === "score"
                      ? `${stats.recentAvgScore} pts`
                      : metric === "accuracy"
                        ? `${stats.recentAvgAcc}%`
                        : `${stats.recentAvgPct}%`}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                {isExpanded
                  ? `Showing ${displayedAttempts.length} of ${chronologicalAttempts.length} completed ${isSubjective ? "subjective papers" : "exam mocks"}`
                  : `Tap to expand trajectory chart & execution breakdown (${chronologicalAttempts.length} ${isSubjective ? "papers" : "mocks"})`}
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 group-hover:border-indigo-200 group-hover:bg-indigo-50 group-hover:text-indigo-700 shrink-0 transition-colors">
            <span>{isExpanded ? "Close" : "Expand"}</span>
            {isExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </span>
        </button>

        {isExpanded && (
          <div className="flex items-center gap-2 flex-wrap pt-1">
            {/* Horizon Selector Toggle */}
            <div className="inline-flex rounded-xl bg-slate-100 p-0.5 text-xs font-semibold text-slate-600">
              <button
                type="button"
                onClick={() => setHorizon("10")}
                className={`px-2 py-1 rounded-lg transition-all cursor-pointer ${
                  horizon === "10"
                    ? "bg-white text-indigo-700 shadow-2xs font-bold"
                    : "hover:text-slate-900"
                }`}
                title="Show last 10 mock attempts"
              >
                Last 10
              </button>
              <button
                type="button"
                onClick={() => setHorizon("20")}
                className={`px-2 py-1 rounded-lg transition-all cursor-pointer ${
                  horizon === "20"
                    ? "bg-white text-indigo-700 shadow-2xs font-bold"
                    : "hover:text-slate-900"
                }`}
                title="Show last 20 mock attempts"
              >
                Last 20
              </button>
              <button
                type="button"
                onClick={() => setHorizon("all")}
                className={`px-2 py-1 rounded-lg transition-all cursor-pointer ${
                  horizon === "all"
                    ? "bg-white text-indigo-700 shadow-2xs font-bold"
                    : "hover:text-slate-900"
                }`}
                title="Show all historical mock attempts"
              >
                All
              </button>
            </div>

            {/* Subject Scope Filter */}
            <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-0.5 text-xs font-semibold text-slate-600">
              {(isSubjective
                ? ([
                    { id: "all", label: "All" },
                    { id: "gs1", label: "GS I" },
                    { id: "gs2", label: "GS II" },
                    { id: "gs3", label: "GS III" },
                    { id: "gs4", label: "GS IV" },
                    { id: "essay", label: "Essay" },
                    { id: "optional", label: "Optional" },
                  ] as const)
                : ([
                    { id: "all", label: "All" },
                    { id: "gs1", label: "GS I" },
                    { id: "csat", label: "CSAT" },
                  ] as const)
              ).map((seg) => (
                <button
                  key={seg.id}
                  type="button"
                  onClick={() => setSubjectFilter(seg.id)}
                  className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                    subjectFilter === seg.id
                      ? "bg-white text-indigo-700 shadow-2xs"
                      : "hover:text-slate-900"
                  }`}
                >
                  {seg.label}
                </button>
              ))}
            </div>

            {/* Metric Selector Toggle */}
            <div className="inline-flex rounded-xl bg-slate-100 p-0.5 text-xs font-semibold text-slate-600">
              <button
                type="button"
                onClick={() => setMetric("scorePct")}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  metric === "scorePct"
                    ? "bg-indigo-600 text-white shadow-2xs"
                    : "hover:text-slate-900"
                }`}
              >
                Score %
              </button>
              <button
                type="button"
                onClick={() => setMetric("accuracy")}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  metric === "accuracy"
                    ? "bg-indigo-600 text-white shadow-2xs"
                    : "hover:text-slate-900"
                }`}
              >
                {isSubjective ? "Yield %" : "Accuracy %"}
              </button>
              <button
                type="button"
                onClick={() => setMetric("score")}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  metric === "score"
                    ? "bg-indigo-600 text-white shadow-2xs"
                    : "hover:text-slate-900"
                }`}
              >
                Pts
              </button>
            </div>
          </div>
        )}
      </div>

      {isExpanded && (
        <>
          {/* Chart Canvas Area */}
          {displayedAttempts.length < 2 ? (
            <div className="py-8 text-center space-y-1.5 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
              <Layers className="h-6 w-6 text-slate-400 mx-auto" />
              <p className="text-xs font-semibold text-slate-700">
                Need at least 2 attempts in this horizon to generate trend
                trajectory
              </p>
              <p className="text-[11px] text-slate-500">
                Complete another paper mock to visualize your score progression
                curve.
              </p>
            </div>
          ) : (
            <div className="relative space-y-3">
              {/* Chart Legend */}
              <div className="flex items-center justify-between flex-wrap gap-2 text-[10px] text-slate-500">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                    <span className="h-2 w-4 rounded-full bg-indigo-600 inline-block" />
                    Actual Mock
                  </span>
                  {rollingLinePath && (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-sky-700">
                      <span className="h-0.5 w-4 border-t-2 border-dashed border-sky-500 inline-block" />
                      3-Mock Rolling Avg
                    </span>
                  )}
                  {cutoffY !== null && (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-rose-600">
                      <span className="h-0.5 w-4 border-t-2 border-dashed border-rose-500 inline-block" />
                      Cutoff ({cutoffVal}
                      {metric !== "score" ? "%" : ""})
                    </span>
                  )}
                </div>
                <span className="text-[10px] text-slate-400">
                  Click any point to inspect cause &amp; effect
                </span>
              </div>

              {/* Responsive SVG Chart */}
              <div className="w-full overflow-hidden select-none">
                <svg
                  viewBox={`0 0 ${width} ${height}`}
                  className="w-full h-48 sm:h-56 overflow-visible"
                >
                  <defs>
                    <linearGradient
                      id="trendAreaGradient"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="0%"
                        stopColor="#4f46e5"
                        stopOpacity="0.22"
                      />
                      <stop
                        offset="90%"
                        stopColor="#4f46e5"
                        stopOpacity="0.0"
                      />
                    </linearGradient>
                  </defs>

                  {/* Grid Lines */}
                  {[0, 0.33, 0.66, 1].map((pct, idx) => {
                    const y = padding.top + chartHeight * (1 - pct);
                    const val = Math.round(minVal + pct * (maxVal - minVal));
                    return (
                      <g key={idx}>
                        <line
                          x1={padding.left}
                          y1={y}
                          x2={width - padding.right}
                          y2={y}
                          stroke="#f1f5f9"
                          strokeWidth="1"
                        />
                        <text
                          x={padding.left - 8}
                          y={y + 3}
                          textAnchor="end"
                          className="text-[9px] fill-slate-400 font-mono"
                        >
                          {val}
                          {metric !== "score" ? "%" : ""}
                        </text>
                      </g>
                    );
                  })}

                  {/* X-axis baseline & sparse mock labels */}
                  <line
                    x1={padding.left}
                    y1={padding.top + chartHeight}
                    x2={width - padding.right}
                    y2={padding.top + chartHeight}
                    stroke="#e2e8f0"
                    strokeWidth="1"
                  />
                  {points.map((pt, idx) => {
                    const total = points.length;
                    const step = total <= 8 ? 1 : Math.ceil(total / 7);
                    const showLabel =
                      idx === 0 || idx === total - 1 || idx % step === 0;
                    if (!showLabel) return null;
                    const diag = diagnosticsList[idx];
                    return (
                      <g key={`x-${idx}`}>
                        <line
                          x1={pt.x}
                          y1={padding.top + chartHeight}
                          x2={pt.x}
                          y2={padding.top + chartHeight + 4}
                          stroke="#cbd5e1"
                          strokeWidth="1"
                        />
                        <text
                          x={pt.x}
                          y={padding.top + chartHeight + 14}
                          textAnchor="middle"
                          className="text-[8.5px] fill-slate-500 font-mono font-semibold"
                        >
                          #{idx + 1}
                        </text>
                        {diag?.shortDate && (
                          <text
                            x={pt.x}
                            y={padding.top + chartHeight + 24}
                            textAnchor="middle"
                            className="text-[8px] fill-slate-400"
                          >
                            {diag.shortDate}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {/* Cutoff Reference Line if applicable */}
                  {cutoffY !== null && (
                    <g>
                      <line
                        x1={padding.left}
                        y1={cutoffY}
                        x2={width - padding.right}
                        y2={cutoffY}
                        stroke="#f43f5e"
                        strokeWidth="1.5"
                        strokeDasharray="4 4"
                      />
                      <text
                        x={width - padding.right}
                        y={cutoffY - 4}
                        textAnchor="end"
                        className="text-[9px] fill-rose-600 font-bold font-mono"
                      >
                        Cutoff Benchmark ({cutoffVal}
                        {metric !== "score" ? "%" : ""})
                      </text>
                    </g>
                  )}

                  {/* Shaded Area */}
                  {areaPath && (
                    <path d={areaPath} fill="url(#trendAreaGradient)" />
                  )}

                  {/* 3-Mock Rolling Average Trendline */}
                  {rollingLinePath && (
                    <path
                      d={rollingLinePath}
                      fill="none"
                      stroke="#0ea5e9"
                      strokeWidth="1.75"
                      strokeDasharray="5 4"
                      strokeLinecap="round"
                      opacity="0.85"
                    />
                  )}

                  {/* Curve Line */}
                  {linePath && (
                    <path
                      d={linePath}
                      fill="none"
                      stroke="#4f46e5"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}

                  {/* Data points */}
                  {points.map((pt) => {
                    const isHovered = hoveredIndex === pt.index;
                    const isSelected = activeInspectIndex === pt.index;
                    const aboveCutoff =
                      cutoffVal !== null ? pt.val >= cutoffVal : null;
                    const strokeColor =
                      aboveCutoff === true
                        ? "#10b981"
                        : aboveCutoff === false
                          ? "#f43f5e"
                          : "#4f46e5";
                    return (
                      <g
                        key={pt.index}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredIndex(pt.index)}
                        onMouseLeave={() => setHoveredIndex(null)}
                        onClick={() => setSelectedIndex(pt.index)}
                      >
                        {isSelected && (
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r={9}
                            fill={strokeColor}
                            fillOpacity="0.14"
                          />
                        )}
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={isHovered || isSelected ? 5.5 : 3.5}
                          fill={
                            isHovered || isSelected ? strokeColor : "#ffffff"
                          }
                          stroke={strokeColor}
                          strokeWidth={isHovered || isSelected ? 2.5 : 2}
                          className="transition-all duration-150"
                        />
                      </g>
                    );
                  })}
                </svg>
              </div>

              {/* Active Hover Tooltip */}
              {activeHoverPoint && (
                <div
                  className="absolute z-20 pointer-events-none rounded-xl border border-slate-200 bg-white/95 backdrop-blur-md px-3 py-2 text-xs shadow-xl animate-in fade-in duration-100 space-y-1"
                  style={{
                    left: `${Math.min(
                      85,
                      Math.max(15, (activeHoverPoint.x / width) * 100),
                    )}%`,
                    top: `${Math.max(8, (activeHoverPoint.y / height) * 58)}%`,
                    transform: "translate(-50%, -100%)",
                  }}
                >
                  <div className="font-bold text-slate-900 truncate max-w-[220px]">
                    #{activeHoverPoint.index + 1} ·{" "}
                    {activeHoverPoint.attempt.paperLabel}
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-slate-600 font-mono">
                    <span>
                      Score:{" "}
                      <strong className="text-indigo-600">
                        {activeHoverPoint.attempt.score}
                      </strong>
                      /{activeHoverPoint.attempt.maxScore || 200} (
                      {getAttemptPercentage(activeHoverPoint.attempt)}%)
                    </span>
                    <span>
                      {isSubjective ? "Yield" : "Accuracy"}:{" "}
                      <strong className="text-teal-600">
                        {activeHoverPoint.attempt.accuracyPct}%
                      </strong>
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {formatDateTime(activeHoverPoint.attempt.startedAt)} &bull;
                    Click to pin cause-effect
                  </div>
                </div>
              )}

              {/* Per-Mock Cause & Effect Inspector */}
              {inspectedData && (
                <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1 rounded-md bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800 font-mono">
                          Mock #{inspectedData.index + 1}
                        </span>
                        <h4 className="text-xs font-bold text-slate-900 truncate max-w-[260px] sm:max-w-[380px]">
                          {inspectedData.attempt.paperLabel}
                        </h4>
                        {inspectedData.deltaVsPrev !== null && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md font-mono ${
                              inspectedData.deltaVsPrev > 0
                                ? "bg-emerald-100 text-emerald-800"
                                : inspectedData.deltaVsPrev < 0
                                  ? "bg-rose-100 text-rose-800"
                                  : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {inspectedData.deltaVsPrev > 0 ? "+" : ""}
                            {inspectedData.deltaVsPrev}% vs prev
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-500">
                        {formatDateTime(inspectedData.attempt.startedAt)}
                      </p>
                    </div>

                    {onSelectAttempt && (
                      <button
                        type="button"
                        onClick={() => onSelectAttempt(inspectedData.attempt)}
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white hover:bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition-colors cursor-pointer shrink-0"
                      >
                        <span>Open Review</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  {/* Key Causal Metrics Row */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                    <div className="rounded-lg bg-white/80 border border-slate-200/80 px-2.5 py-1.5">
                      <span className="text-[10px] text-slate-400 block">
                        Score %
                      </span>
                      <span className="font-mono font-bold text-slate-900">
                        {inspectedData.diag.scorePct}% (
                        {inspectedData.attempt.score}/
                        {inspectedData.attempt.maxScore || 200})
                      </span>
                    </div>
                    <div className="rounded-lg bg-white/80 border border-slate-200/80 px-2.5 py-1.5">
                      <span className="text-[10px] text-slate-400 block">
                        Attempt Rate
                      </span>
                      <span className="font-mono font-bold text-slate-900">
                        {inspectedData.diag.attemptRatePct}% (
                        {inspectedData.attempt.answered}/
                        {inspectedData.attempt.totalQuestions})
                      </span>
                    </div>
                    <div className="rounded-lg bg-white/80 border border-slate-200/80 px-2.5 py-1.5">
                      <span className="text-[10px] text-slate-400 block">
                        {isSubjective ? "Attempt Yield" : "Accuracy"}
                      </span>
                      <span className="font-mono font-bold text-teal-700">
                        {inspectedData.diag.accuracyPct}% (
                        {isSubjective
                          ? `${inspectedData.attempt.correct}S · ${inspectedData.attempt.partial ?? 0}P`
                          : `${inspectedData.attempt.correct}✓ / ${inspectedData.attempt.incorrect}✗`}
                        )
                      </span>
                    </div>
                    <div className="rounded-lg bg-white/80 border border-slate-200/80 px-2.5 py-1.5">
                      <span className="text-[10px] text-slate-400 block">
                        {isSubjective ? "Needs Work" : "Negative Penalty"}
                      </span>
                      <span
                        className={`font-mono font-bold ${isSubjective ? "text-amber-700" : "text-rose-600"}`}
                      >
                        {isSubjective
                          ? `${inspectedData.attempt.incorrect} Qs`
                          : `-${inspectedData.diag.penaltyLost} pts`}
                      </span>
                    </div>
                  </div>

                  {/* Cause-Effect Takeaways */}
                  <div className="space-y-1">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 flex items-center gap-1">
                      <Activity className="h-3 w-3" />
                      Cause &amp; Effect Diagnosis
                    </p>
                    <ul className="space-y-1">
                      {inspectedData.reasons.map((reason, rIdx) => (
                        <li
                          key={rIdx}
                          className="text-[11px] text-slate-700 leading-snug flex items-start gap-1.5"
                        >
                          <span className="text-indigo-500 font-bold mt-0.5">
                            &bull;
                          </span>
                          <span>{reason}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              {/* Overall Trajectory Drivers (Top vs Bottom Mocks) */}
              {overallCauseEffect && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-1">
                  <div className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-3 space-y-1">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      <Sparkles className="h-3 w-3 text-indigo-600" />
                      <span>Primary Score Driver</span>
                    </div>
                    <p className="text-xs font-bold text-slate-900">
                      {overallCauseEffect.primaryLever}
                    </p>
                    <p className="text-[11px] text-slate-600 leading-snug">
                      {overallCauseEffect.prescription}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-3 space-y-1">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      <Target className="h-3 w-3 text-emerald-600" />
                      <span>
                        {isSubjective
                          ? "Top vs Bottom Papers"
                          : "Top vs Bottom Mocks"}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-700 space-y-0.5 font-mono">
                      <div>
                        {isSubjective ? "Yield" : "Accuracy"}:{" "}
                        <strong className="text-emerald-700">
                          {overallCauseEffect.topAcc}%
                        </strong>{" "}
                        vs{" "}
                        <strong className="text-rose-600">
                          {overallCauseEffect.botAcc}%
                        </strong>
                      </div>
                      <div>
                        Attempts: <strong>{overallCauseEffect.topAtt}%</strong>{" "}
                        vs <strong>{overallCauseEffect.botAtt}%</strong>
                      </div>
                      {!isSubjective && (
                        <div>
                          Penalty:{" "}
                          <strong className="text-emerald-700">
                            -{overallCauseEffect.topPen}
                          </strong>{" "}
                          vs{" "}
                          <strong className="text-rose-600">
                            -{overallCauseEffect.botPen} pts
                          </strong>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-3 space-y-1">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      <AlertTriangle className="h-3 w-3 text-amber-600" />
                      <span>
                        {isSubjective
                          ? "Score Consistency"
                          : "Volatility & Cutoff"}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-900 font-mono">
                      {isSubjective ||
                      overallCauseEffect.cutoffPctTarget === null
                        ? `±${overallCauseEffect.swingRange}% spread (${overallCauseEffect.totalCount} papers)`
                        : `${overallCauseEffect.clearedCount}/${overallCauseEffect.totalCount} cleared ${overallCauseEffect.cutoffPctTarget}%`}
                    </p>
                    <p className="text-[11px] text-slate-600 leading-snug">
                      Score range spans{" "}
                      <strong className="font-mono">
                        {overallCauseEffect.swingRange}%
                      </strong>{" "}
                      across this window.{" "}
                      {overallCauseEffect.swingRange >= 25
                        ? isSubjective
                          ? "Wide variance — focus on core structure and completion across tests."
                          : "High volatility — standardize your attempt strategy."
                        : "Consistent band — focus on raising your floor."}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Trajectory Insights Footer */}
          {stats && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100 text-xs">
              <div className="space-y-0.5">
                <span className="text-[10px] text-slate-400 uppercase font-semibold">
                  Initial Attempt
                </span>
                <div className="font-mono font-bold text-slate-700">
                  {metric === "score"
                    ? `${displayedAttempts[0].score} pts`
                    : metric === "accuracy"
                      ? `${displayedAttempts[0].accuracyPct}%`
                      : `${getAttemptPercentage(displayedAttempts[0])}%`}
                </div>
              </div>

              <div className="space-y-0.5">
                <span className="text-[10px] text-slate-400 uppercase font-semibold">
                  Latest Attempt
                </span>
                <div className="font-mono font-bold text-slate-900">
                  {metric === "score"
                    ? `${displayedAttempts[displayedAttempts.length - 1].score} pts`
                    : metric === "accuracy"
                      ? `${displayedAttempts[displayedAttempts.length - 1].accuracyPct}%`
                      : `${getAttemptPercentage(displayedAttempts[displayedAttempts.length - 1])}%`}
                </div>
              </div>

              <div className="space-y-0.5">
                <span className="text-[10px] text-slate-400 uppercase font-semibold">
                  Recent 5 Avg
                </span>
                <div className="font-mono font-bold text-indigo-600">
                  {metric === "score"
                    ? `${stats.recentAvgScore} pts`
                    : metric === "accuracy"
                      ? `${stats.recentAvgAcc}%`
                      : `${stats.recentAvgPct}%`}
                </div>
              </div>

              <div className="space-y-0.5">
                <span className="text-[10px] text-slate-400 uppercase font-semibold">
                  Net Progression
                </span>
                <div
                  className={`font-mono font-bold ${
                    (activeDelta ?? 0) > 0
                      ? "text-emerald-600"
                      : (activeDelta ?? 0) < 0
                        ? "text-rose-600"
                        : "text-slate-600"
                  }`}
                >
                  {metric === "score"
                    ? `${stats.scoreDelta > 0 ? "+" : ""}${stats.scoreDelta} pts`
                    : metric === "accuracy"
                      ? `${stats.accuracyDelta > 0 ? "+" : ""}${stats.accuracyDelta}%`
                      : `${stats.scorePctDelta > 0 ? "+" : ""}${stats.scorePctDelta}%`}
                </div>
              </div>
            </div>
          )}

          {/* Merged Direction & Execution Breakdown (Objective only — subjective uses Mains quality bands) */}
          {!isSubjective ? (
            <PreparationDirectionBreakdown
              attempts={displayedAttempts}
              papers={papers}
            />
          ) : (
            <div className="rounded-xl border border-slate-200/90 bg-slate-50/60 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                  Subjective Answer Quality Mix
                </span>
                <span className="text-[11px] font-mono text-slate-500">
                  {displayedAttempts.reduce((s, a) => s + (a.answered || 0), 0)}{" "}
                  /{" "}
                  {displayedAttempts.reduce(
                    (s, a) => s + (a.totalQuestions || 0),
                    0,
                  )}{" "}
                  attempted
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-2.5 py-2">
                  <span className="text-[10px] font-semibold text-emerald-700 block">
                    Strong
                  </span>
                  <span className="font-mono font-bold text-emerald-950 text-sm">
                    {displayedAttempts.reduce(
                      (s, a) => s + (a.correct || 0),
                      0,
                    )}
                  </span>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-2">
                  <span className="text-[10px] font-semibold text-amber-700 block">
                    Partial
                  </span>
                  <span className="font-mono font-bold text-amber-950 text-sm">
                    {displayedAttempts.reduce(
                      (s, a) => s + (a.partial || 0),
                      0,
                    )}
                  </span>
                </div>
                <div className="rounded-lg border border-rose-200 bg-rose-50/80 px-2.5 py-2">
                  <span className="text-[10px] font-semibold text-rose-700 block">
                    Needs Work
                  </span>
                  <span className="font-mono font-bold text-rose-950 text-sm">
                    {displayedAttempts.reduce(
                      (s, a) => s + (a.incorrect || 0),
                      0,
                    )}
                  </span>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
                  <span className="text-[10px] font-semibold text-slate-500 block">
                    Skipped
                  </span>
                  <span className="font-mono font-bold text-slate-800 text-sm">
                    {displayedAttempts.reduce(
                      (s, a) => s + (a.unattempted || 0),
                      0,
                    )}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Mobile-friendly bottom Close control */}
          <div className="pt-2 border-t border-slate-100 flex justify-center sm:justify-end">
            <button
              type="button"
              onClick={() => setIsExpanded(false)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
            >
              <ChevronUp className="h-3.5 w-3.5" />
              <span>Close Trajectory &amp; Breakdown</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
