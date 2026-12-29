"use client";

import { signedMarks } from "../../lib/markDisplay";
import { useMemo, useState } from "react";
import { Attempt, QuestionAnswer } from "../../lib/types";
import { formatTimeSeconds } from "../../lib/defaults";
import {
  CutoffVerdict,
  TakeawayItem,
  FilterTabType,
  ReviewFilterState,
  EMPTY_FILTER_STATE,
} from "./reviewTypes";
import {
  ChevronDown,
  ChevronUp,
  Sparkles,
  Clock,
  ShieldCheck,
  ShieldAlert,
  BarChart3,
} from "lucide-react";

interface ReviewScoreHeroProps {
  attempt: Attempt;
  questions?: QuestionAnswer[];
  effectiveMaxScore: number;
  scorePct: string;
  evaluationCount: number;
  grossCorrectMarks: number;
  negativePenaltyMarks: number;
  netAlterationMarks: number;
  avgTimePerQ: number;
  cutoffVerdict: CutoffVerdict;
  topTakeaways: TakeawayItem[];
  onSelectFilter: (tab: FilterTabType, filterState?: ReviewFilterState) => void;
  formatReviewNumber: (val: number) => string;
  includedInOverallDashboard?: boolean;
  onToggleSubjectiveDashboard?: (included: boolean) => void;
}

export function ReviewScoreHero({
  attempt,
  questions = [],
  effectiveMaxScore,
  scorePct,
  evaluationCount,
  grossCorrectMarks,
  negativePenaltyMarks,
  netAlterationMarks,
  avgTimePerQ,
  cutoffVerdict,
  topTakeaways,
  onSelectFilter,
  formatReviewNumber,
  includedInOverallDashboard = true,
  onToggleSubjectiveDashboard,
}: ReviewScoreHeroProps) {
  const [scoreCollapsed, setScoreCollapsed] = useState(false);
  const [analyticsExpanded, setAnalyticsExpanded] = useState(false);

  const isSubjective =
    attempt.examType === "subjective" || attempt.category === "mains";
  const totalQ = attempt.totalQuestions;

  // Numbers-first technique breakdown (computed purely from objective attempt data)
  const techniqueStats = useMemo(() => {
    if (isSubjective || questions.length === 0) return null;

    const correctMark =
      attempt.correctMarks && attempt.correctMarks > 0
        ? attempt.correctMarks
        : totalQ > 0
          ? effectiveMaxScore / totalQ
          : 2;
    const incorrectMark = Math.max(0, attempt.incorrectMarks ?? 0);
    const denom = correctMark + incorrectMark;
    const breakevenPct =
      denom > 0 ? Math.round((incorrectMark / denom) * 100) : 0;
    const netOf = (right: number, wrong: number) =>
      Math.round((right * correctMark - wrong * incorrectMark) * 100) / 100;

    const answeredQs = questions.filter(
      (q) => q.selected && q.selected.trim().length > 0,
    );

    // 1. Time-vs-Accuracy Matrix
    const timeDefs = [
      { id: "lt30", label: "< 30s", min: 0, max: 30 },
      { id: "30to60", label: "30–60s", min: 30, max: 60 },
      { id: "60to90", label: "60–90s", min: 60, max: 90 },
      { id: "gt90", label: "> 90s", min: 90, max: Infinity },
    ];
    const timeBuckets = timeDefs.map((b) => {
      const qs = answeredQs.filter((q) => {
        const t = q.timeSpentSeconds || 0;
        return b.id === "lt30" ? t < 30 : t >= b.min && t < b.max;
      });
      const right = qs.filter((q) => q.isCorrect === true).length;
      const wrong = qs.filter((q) => q.isCorrect === false).length;
      const acc = qs.length > 0 ? Math.round((right / qs.length) * 100) : 0;
      const avg =
        qs.length > 0
          ? Math.round(
              qs.reduce((s, q) => s + (q.timeSpentSeconds || 0), 0) / qs.length,
            )
          : 0;
      return {
        id: b.id,
        label: b.label,
        count: qs.length,
        right,
        wrong,
        acc,
        avg,
        net: netOf(right, wrong),
      };
    });

    // 2. Paper Pacing Curve (Halves for <=60 Qs, Quarters for >60 Qs)
    const sectionCount = totalQ > 60 ? 4 : 2;
    const sectionSize = Math.ceil(totalQ / sectionCount);
    const pacingSections = Array.from({ length: sectionCount }, (_, idx) => {
      const start = idx * sectionSize + 1;
      const end = Math.min(totalQ, (idx + 1) * sectionSize);
      const secQs = answeredQs.filter(
        (q) => q.questionNo >= start && q.questionNo <= end,
      );
      const right = secQs.filter((q) => q.isCorrect === true).length;
      const wrong = secQs.filter((q) => q.isCorrect === false).length;
      const acc =
        secQs.length > 0 ? Math.round((right / secQs.length) * 100) : 0;
      const avg =
        secQs.length > 0
          ? Math.round(
              secQs.reduce((s, q) => s + (q.timeSpentSeconds || 0), 0) /
                secQs.length,
            )
          : 0;
      return {
        label: `Q${start}–${end}`,
        count: secQs.length,
        right,
        wrong,
        acc,
        avg,
        net: netOf(right, wrong),
      };
    }).filter((s) => s.count > 0 || totalQ > 0);

    // 3. Confidence Tier Table
    const tierDefs: Array<{
      id: "sure" | "50-50" | "elimination" | "guess";
      label: string;
    }> = [
      { id: "sure", label: "Sure" },
      { id: "50-50", label: "50-50" },
      { id: "elimination", label: "Elimination" },
      { id: "guess", label: "Guess" },
    ];
    const confidenceRows = tierDefs
      .map((t) => {
        const qs = answeredQs.filter((q) => q.confidence === t.id);
        const right = qs.filter((q) => q.isCorrect === true).length;
        const wrong = qs.filter((q) => q.isCorrect === false).length;
        const acc = qs.length > 0 ? Math.round((right / qs.length) * 100) : 0;
        return {
          id: t.id,
          label: t.label,
          count: qs.length,
          right,
          wrong,
          acc,
          deltaBe: acc - breakevenPct,
          net: netOf(right, wrong),
        };
      })
      .filter((r) => r.count > 0);

    // 4. Flagged vs Unflagged
    const flaggedQs = answeredQs.filter((q) => q.flagged);
    const unflaggedQs = answeredQs.filter((q) => !q.flagged);
    const summarizeGroup = (qs: QuestionAnswer[]) => {
      const right = qs.filter((q) => q.isCorrect === true).length;
      const acc = qs.length > 0 ? Math.round((right / qs.length) * 100) : 0;
      const avg =
        qs.length > 0
          ? Math.round(
              qs.reduce((s, q) => s + (q.timeSpentSeconds || 0), 0) / qs.length,
            )
          : 0;
      return { count: qs.length, right, acc, avg };
    };

    // 5. Altered summary (count, W->R, R->W, net delta)
    const alteredQs = questions.filter(
      (q) => q.changesCount && q.changesCount > 0,
    );
    let wr = attempt.alteredBenefitCount || 0;
    let rw = attempt.alteredHarmCount || 0;
    if (wr === 0 && rw === 0 && alteredQs.length > 0) {
      for (const q of alteredQs) {
        const first = (q.answerHistory?.[0] || "").trim().toUpperCase();
        const final = (q.selected || "").trim().toUpperCase();
        const correct = (q.correctAnswer || "").trim().toUpperCase();
        if (!first || !final || !correct || first === final) continue;
        if (first === correct && final !== correct) rw += 1;
        else if (first !== correct && final === correct) wr += 1;
      }
    }
    const alteredNet = Math.round((wr - rw) * denom * 100) / 100;

    return {
      correctMark,
      incorrectMark,
      breakevenPct,
      marginVsBreakeven: Math.round((attempt.accuracyPct - breakevenPct) * 10) / 10,
      skipMaxMarks: Math.round(attempt.unattempted * correctMark * 100) / 100,
      timeBuckets,
      pacingSections,
      confidenceRows,
      flagged: summarizeGroup(flaggedQs),
      unflagged: summarizeGroup(unflaggedQs),
      altered: {
        count: alteredQs.length,
        wr,
        rw,
        net: alteredNet,
      },
    };
  }, [attempt, effectiveMaxScore, isSubjective, questions, totalQ]);

  const correctPct =
    totalQ > 0 ? Math.round((attempt.correct / totalQ) * 100) : 0;
  const partialPct =
    totalQ > 0 ? Math.round(((attempt.partial ?? 0) / totalQ) * 100) : 0;
  const incorrectPct =
    totalQ > 0 ? Math.round((attempt.incorrect / totalQ) * 100) : 0;
  const skippedPct =
    totalQ > 0 ? Math.max(0, 100 - correctPct - partialPct - incorrectPct) : 0;

  return (
    <section className="space-y-3.5">
      {/* 1. Score & Benchmark Card (Collapsible) */}
      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-2xs overflow-hidden transition-all">
        {/* Header Bar */}
        <div className="p-3.5 sm:p-4 bg-gradient-to-br from-indigo-50/40 via-white to-slate-50 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80">
          <div className="space-y-1 min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
              {isSubjective ? "Score & Evaluation" : "Score & Cutoff"}
            </span>
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-2xl sm:text-3xl font-black font-mono tracking-tight text-slate-900">
                {formatReviewNumber(attempt.score)}
              </span>
              <span className="text-xs sm:text-sm font-semibold font-mono text-slate-500">
                / {effectiveMaxScore}
              </span>
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold font-mono bg-indigo-50 text-indigo-700 border border-indigo-200/80 shadow-2xs">
                {scorePct}%
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-auto">
            {Boolean(cutoffVerdict.hasCutoff && cutoffVerdict.status) && (
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border shadow-2xs ${cutoffVerdict.statusColor}`}
              >
                {cutoffVerdict.status === "Qualified" ? (
                  <ShieldCheck className="h-3.5 w-3.5" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5" />
                )}
                <span>{cutoffVerdict.status}</span>
              </span>
            )}

            <button
              type="button"
              onClick={() => setScoreCollapsed(!scoreCollapsed)}
              className="flex items-center justify-center h-8 w-8 rounded-xl border border-slate-200 bg-white text-slate-400 hover:text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer shadow-2xs"
              title={scoreCollapsed ? "Expand Scorecard" : "Collapse Scorecard"}
            >
              {scoreCollapsed ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronUp className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {/* Expanded Score Body */}
        {!scoreCollapsed && (
          <div className="p-3.5 sm:p-4 space-y-3">
            {/* Accuracy & Outcome Pills */}
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => onSelectFilter("all", EMPTY_FILTER_STATE)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 transition-colors text-xs cursor-pointer shadow-2xs"
              >
                <span className="text-slate-400 text-[11px]">
                  {isSubjective ? "Yield:" : "Accuracy:"}
                </span>
                <strong className="font-mono text-slate-900 font-bold">
                  {formatReviewNumber(attempt.accuracyPct)}%
                </strong>
                {isSubjective && (
                  <span className="text-[11px] font-mono text-slate-500">
                    ({attempt.answered}/{attempt.totalQuestions})
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() =>
                  onSelectFilter("correct", { outcome: "correct" })
                }
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 text-xs font-semibold cursor-pointer shadow-2xs"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                <span className="font-mono">{attempt.correct}</span>
                <span className="text-[11px] text-emerald-700">
                  {isSubjective ? "strong" : "correct"}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onSelectFilter("incorrect", { outcome: "incorrect" })
                }
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-900 hover:bg-rose-100 text-xs font-semibold cursor-pointer shadow-2xs"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                <span className="font-mono">{attempt.incorrect}</span>
                <span className="text-[11px] text-rose-700">
                  {isSubjective ? "needs work" : "wrong"}
                </span>
              </button>

              {(attempt.partial ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onSelectFilter("partial", { outcome: "partial" })
                  }
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100 text-xs font-semibold cursor-pointer shadow-2xs"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                  <span className="font-mono">{attempt.partial}</span>
                  <span className="text-[11px] text-amber-700">partial</span>
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  onSelectFilter("skipped", { outcome: "skipped" })
                }
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 text-xs font-medium cursor-pointer shadow-2xs"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
                <span className="font-mono">{attempt.unattempted}</span>
                <span className="text-[11px] text-slate-500">skip</span>
              </button>

              {evaluationCount > 0 && (
                <button
                  type="button"
                  className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800 hover:bg-sky-100"
                  onClick={() => onSelectFilter("all", { hasEvaluation: true })}
                >
                  {evaluationCount} evaluated
                </button>
              )}
              <div className="flex items-center gap-1 text-[11px] text-slate-500 font-medium pl-1">
                <Clock className="h-3 w-3 text-slate-400" />
                <span>{avgTimePerQ}s / q</span>
              </div>
            </div>

            {/* Cutoff Benchmark Progress Bar (shown only when paper has an explicit cutoff or is CSAT) */}
            {Boolean(cutoffVerdict.hasCutoff) && (
              <div className="space-y-1.5 pt-1 border-t border-slate-100">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="text-slate-500 text-[11px]">
                    Target: <strong>{cutoffVerdict.targetLabel}</strong>{" "}
                    <span className="font-mono font-semibold text-slate-700">
                      ({formatReviewNumber(cutoffVerdict.targetScore)} pts)
                    </span>
                  </span>
                  <span className="text-slate-700 font-mono font-bold text-[11px] shrink-0">
                    {cutoffVerdict.diff >= 0
                      ? `+${cutoffVerdict.diff}`
                      : cutoffVerdict.diff}{" "}
                    pts margin
                  </span>
                </div>

                <div className="relative h-2 w-full rounded-full bg-slate-100 overflow-hidden border border-slate-200">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${cutoffVerdict.barColor}`}
                    style={{
                      width: `${Math.min(100, Math.max(0, (attempt.score / (effectiveMaxScore || 200)) * 100))}%`,
                    }}
                  />
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-slate-900 z-10"
                    style={{
                      left: `${Math.min(100, Math.max(0, (cutoffVerdict.targetScore / (effectiveMaxScore || 200)) * 100))}%`,
                    }}
                    title={`Benchmark Cutoff: ${formatReviewNumber(cutoffVerdict.targetScore)} pts`}
                  />
                </div>

                <p className="text-[11px] text-slate-600 leading-relaxed pt-0.5">
                  {cutoffVerdict.message}{" "}
                  <span className="font-mono text-slate-500">
                    (Pass mark: {formatReviewNumber(cutoffVerdict.targetScore)}{" "}
                    / {effectiveMaxScore || 200} pts)
                  </span>
                </p>
              </div>
            )}

            {/* Subjective Overall Dashboard Inclusion Toggle */}
            {isSubjective && onToggleSubjectiveDashboard && (
              <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-[11px] cursor-pointer hover:border-indigo-200 transition-colors">
                <span className="font-semibold text-slate-700">
                  Count marks in Overall Subjective Dashboard
                </span>
                <input
                  type="checkbox"
                  checked={includedInOverallDashboard}
                  onChange={(e) =>
                    onToggleSubjectiveDashboard(e.target.checked)
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
              </label>
            )}

            {/* Analytics Accordion Toggle */}
            <div className="pt-1 border-t border-slate-100 flex items-center justify-between">
              <button
                type="button"
                aria-expanded={analyticsExpanded}
                onClick={() => setAnalyticsExpanded(!analyticsExpanded)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800 transition-colors cursor-pointer"
              >
                <BarChart3 className="h-3.5 w-3.5 text-indigo-600" />
                <span>
                  {analyticsExpanded
                    ? "Hide Detailed Analytics"
                    : "View Detailed Analytics & Diagnostics"}
                </span>
                {analyticsExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            {/* Expandable Deep-Dive Analytics & Diagnostics Panel */}
            {analyticsExpanded && (
              <div className="pt-2 space-y-4 animate-in fade-in border-t border-slate-100">
                {/* 1. Distribution Bar */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-500 font-medium">
                    <span>Outcome Distribution</span>
                    <span>
                      Total: {formatTimeSeconds(attempt.durationSeconds)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex border border-slate-200">
                    {correctPct > 0 && (
                      <div
                        style={{ width: `${correctPct}%` }}
                        className="bg-emerald-500 h-full"
                        title={`${isSubjective ? "Strong" : "Correct"}: ${attempt.correct}`}
                      />
                    )}
                    {partialPct > 0 && (
                      <div
                        style={{ width: `${partialPct}%` }}
                        className="bg-amber-400 h-full"
                        title={`Partial: ${attempt.partial ?? 0}`}
                      />
                    )}
                    {incorrectPct > 0 && (
                      <div
                        style={{ width: `${incorrectPct}%` }}
                        className="bg-rose-500 h-full"
                        title={`${isSubjective ? "Revisit" : "Incorrect"}: ${attempt.incorrect}`}
                      />
                    )}
                    {skippedPct > 0 && (
                      <div
                        style={{ width: `${skippedPct}%` }}
                        className="bg-slate-300 h-full"
                        title={`Skipped: ${attempt.unattempted}`}
                      />
                    )}
                  </div>
                </div>

                {/* 2. Marks Breakdown (Objective papers only — subjective papers have no negative marking) */}
                {!isSubjective && (
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="p-2.5 rounded-xl bg-emerald-50/80 border border-emerald-200">
                      <span className="text-[10px] text-emerald-800 font-medium block">
                        Gross marks
                        {(attempt.partial ?? 0) > 0 && " incl. partial credit"}
                      </span>
                      <strong className="font-mono text-emerald-950 text-sm">
                        {signedMarks(grossCorrectMarks)} pts
                      </strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-rose-50/80 border border-rose-200">
                      <span className="text-[10px] text-rose-800 font-medium block">
                        Penalties
                      </span>
                      <strong className="font-mono text-rose-950 text-sm">
                        {signedMarks(-negativePenaltyMarks)} pts
                      </strong>
                    </div>
                  </div>
                )}

                {/* 3. Diagnostic Insights & Takeaways (Inside Analytics) */}
                {topTakeaways.length > 0 && (
                  <div className="space-y-2 pt-1 border-t border-slate-100">
                    <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
                      <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                      <span>Diagnostic Insights ({topTakeaways.length})</span>
                    </div>

                    <div className="space-y-2">
                      {topTakeaways.map((item) => (
                        <div
                          key={item.id}
                          className="w-full text-left rounded-xl border border-slate-200/90 bg-slate-50/70 p-3 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[10px] font-bold text-slate-700 uppercase tracking-wide">
                              {item.title}
                            </span>
                            <span
                              className={`text-[9px] font-bold px-1.5 py-0.2 rounded-full border ${item.badgeStyle}`}
                            >
                              {item.badge}
                            </span>
                          </div>
                          <div className="text-xs font-bold font-mono text-slate-900">
                            {item.metric}
                          </div>
                          <p className="text-[11px] text-slate-600 leading-relaxed font-normal">
                            {item.desc}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 4. Numbers & Technique Breakdown (Objective only) */}
                {!isSubjective && techniqueStats && (
                  <div className="space-y-3 pt-2 border-t border-slate-100">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
                        <BarChart3 className="h-3.5 w-3.5 text-indigo-500" />
                        <span>Technique Numbers</span>
                      </div>
                      <span className="font-mono text-[10px] font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
                        BE {techniqueStats.breakevenPct}%
                      </span>
                    </div>

                    {/* Mark-Yield Equation Strip */}
                    <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                      <div className="rounded-lg border border-slate-200 bg-white px-2 py-1.5">
                        <span className="text-slate-400 block uppercase font-semibold">
                          Skip Max
                        </span>
                        <strong className="font-mono text-xs text-slate-800">
                          {formatReviewNumber(techniqueStats.skipMaxMarks)} pts
                        </strong>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-white px-2 py-1.5">
                        <span className="text-slate-400 block uppercase font-semibold">
                          Hit vs BE
                        </span>
                        <strong
                          className={`font-mono text-xs ${
                            techniqueStats.marginVsBreakeven >= 0
                              ? "text-emerald-700"
                              : "text-rose-700"
                          }`}
                        >
                          {techniqueStats.marginVsBreakeven >= 0 ? "+" : ""}
                          {techniqueStats.marginVsBreakeven}%
                        </strong>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-white px-2 py-1.5">
                        <span className="text-slate-400 block uppercase font-semibold">
                          Altered Δ
                        </span>
                        <strong
                          className={`font-mono text-xs ${
                            techniqueStats.altered.net < 0
                              ? "text-rose-700"
                              : techniqueStats.altered.net > 0
                                ? "text-emerald-700"
                                : "text-slate-700"
                          }`}
                        >
                          {techniqueStats.altered.net > 0 ? "+" : ""}
                          {formatReviewNumber(techniqueStats.altered.net)}
                        </strong>
                      </div>
                    </div>

                    {/* Time-vs-Accuracy Matrix */}
                    <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
                      <div className="min-w-[280px]">
                      <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Time vs Accuracy
                      </div>
                      <div className="grid grid-cols-5 px-2.5 py-1 text-[9px] font-semibold uppercase text-slate-400 border-b border-slate-100">
                        <span>Bucket</span>
                        <span className="text-right">Qs</span>
                        <span className="text-right">Acc</span>
                        <span className="text-right">Avg</span>
                        <span className="text-right">Net</span>
                      </div>
                      {techniqueStats.timeBuckets.map((b) => (
                        <div
                          key={b.id}
                          className={`grid grid-cols-5 px-2.5 py-1.5 text-[11px] font-mono border-b last:border-b-0 border-slate-100 ${
                            b.count > 0 && b.id === "gt90" && b.acc < techniqueStats.breakevenPct + 20
                              ? "bg-amber-50/60"
                              : ""
                          }`}
                        >
                          <span className="font-sans font-semibold text-slate-700">
                            {b.label}
                          </span>
                          <span className="text-right text-slate-600">
                            {b.count}
                          </span>
                          <span
                            className={`text-right font-semibold ${
                              b.count === 0
                                ? "text-slate-300"
                                : b.acc >= 75
                                  ? "text-emerald-700"
                                  : b.acc < techniqueStats.breakevenPct
                                    ? "text-rose-700"
                                    : "text-slate-800"
                            }`}
                          >
                            {b.count > 0 ? `${b.acc}%` : "—"}
                          </span>
                          <span className="text-right text-slate-500">
                            {b.count > 0 ? `${b.avg}s` : "—"}
                          </span>
                          <span
                            className={`text-right font-semibold ${
                              b.count === 0
                                ? "text-slate-300"
                                : b.net < 0
                                  ? "text-rose-700"
                                  : "text-emerald-700"
                            }`}
                          >
                            {b.count > 0
                              ? `${b.net > 0 ? "+" : ""}${formatReviewNumber(b.net)}`
                              : "—"}
                          </span>
                        </div>
                      ))}
                      </div>
                    </div>

                    {/* Paper Pacing Curve */}
                    <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
                      <div className="min-w-[280px]">
                      <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Paper Pacing Curve
                      </div>
                      <div className="grid grid-cols-5 px-2.5 py-1 text-[9px] font-semibold uppercase text-slate-400 border-b border-slate-100">
                        <span>Range</span>
                        <span className="text-right">Qs</span>
                        <span className="text-right">Acc</span>
                        <span className="text-right">Avg</span>
                        <span className="text-right">Net</span>
                      </div>
                      {techniqueStats.pacingSections.map((s) => (
                        <div
                          key={s.label}
                          className="grid grid-cols-5 px-2.5 py-1.5 text-[11px] font-mono border-b last:border-b-0 border-slate-100"
                        >
                          <span className="font-sans font-semibold text-slate-700">
                            {s.label}
                          </span>
                          <span className="text-right text-slate-600">
                            {s.count}
                          </span>
                          <span
                            className={`text-right font-semibold ${
                              s.count === 0
                                ? "text-slate-300"
                                : s.acc >= 75
                                  ? "text-emerald-700"
                                  : s.acc < techniqueStats.breakevenPct
                                    ? "text-rose-700"
                                    : "text-slate-800"
                            }`}
                          >
                            {s.count > 0 ? `${s.acc}%` : "—"}
                          </span>
                          <span className="text-right text-slate-500">
                            {s.count > 0 ? `${s.avg}s` : "—"}
                          </span>
                          <span
                            className={`text-right font-semibold ${
                              s.count === 0
                                ? "text-slate-300"
                                : s.net < 0
                                  ? "text-rose-700"
                                  : "text-emerald-700"
                            }`}
                          >
                            {s.count > 0
                              ? `${s.net > 0 ? "+" : ""}${formatReviewNumber(s.net)}`
                              : "—"}
                          </span>
                        </div>
                      ))}
                      </div>
                    </div>

                    {/* Confidence Tier ROI Table (when tagged) */}
                    {techniqueStats.confidenceRows.length > 0 && (
                      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
                        <div className="min-w-[280px]">
                        <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Confidence ROI (Click to Filter)
                        </div>
                        <div className="grid grid-cols-5 px-2.5 py-1 text-[9px] font-semibold uppercase text-slate-400 border-b border-slate-100">
                          <span>Tier</span>
                          <span className="text-right">Qs</span>
                          <span className="text-right">Hit</span>
                          <span className="text-right">vs BE</span>
                          <span className="text-right">Net</span>
                        </div>
                        {techniqueStats.confidenceRows.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() =>
                              onSelectFilter(r.id, {
                                ...EMPTY_FILTER_STATE,
                                confidence: r.id,
                              })
                            }
                            className={`w-full grid grid-cols-5 px-2.5 py-1.5 text-[11px] font-mono border-b last:border-b-0 border-slate-100 hover:bg-slate-50 transition-colors cursor-pointer ${
                              r.net < 0 ? "bg-rose-50/60" : ""
                            }`}
                          >
                            <span className="font-sans font-semibold text-left text-slate-700">
                              {r.label}
                            </span>
                            <span className="text-right text-slate-600">
                              {r.count}
                            </span>
                            <span className="text-right text-slate-800 font-semibold">
                              {r.acc}%
                            </span>
                            <span
                              className={`text-right font-semibold ${
                                r.deltaBe >= 0
                                  ? "text-emerald-700"
                                  : "text-rose-700"
                              }`}
                            >
                              {r.deltaBe >= 0 ? "+" : ""}
                              {r.deltaBe}%
                            </span>
                            <span
                              className={`text-right font-semibold ${
                                r.net < 0
                                  ? "text-rose-700"
                                  : "text-emerald-700"
                              }`}
                            >
                              {r.net > 0 ? "+" : ""}
                              {formatReviewNumber(r.net)}
                            </span>
                          </button>
                        ))}
                        </div>
                      </div>
                    )}

                    {/* Flagged vs Unflagged + Altered Summary */}
                    <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                      <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 space-y-0.5">
                        <span className="uppercase font-bold text-slate-400 block">
                          Flagged vs Rest
                        </span>
                        <div className="font-mono text-slate-800 font-semibold">
                          Flag:{" "}
                          {techniqueStats.flagged.count > 0
                            ? `${techniqueStats.flagged.count} · ${techniqueStats.flagged.acc}% · ${techniqueStats.flagged.avg}s`
                            : "0 Qs"}
                        </div>
                        <div className="font-mono text-slate-500">
                          Rest:{" "}
                          {techniqueStats.unflagged.count > 0
                            ? `${techniqueStats.unflagged.count} · ${techniqueStats.unflagged.acc}% · ${techniqueStats.unflagged.avg}s`
                            : "0 Qs"}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (techniqueStats.altered.count > 0) {
                            onSelectFilter("altered", {
                              ...EMPTY_FILTER_STATE,
                              altered: true,
                            });
                          }
                        }}
                        className={`text-left rounded-lg border border-slate-200 bg-white px-2.5 py-2 space-y-0.5 ${
                          techniqueStats.altered.count > 0
                            ? "hover:border-indigo-300 hover:bg-indigo-50/30 cursor-pointer"
                            : "cursor-default"
                        }`}
                      >
                        <span className="uppercase font-bold text-slate-400 block">
                          Altered Summary
                        </span>
                        <div className="font-mono text-slate-800 font-semibold">
                          {techniqueStats.altered.count} Qs ·{" "}
                          {techniqueStats.altered.wr} W→R ·{" "}
                          {techniqueStats.altered.rw} R→W
                        </div>
                        <div
                          className={`font-mono font-semibold ${
                            techniqueStats.altered.net < 0
                              ? "text-rose-700"
                              : techniqueStats.altered.net > 0
                                ? "text-emerald-700"
                                : "text-slate-500"
                          }`}
                        >
                          {techniqueStats.altered.net > 0 ? "+" : ""}
                          {formatReviewNumber(techniqueStats.altered.net)} pts
                          net
                        </div>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
