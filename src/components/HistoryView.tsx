"use client";

import { isClozeAttempt } from "../lib/attemptAnalytics";
import {
  computeSubjectiveAttemptMetrics,
  isAttemptIncludedInSubjectiveDashboard,
} from "../lib/subjective";
import {
  AlertTriangle,
  Award,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  Grid2X2,
  History,
  Layers,
  List,
  RotateCcw,
  Search,
  Target,
  Trash2,
  TrendingUp,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useApp } from "../context/AppContext";
import {
  formatDateTime,
  formatTimeSeconds,
  getAttemptPercentage,
  getPaperCutoffStatus,
  isCompletedMockAttempt,
  isRetestAttempt,
} from "../lib/defaults";
import dynamic from "next/dynamic";
import { Attempt } from "../lib/types";
const LongitudinalTrendChart = dynamic(
  () =>
    import("./history/LongitudinalTrendChart").then(
      (mod) => mod.LongitudinalTrendChart,
    ),
  { ssr: false },
);
const MistakeNotebook = dynamic(
  () => import("./history/MistakeNotebook").then((mod) => mod.MistakeNotebook),
  { ssr: false },
);

interface HistoryViewProps {
  attempts: Attempt[];
  onViewAttempt: (attempt: Attempt) => void;
  onDeleteAttempt: (attemptId: string) => void;
}

const HISTORY_FILTER_STORAGE_KEY = "upsc_history_filter_state";

export function HistoryView({
  attempts,
  onViewAttempt,
  onDeleteAttempt,
}: HistoryViewProps) {
  const { papers, hiddenPaperIds = [], handleStartExam } = useApp();
  const [search, setSearch] = useState("");
  const [dateFilter, setDateFilter] = useState<
    "all" | "today" | "7d" | "30d" | "90d" | "custom"
  >("all");
  const [customDate, setCustomDate] = useState("");
  const [viewMode, setViewMode] = useState<"all" | "cumulative">("all");
  const [paperTypeFilter, setPaperTypeFilter] = useState<
    "objective" | "subjective" | "mistakes"
  >("objective");
  const [performanceViewMode, setPerformanceViewMode] = useState<
    "grid" | "list"
  >("grid");
  const [visibleGroupCount, setVisibleGroupCount] = useState(20);
  const [selectedAttemptByPaper, setSelectedAttemptByPaper] = useState<
    Record<string, string>
  >({});
  const [mounted, setMounted] = useState(false);

  // Restore history view filters on mount
  useEffect(() => {
    setMounted(true);
    try {
      const raw = localStorage.getItem(HISTORY_FILTER_STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (typeof saved.search === "string") setSearch(saved.search);
        if (saved.viewMode === "all" || saved.viewMode === "cumulative") {
          setViewMode(saved.viewMode);
        }
        if (
          saved.paperTypeFilter === "objective" ||
          saved.paperTypeFilter === "subjective"
        ) {
          setPaperTypeFilter(saved.paperTypeFilter);
        }
        if (
          saved.performanceViewMode === "grid" ||
          saved.performanceViewMode === "list"
        ) {
          setPerformanceViewMode(saved.performanceViewMode);
        }
      }
    } catch {}
  }, []);

  // Persist history filters
  useEffect(() => {
    if (!mounted) return;
    try {
      localStorage.setItem(
        HISTORY_FILTER_STORAGE_KEY,
        JSON.stringify({
          search,
          viewMode,
          paperTypeFilter,
          performanceViewMode,
        }),
      );
    } catch {}
  }, [mounted, search, viewMode, paperTypeFilter, performanceViewMode]);

  const paperMap = useMemo(
    () => new Map(papers.map((p) => [p.id, p])),
    [papers],
  );

  const isSubjectiveAttempt = (attempt: Attempt) =>
    attempt.examType === "subjective" ||
    attempt.category === "mains" ||
    paperMap.get(attempt.paperId)?.examType === "subjective";

  const objectiveAttemptsAll = useMemo(() => {
    return attempts.filter(
      (a) =>
        !isSubjectiveAttempt(a) &&
        isCompletedMockAttempt(a, paperMap.get(a.paperId)),
    );
  }, [attempts, paperMap]);

  const subjectiveAttemptsAll = useMemo(() => {
    return attempts
      .filter(
        (a) =>
          isSubjectiveAttempt(a) &&
          Boolean(a.finishedAt) &&
          !isRetestAttempt(a, paperMap.get(a.paperId)),
      )
      .map((a) => {
        if (Object.keys(a.answers || {}).length === 0) return a;
        const paper = paperMap.get(a.paperId);
        const m = computeSubjectiveAttemptMetrics(a, paper);
        return {
          ...a,
          totalMarks: m.maxScore,
          answered: m.answered,
          correct: m.strongCount,
          partial: m.partialCount,
          incorrect: m.needsWorkCount,
          unattempted: m.unattempted,
          score: m.score,
          maxScore: m.maxScore,
          percentagePct: m.percentagePct,
          accuracyPct: m.attemptYieldPct,
        };
      });
  }, [attempts, paperMap]);

  // Bifurcated pool: Objective vs Subjective (mutually exclusive)
  const allMockAttempts =
    paperTypeFilter === "objective"
      ? objectiveAttemptsAll
      : subjectiveAttemptsAll;

  const mockAttempts = useMemo(() => {
    if (dateFilter === "all") return allMockAttempts;
    const now = new Date();
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    ).getTime();

    return allMockAttempts.filter((a) => {
      const ts = new Date(a.finishedAt || a.startedAt).getTime();
      if (Number.isNaN(ts)) return false;
      if (dateFilter === "today") return ts >= startOfToday;
      if (dateFilter === "7d")
        return ts >= startOfToday - 6 * 24 * 60 * 60 * 1000;
      if (dateFilter === "30d")
        return ts >= startOfToday - 29 * 24 * 60 * 60 * 1000;
      if (dateFilter === "90d")
        return ts >= startOfToday - 89 * 24 * 60 * 60 * 1000;
      if (dateFilter === "custom" && customDate) {
        const d = new Date(a.finishedAt || a.startedAt);
        const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        return ymd === customDate;
      }
      return true;
    });
  }, [allMockAttempts, dateFilter, customDate]);

  // Group by paper for cumulative tracking
  const groupedByPaper = useMemo(() => {
    const map = new Map<
      string,
      {
        paperId: string;
        paperLabel: string;
        paper?: (typeof papers)[0];
        attempts: Attempt[];
        initialAttempt: Attempt;
        latestAttempt: Attempt;
        bestAttempt: Attempt;
        scoreDelta: number;
        accuracyDelta: number;
        avgScore: number;
        avgAccuracy: number;
        correctedCount: number;
        persistentWrongCount: number;
      }
    >();

    const sorted = [...mockAttempts].sort(
      (a, b) =>
        new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime(),
    );

    sorted.forEach((att) => {
      const existing = map.get(att.paperId);
      const matchedPaper = paperMap.get(att.paperId);
      if (!existing) {
        map.set(att.paperId, {
          paperId: att.paperId,
          paperLabel: att.paperLabel,
          paper: matchedPaper,
          attempts: [att],
          initialAttempt: att,
          latestAttempt: att,
          bestAttempt: att,
          scoreDelta: 0,
          accuracyDelta: 0,
          avgScore: att.score,
          avgAccuracy: att.accuracyPct,
          correctedCount: 0,
          persistentWrongCount: 0,
        });
      } else {
        existing.attempts.push(att);
        existing.latestAttempt = att;
        if (att.score > existing.bestAttempt.score) {
          existing.bestAttempt = att;
        }
        existing.scoreDelta =
          Math.round((att.score - existing.initialAttempt.score) * 100) / 100;
        existing.accuracyDelta =
          Math.round(
            (att.accuracyPct - existing.initialAttempt.accuracyPct) * 10,
          ) / 10;
        const sumScore = existing.attempts.reduce((sum, a) => sum + a.score, 0);
        const sumAcc = existing.attempts.reduce(
          (sum, a) => sum + a.accuracyPct,
          0,
        );
        existing.avgScore =
          Math.round((sumScore / existing.attempts.length) * 10) / 10;
        existing.avgAccuracy =
          Math.round((sumAcc / existing.attempts.length) * 10) / 10;

        // Calculate mistake resolutions between initial and latest attempt
        const initialAns = existing.initialAttempt.answers || {};
        const latestAns = att.answers || {};
        let corrected = 0;
        let persistent = 0;
        Object.keys(initialAns).forEach((qKey) => {
          const qNo = Number(qKey);
          const iQ = initialAns[qNo];
          const lQ = latestAns[qNo];
          if (iQ && lQ) {
            if (iQ.isCorrect === false && lQ.isCorrect === true) corrected++;
            else if (iQ.isCorrect === false && lQ.isCorrect === false)
              persistent++;
          }
        });
        existing.correctedCount = corrected;
        existing.persistentWrongCount = persistent;
      }
    });

    return Array.from(map.values()).sort(
      (a, b) =>
        new Date(b.latestAttempt.startedAt).getTime() -
        new Date(a.latestAttempt.startedAt).getTime(),
    );
  }, [mockAttempts, papers]);

  const filteredGrouped = useMemo(() => {
    return groupedByPaper.filter((g) =>
      g.paperLabel.toLowerCase().includes(search.toLowerCase()),
    );
  }, [groupedByPaper, search]);

  // Retain Cloze papers in the review list, separate from aggregate metrics.
  const clozeIds = useMemo(
    () =>
      new Set(
        objectiveAttemptsAll
          .filter((a) => isClozeAttempt(a, paperMap.get(a.paperId)))
          .map((a) => a.id),
      ),
    [objectiveAttemptsAll, paperMap],
  );
  const scoredAttempts = useMemo(
    () =>
      mockAttempts.filter((a) => {
        if (clozeIds.has(a.id)) return false;
        if (
          paperTypeFilter === "subjective" &&
          !isAttemptIncludedInSubjectiveDashboard(a, paperMap.get(a.paperId))
        ) {
          return false;
        }
        return true;
      }),
    [mockAttempts, clozeIds, paperTypeFilter, paperMap],
  );
  // Calculate quick metrics if mock attempts exist
  const totalMocks = scoredAttempts.length;
  const avgScore =
    totalMocks > 0
      ? Math.round(
          (scoredAttempts.reduce((acc, a) => acc + a.score, 0) / totalMocks) *
            10,
        ) / 10
      : 0;
  const avgAccuracy =
    totalMocks > 0
      ? Math.round(
          (scoredAttempts.reduce((acc, a) => acc + a.accuracyPct, 0) /
            totalMocks) *
            10,
        ) / 10
      : 0;

  const avgMaxScore =
    totalMocks > 0
      ? Math.round(
          (scoredAttempts.reduce((acc, a) => acc + (a.maxScore || 200), 0) /
            totalMocks) *
            10,
        ) / 10
      : 200;

  return (
    <div className="page-container space-y-6">
      {/* Header */}
      <div className="page-heading">
        <div>
          <p className="page-eyebrow">
            {paperTypeFilter === "objective"
              ? `Objective (MCQ + Cloze) · ${totalMocks} ${totalMocks === 1 ? "mock" : "mocks"}`
              : paperTypeFilter === "subjective"
                ? `Subjective (Mains) · ${totalMocks} ${totalMocks === 1 ? "paper" : "papers"}`
                : "Mistake Notebook"}
          </p>
          <h1 className="page-title">Performance</h1>
          <p className="page-description">
            {paperTypeFilter === "objective"
              ? "Review objective Prelims MCQ & Cloze results and compare progress independently across attempts."
              : "Review subjective Mains answer evaluations, AI examiner feedback, and subject trajectories."}
          </p>
        </div>

        {/* View Mode Toggle & Paper Type Bifurcation */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto flex-wrap">
          {/* Objective vs Subjective Bifurcation */}
          <div
            role="tablist"
            aria-label="Paper type filter"
            className="grid grid-cols-2 sm:inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200/80 text-xs font-medium shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={paperTypeFilter === "objective"}
              onClick={() => setPaperTypeFilter("objective")}
              className={`cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 whitespace-nowrap transition-colors ${
                paperTypeFilter === "objective"
                  ? "bg-white text-indigo-700 shadow-xs font-semibold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span>Objective</span>
              <span
                className={`text-[11px] font-mono px-1.5 py-0.2 rounded-full ${paperTypeFilter === "objective" ? "bg-indigo-50 text-indigo-700" : "bg-slate-200/70 text-slate-600"}`}
              >
                {objectiveAttemptsAll.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={paperTypeFilter === "subjective"}
              onClick={() => setPaperTypeFilter("subjective")}
              className={`cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 whitespace-nowrap transition-colors ${
                paperTypeFilter === "subjective"
                  ? "bg-white text-indigo-700 shadow-xs font-semibold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span>Subjective</span>
              <span
                className={`text-[11px] font-mono px-1.5 py-0.2 rounded-full ${paperTypeFilter === "subjective" ? "bg-indigo-50 text-indigo-700" : "bg-slate-200/70 text-slate-600"}`}
              >
                {subjectiveAttemptsAll.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={paperTypeFilter === "mistakes"}
              onClick={() => setPaperTypeFilter("mistakes")}
              className={`cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 whitespace-nowrap transition-colors ${
                paperTypeFilter === "mistakes"
                  ? "bg-white text-rose-700 shadow-xs font-semibold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span>Mistakes</span>
            </button>
          </div>
          {/* Segmented Control with inline whitespace-nowrap counts */}
          <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200/80 text-xs font-medium shrink-0">
            <button
              onClick={() => setViewMode("all")}
              className={`cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 whitespace-nowrap transition-colors ${
                viewMode === "all"
                  ? "bg-white text-indigo-700 shadow-xs font-semibold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <History className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
              <span>Exam Papers</span>
              <span
                className={`text-[11px] font-mono px-1.5 py-0.2 rounded-full ${viewMode === "all" ? "bg-indigo-50 text-indigo-700" : "bg-slate-200/70 text-slate-600"}`}
              >
                {groupedByPaper.length}
              </span>
            </button>
            <button
              onClick={() => setViewMode("cumulative")}
              className={`cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 whitespace-nowrap transition-colors ${
                viewMode === "cumulative"
                  ? "bg-white text-indigo-700 shadow-xs font-semibold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Layers className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
              <span>Cumulative</span>
              <span
                className={`text-[11px] font-mono px-1.5 py-0.2 rounded-full ${viewMode === "cumulative" ? "bg-indigo-50 text-indigo-700" : "bg-slate-200/70 text-slate-600"}`}
              >
                {groupedByPaper.length}
              </span>
            </button>
          </div>

          {/* Layout switcher */}
          <div className="flex items-center gap-2 self-end sm:self-auto">
            <div
              className="inline-flex items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-100 p-0.5 shrink-0"
              aria-label="Performance layout"
            >
              <button
                type="button"
                onClick={() => setPerformanceViewMode("grid")}
                aria-label="Show performance as grid"
                aria-pressed={performanceViewMode === "grid"}
                className={`cursor-pointer rounded-lg p-1.5 transition-colors ${
                  performanceViewMode === "grid"
                    ? "bg-white text-indigo-700 shadow-xs"
                    : "text-slate-500 hover:text-slate-900"
                }`}
              >
                <Grid2X2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPerformanceViewMode("list")}
                aria-label="Show performance as list"
                aria-pressed={performanceViewMode === "list"}
                className={`cursor-pointer rounded-lg p-1.5 transition-colors ${
                  performanceViewMode === "list"
                    ? "bg-white text-indigo-700 shadow-xs"
                    : "text-slate-500 hover:text-slate-900"
                }`}
              >
                <List className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {paperTypeFilter === "mistakes" ? (
        <MistakeNotebook attempts={attempts} />
      ) : (
        <>
          {/* Attempted Paper Search & Date Filter Bar (Top) */}
          {allMockAttempts.length > 0 && (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search attempted papers by title, subject, year, or mode..."
                  className="w-full rounded-2xl border border-slate-200 bg-white pl-10 pr-16 py-2.5 text-xs sm:text-sm text-slate-800 placeholder-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none transition-all shadow-2xs"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="absolute right-3 top-2 rounded-lg bg-slate-100 hover:bg-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition-colors cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:shrink-0">
                <div className="relative min-w-0">
                  <Calendar className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <select
                    aria-label="Filter attempts by date"
                    value={dateFilter}
                    onChange={(e) => {
                      const val = e.target.value as typeof dateFilter;
                      setDateFilter(val);
                      if (val !== "custom") setCustomDate("");
                    }}
                    className="w-full min-h-11 sm:w-auto rounded-2xl border border-slate-200 bg-white pl-9 pr-3 py-2.5 text-xs sm:text-sm font-medium text-slate-700 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none transition-all shadow-2xs cursor-pointer"
                  >
                    <option value="all">All Dates</option>
                    <option value="today">Today</option>
                    <option value="7d">Last 7 Days</option>
                    <option value="30d">Last 30 Days</option>
                    <option value="90d">Last 90 Days</option>
                    <option value="custom">Specific Date</option>
                  </select>
                </div>

                {dateFilter === "custom" && (
                  <input
                    type="date"
                    aria-label="Pick specific attempt date"
                    value={customDate}
                    onChange={(e) => setCustomDate(e.target.value)}
                    className="w-full min-w-0 min-h-11 sm:w-auto rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none transition-all shadow-2xs"
                  />
                )}
              </div>
            </div>
          )}

          {mockAttempts.length > scoredAttempts.length && !search && (
            <p className="text-xs text-slate-600">
              {paperTypeFilter === "subjective"
                ? "Subjective tests opted out of the overall dashboard remain available for review and are excluded from aggregate statistics."
                : "Cloze tests remain available for review and are excluded from overall statistics."}
            </p>
          )}
          {totalMocks > 0 && !search && (
            <div className="grid grid-cols-3 gap-2 sm:gap-4">
              <div className="bi-card p-2.5 sm:p-4 flex items-center gap-2 sm:gap-3 rounded-xl sm:rounded-2xl">
                <div className="h-7 w-7 sm:h-9 sm:w-9 rounded-lg sm:rounded-xl bg-indigo-50 border border-indigo-100/80 flex items-center justify-center text-indigo-600 shrink-0">
                  <Award className="h-3.5 w-3.5 sm:h-4.5 sm:w-4.5" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 block">
                    Attempts
                  </span>
                  <div className="text-base sm:text-xl font-bold text-slate-900 font-mono mt-0.5 break-words">
                    {totalMocks}
                  </div>
                </div>
              </div>

              <div className="bi-card p-2.5 sm:p-4 flex items-center gap-2 sm:gap-3 rounded-xl sm:rounded-2xl">
                <div className="h-7 w-7 sm:h-9 sm:w-9 rounded-lg sm:rounded-xl bg-emerald-50 border border-emerald-100/80 flex items-center justify-center text-emerald-600 shrink-0">
                  <Target className="h-3.5 w-3.5 sm:h-4.5 sm:w-4.5" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 block">
                    Avg Score
                  </span>
                  <div className="text-base sm:text-xl font-bold text-slate-900 font-mono mt-0.5 break-words">
                    {avgScore}{" "}
                    <span className="block sm:inline text-[10px] sm:text-xs text-slate-500 font-normal">
                      /{avgMaxScore}
                    </span>
                  </div>
                </div>
              </div>

              <div className="bi-card p-2.5 sm:p-4 flex items-center gap-2 sm:gap-3 rounded-xl sm:rounded-2xl">
                <div className="h-7 w-7 sm:h-9 sm:w-9 rounded-lg sm:rounded-xl bg-teal-50 border border-teal-100/80 flex items-center justify-center text-teal-600 shrink-0">
                  <Zap className="h-3.5 w-3.5 sm:h-4.5 sm:w-4.5" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 block">
                    {paperTypeFilter === "subjective"
                      ? "Avg Yield · Evaluated"
                      : "Accuracy"}
                  </span>
                  <div className="text-base sm:text-xl font-bold text-teal-700 font-mono mt-0.5 break-words">
                    {paperTypeFilter === "subjective"
                      ? `${avgAccuracy}% (${scoredAttempts.filter((a) => a.score > 0 || a.correct > 0 || (a.partial ?? 0) > 0 || Boolean(a.generalNotes)).length}/${totalMocks})`
                      : `${avgAccuracy}%`}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Independent Longitudinal Performance Trajectory & Direction Breakdown */}
          {((paperTypeFilter === "subjective" && mockAttempts.length > 0) ||
            totalMocks > 0) &&
            !search && (
              <LongitudinalTrendChart
                key={paperTypeFilter}
                examMode={
                  paperTypeFilter === "subjective" ? "subjective" : "objective"
                }
                attempts={
                  paperTypeFilter === "subjective"
                    ? scoredAttempts.length > 0
                      ? scoredAttempts
                      : mockAttempts
                    : scoredAttempts.length > 0
                      ? scoredAttempts
                      : mockAttempts
                }
                papers={papers}
                onSelectAttempt={onViewAttempt}
              />
            )}

          {/* =========================================================================
          MODE 1: CUMULATIVE BY PAPER VIEW
         ========================================================================= */}
          {viewMode === "cumulative" ? (
            filteredGrouped.length === 0 ? (
              <div className="bi-card rounded-2xl p-12 text-center border-dashed border-slate-300">
                <Layers className="mx-auto h-12 w-12 text-slate-400 mb-3" />
                <h3 className="text-base font-bold text-slate-800">
                  No cumulative papers found
                </h3>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  {search
                    ? "No papers matched your search filter."
                    : "Complete mock exams to track repeated attempts and cumulative improvement over time."}
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                {filteredGrouped.map((group) => {
                  const hasMultiple = group.attempts.length > 1;
                  const paperDeleted =
                    !group.paper && !hiddenPaperIds.includes(group.paperId);

                  return (
                    <div
                      key={group.paperId}
                      className="bi-card p-5 sm:p-6 space-y-5 rounded-2xl shadow-xs border border-slate-200 hover:border-indigo-200 transition-all"
                    >
                      {/* Header: Title, Attempt Count, and Re-attempt CTA */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-medium uppercase tracking-wider text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200/60 font-mono">
                              {group.paper?.year || "UPSC"}
                            </span>
                            <span className="text-xs font-medium text-slate-500 font-mono">
                              {group.attempts.length}{" "}
                              {group.attempts.length === 1
                                ? "Attempt Logged"
                                : "Attempts Recorded Separately"}
                            </span>
                            {paperDeleted && (
                              <span
                                className="inline-flex items-center justify-center rounded-md bg-amber-50 p-1 text-amber-600"
                                aria-label="Linked paper deleted"
                                title="The paper linked to this assessment has been deleted."
                              >
                                <AlertTriangle className="h-3.5 w-3.5" />
                              </span>
                            )}
                          </div>
                          <h3
                            title={group.paperLabel}
                            className="text-sm sm:text-base font-semibold text-slate-900 line-clamp-2"
                          >
                            {group.paperLabel}
                          </h3>
                        </div>

                        {group.paper && (
                          <button
                            onClick={() =>
                              handleStartExam(group.paper!, "mock")
                            }
                            className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-all shadow-xs self-start sm:self-auto active:scale-[0.98]"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Re-attempt Mock</span>
                          </button>
                        )}
                      </div>

                      {/* Cumulative Progress Summary Bar */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3">
                          <span className="text-[10px] uppercase font-medium text-slate-400 block tracking-wider">
                            Initial Attempt
                          </span>
                          <div className="text-base font-bold text-slate-700 font-mono mt-0.5">
                            {Number(group.initialAttempt.score).toFixed(
                              group.initialAttempt.score % 1 !== 0 ? 2 : 0,
                            )}{" "}
                            <span className="text-xs font-normal text-slate-400">
                              / {group.initialAttempt.maxScore}
                            </span>
                          </div>
                          <span className="text-[10px] text-slate-500 font-medium">
                            {Math.round(group.initialAttempt.accuracyPct || 0)}%{" "}
                            {paperTypeFilter === "subjective"
                              ? "yield"
                              : "accuracy"}
                          </span>
                        </div>

                        <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3">
                          <span className="text-[10px] uppercase font-medium text-slate-400 block tracking-wider">
                            Latest Attempt
                          </span>
                          <div className="text-base font-bold text-slate-900 font-mono mt-0.5">
                            {Number(group.latestAttempt.score).toFixed(
                              group.latestAttempt.score % 1 !== 0 ? 2 : 0,
                            )}{" "}
                            <span className="text-xs font-normal text-slate-400">
                              / {group.latestAttempt.maxScore}
                            </span>
                          </div>
                          <span className="text-[10px] text-slate-500 font-medium">
                            {Math.round(group.latestAttempt.accuracyPct || 0)}%{" "}
                            {paperTypeFilter === "subjective"
                              ? "yield"
                              : "accuracy"}
                          </span>
                        </div>

                        <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/60 p-3">
                          <span className="text-[10px] uppercase font-medium text-emerald-800 block tracking-wider">
                            Score Trajectory
                          </span>
                          <div className="text-base font-bold font-mono mt-0.5 text-emerald-800 flex items-center gap-1">
                            <TrendingUp className="h-4 w-4 text-emerald-600" />
                            <span>
                              {group.scoreDelta >= 0
                                ? `+${Number(group.scoreDelta.toFixed(2))}`
                                : Number(group.scoreDelta.toFixed(2))}{" "}
                              pts
                            </span>
                          </div>
                          <span className="text-[10px] text-emerald-700 font-medium">
                            {group.accuracyDelta >= 0
                              ? `+${Math.round(group.accuracyDelta)}%`
                              : `${Math.round(group.accuracyDelta)}%`}{" "}
                            {paperTypeFilter === "subjective"
                              ? "yield"
                              : "accuracy"}
                          </span>
                        </div>

                        <div className="rounded-xl bg-indigo-50/70 border border-indigo-200/60 p-3">
                          <span className="text-[10px] uppercase font-medium text-indigo-700 block tracking-wider">
                            Personal Best
                          </span>
                          <div className="text-base font-bold text-indigo-900 font-mono mt-0.5">
                            {Number(group.bestAttempt.score).toFixed(
                              group.bestAttempt.score % 1 !== 0 ? 2 : 0,
                            )}{" "}
                            <span className="text-xs font-normal text-indigo-400">
                              / {group.bestAttempt.maxScore}
                            </span>
                          </div>
                          <span className="text-[10px] text-indigo-600 font-medium">
                            {Math.round(group.bestAttempt.accuracyPct || 0)}%{" "}
                            {paperTypeFilter === "subjective"
                              ? "yield"
                              : "accuracy"}
                          </span>
                        </div>
                      </div>

                      {/* Learning Insights for Multiple Attempts */}
                      {hasMultiple && (
                        <div className="rounded-xl bg-slate-50 p-3 border border-slate-200/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 flex-wrap">
                            {group.correctedCount > 0 && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-100/70 px-2.5 py-0.5 rounded-full">
                                <Check className="h-3 w-3" />
                                <span>
                                  {group.correctedCount} Errors Corrected in
                                  Latest Attempt
                                </span>
                              </span>
                            )}
                            {group.persistentWrongCount > 0 && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-100/70 px-2.5 py-0.5 rounded-full">
                                <AlertTriangle className="h-3 w-3" />
                                <span>
                                  {group.persistentWrongCount} Persistent
                                  Mistakes
                                </span>
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-400 font-medium">
                            All {group.attempts.length} attempts preserved
                            separately
                          </span>
                        </div>
                      )}

                      {/* Mobile Attempt Cards (< sm) */}
                      <div className="block sm:hidden space-y-2">
                        {group.attempts.map((att, idx) => (
                          <div
                            key={att.id}
                            onClick={() => onViewAttempt(att)}
                            className="p-3 rounded-xl border border-slate-200 bg-white shadow-2xs space-y-2 cursor-pointer hover:border-indigo-300 transition-colors"
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold font-mono text-slate-900 bg-slate-100 px-2 py-0.5 rounded">
                                Attempt #{idx + 1}
                              </span>
                              <span className="text-slate-400 font-mono flex items-center gap-1 text-[11px]">
                                <Clock className="h-3 w-3 text-slate-400" />
                                {formatTimeSeconds(att.durationSeconds)}
                              </span>
                            </div>

                            <div className="text-[11px] text-slate-500 font-medium">
                              {formatDateTime(att.startedAt)}
                            </div>

                            <div className="flex items-center justify-between text-xs pt-1.5 border-t border-slate-100">
                              <div>
                                <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-medium">
                                  Score
                                </span>
                                <span className="font-mono font-bold text-slate-900 text-sm">
                                  {att.score} / {att.maxScore}
                                </span>
                                <span className="ml-1 text-[10px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1 py-0.2 rounded">
                                  {getAttemptPercentage(att)}%
                                </span>
                              </div>

                              <div className="text-right">
                                <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-medium">
                                  {paperTypeFilter === "subjective"
                                    ? "Attempt Yield"
                                    : "Accuracy"}
                                </span>
                                <span className="font-mono font-bold text-teal-700 text-sm">
                                  {Math.round(att.accuracyPct || 0)}%
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 text-[11px]">
                              <div className="font-mono text-slate-500">
                                {paperTypeFilter === "subjective" ? (
                                  <>
                                    <span className="text-emerald-600 font-semibold">
                                      {att.correct}S
                                    </span>{" "}
                                    /{" "}
                                    <span className="text-amber-600 font-semibold">
                                      {att.partial ?? 0}P
                                    </span>{" "}
                                    /{" "}
                                    <span className="text-rose-600 font-semibold">
                                      {att.incorrect}NW
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <span className="text-emerald-600 font-semibold">
                                      {att.correct}C
                                    </span>{" "}
                                    /{" "}
                                    <span className="text-rose-600 font-semibold">
                                      {att.incorrect}W
                                    </span>{" "}
                                    / <span>{att.unattempted}S</span>
                                  </>
                                )}
                              </div>
                              <span className="font-semibold text-indigo-600 flex items-center gap-0.5">
                                Review <ChevronRight className="h-3 w-3" />
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Individual Attempt Records Table (>= sm) */}
                      <div className="hidden sm:block overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full text-left text-xs border-collapse">
                          <thead>
                            <tr className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                              <th className="py-2.5 px-3">Attempt</th>
                              <th className="py-2.5 px-3">Date</th>
                              <th className="py-2.5 px-3">Duration</th>
                              <th className="py-2.5 px-3">Net Score</th>
                              <th className="py-2.5 px-3">Percentage</th>
                              <th className="py-2.5 px-3">
                                {paperTypeFilter === "subjective"
                                  ? "Attempt Yield"
                                  : "Accuracy"}
                              </th>
                              <th className="py-2.5 px-3">Breakdown</th>
                              <th className="py-2.5 px-3 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 bg-white">
                            {group.attempts.map((att, idx) => (
                              <tr
                                key={att.id}
                                className="hover:bg-slate-50 transition-colors"
                              >
                                <td className="py-2 px-3 font-bold font-mono text-slate-800">
                                  #{idx + 1}
                                </td>
                                <td className="py-2 px-3 text-slate-600 font-medium">
                                  {formatDateTime(att.startedAt)}
                                </td>
                                <td className="py-2 px-3 font-mono text-slate-500">
                                  {formatTimeSeconds(att.durationSeconds)}
                                </td>
                                <td className="py-2 px-3 font-mono font-bold text-slate-900">
                                  {att.score} / {att.maxScore}
                                </td>
                                <td className="py-2 px-3 font-mono font-bold text-indigo-700">
                                  {getAttemptPercentage(att)}%
                                </td>
                                <td className="py-2 px-3 font-mono font-bold text-teal-700">
                                  {Math.round(att.accuracyPct || 0)}%
                                </td>
                                <td className="py-2 px-3 text-[11px] font-mono text-slate-500">
                                  {paperTypeFilter === "subjective" ? (
                                    <>
                                      <span className="text-emerald-600">
                                        {att.correct}S
                                      </span>{" "}
                                      /{" "}
                                      <span className="text-amber-600">
                                        {att.partial ?? 0}P
                                      </span>{" "}
                                      /{" "}
                                      <span className="text-rose-600">
                                        {att.incorrect}NW
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <span className="text-emerald-600">
                                        {att.correct}C
                                      </span>{" "}
                                      /{" "}
                                      <span className="text-rose-600">
                                        {att.incorrect}W
                                      </span>{" "}
                                      / <span>{att.unattempted}S</span>
                                    </>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-right">
                                  <button
                                    onClick={() => onViewAttempt(att)}
                                    className="cursor-pointer text-xs font-bold text-indigo-600 hover:text-indigo-800 underline underline-offset-2"
                                  >
                                    Review Report →
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : /* =========================================================================
           MODE 2: ALL ATTEMPTS CHRONOLOGICAL CARDS
           ========================================================================= */
          filteredGrouped.length === 0 ? (
            <div className="bi-card rounded-2xl p-12 text-center border-dashed border-slate-300">
              <History className="mx-auto h-12 w-12 text-slate-400 mb-3" />
              <h3 className="text-base font-bold text-slate-800">
                No mock exam attempts found
              </h3>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                {search
                  ? "No past mock tests matched your search."
                  : "Start a timed Mock Exam from the Question Papers library to generate your first assessment report."}
              </p>
            </div>
          ) : (
            <>
            <div
              className={
                performanceViewMode === "grid"
                  ? "grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
                  : "flex flex-col gap-3"
              }
            >
              {filteredGrouped.slice(0, visibleGroupCount).map((group) => {
                const hasMultiple = group.attempts.length > 1;
                const activeAttemptId =
                  selectedAttemptByPaper[group.paperId] ||
                  group.latestAttempt.id;
                const activeAttempt =
                  group.attempts.find((a) => a.id === activeAttemptId) ||
                  group.latestAttempt;
                const totalPaperAttempts = group.attempts.length;
                const matchedPaper = group.paper || paperMap.get(group.paperId);
                const paperDeleted =
                  !matchedPaper && !hiddenPaperIds.includes(group.paperId);

                const scoreColor =
                  activeAttempt.score >= 90
                    ? "text-emerald-700"
                    : activeAttempt.score >= 66
                      ? "text-amber-700"
                      : "text-slate-800";

                // Cutoff status for Objective; Evaluation status for Subjective
                const isSubjCard = paperTypeFilter === "subjective";
                const cutoffStatus = isSubjCard
                  ? null
                  : getPaperCutoffStatus(matchedPaper, activeAttempt);
                const cutoffBadge = cutoffStatus?.hasCutoff ? (
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-md flex items-center gap-1 ${
                      cutoffStatus.cutoffCleared
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200/60"
                        : "bg-rose-50 text-rose-700 border border-rose-200/60"
                    }`}
                  >
                    {cutoffStatus.cutoffCleared ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      <AlertTriangle className="h-3 w-3" />
                    )}
                    {cutoffStatus.badgeText}
                  </span>
                ) : isSubjCard ? (
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-md flex items-center gap-1 ${
                      activeAttempt.score > 0 ||
                      activeAttempt.correct > 0 ||
                      (activeAttempt.partial ?? 0) > 0 ||
                      Boolean(activeAttempt.generalNotes)
                        ? "bg-indigo-50 text-indigo-700 border border-indigo-200/70"
                        : activeAttempt.userSubmissionPdfUrl
                          ? "bg-amber-50 text-amber-800 border border-amber-200/70"
                          : "bg-slate-100 text-slate-600 border border-slate-200/70"
                    }`}
                  >
                    {activeAttempt.score > 0 ||
                    activeAttempt.correct > 0 ||
                    (activeAttempt.partial ?? 0) > 0 ||
                    Boolean(activeAttempt.generalNotes)
                      ? "Evaluated"
                      : activeAttempt.userSubmissionPdfUrl
                        ? "Booklet Attached"
                        : "Awaiting Eval"}
                  </span>
                ) : null;

                return (
                  <div
                    key={group.paperId}
                    className="relative group/stack flex flex-col"
                  >
                    {/* Clean, subtle layered shadow for re-attempted papers */}
                    {totalPaperAttempts > 2 && (
                      <div
                        aria-hidden="true"
                        className="absolute -bottom-2 -right-2 left-2 top-2 rounded-2xl bg-indigo-50/60 border border-indigo-200/40 -z-20 pointer-events-none"
                      />
                    )}
                    {hasMultiple && (
                      <div
                        aria-hidden="true"
                        className="absolute -bottom-1 -right-1 left-1 top-1 rounded-2xl bg-slate-100/80 border border-slate-200/60 -z-10 pointer-events-none"
                      />
                    )}

                    {/* Main Attempt Card */}
                    <div
                      onClick={() => onViewAttempt(activeAttempt)}
                      className={`cursor-pointer relative flex justify-between bi-card p-4 sm:p-5 group hover:border-indigo-300 transition-all shadow-xs bg-white rounded-2xl h-full flex-1 ${
                        performanceViewMode === "grid"
                          ? "flex-col"
                          : "flex-col md:grid md:grid-cols-[minmax(0,1fr)_minmax(180px,230px)] md:gap-6"
                      }`}
                    >
                      <div className="min-w-0 space-y-3">
                        {/* Top row: Status Badge & Attempt Count & Duration */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {cutoffBadge || (
                              <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200/60">
                                Evaluated
                              </span>
                            )}

                            {paperDeleted && (
                              <span
                                className="inline-flex items-center justify-center rounded-md bg-amber-50 p-1 text-amber-600"
                                aria-label="Linked paper deleted"
                                title="The paper linked to this assessment has been deleted."
                              >
                                <AlertTriangle className="h-3.5 w-3.5" />
                              </span>
                            )}

                            {hasMultiple ? (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-md border border-slate-200 text-[10px] font-mono overflow-x-auto max-w-[140px] sm:max-w-none"
                                title="Switch attempt to inspect"
                              >
                                {group.attempts.map((att, idx) => {
                                  const isAttActive =
                                    att.id === activeAttempt.id;
                                  return (
                                    <button
                                      key={att.id}
                                      type="button"
                                      onClick={() =>
                                        setSelectedAttemptByPaper((prev) => ({
                                          ...prev,
                                          [group.paperId]: att.id,
                                        }))
                                      }
                                      className={`px-1.5 py-0.2 rounded transition-all cursor-pointer ${
                                        isAttActive
                                          ? "bg-white text-indigo-700 shadow-2xs font-semibold"
                                          : "text-slate-500 hover:text-slate-800"
                                      }`}
                                      title={`View Attempt #${idx + 1}`}
                                    >
                                      #{idx + 1}
                                    </button>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="text-[10px] font-medium text-slate-500 font-mono">
                                Attempt 1
                              </span>
                            )}
                          </div>

                          <span className="text-xs text-slate-400 font-mono flex items-center gap-1">
                            <Clock className="h-3 w-3 text-slate-400" />
                            {formatTimeSeconds(activeAttempt.durationSeconds)}
                          </span>
                        </div>

                        {/* Title & Date */}
                        <div>
                          <h3
                            title={group.paperLabel}
                            className="text-sm font-semibold text-slate-900 group-hover:text-indigo-600 transition-colors leading-snug line-clamp-2"
                          >
                            {group.paperLabel}
                          </h3>
                          <div className="flex items-center justify-between text-xs text-slate-400 mt-1 font-normal">
                            <span>
                              {formatDateTime(activeAttempt.startedAt)}
                            </span>
                            {hasMultiple && group.scoreDelta !== 0 && (
                              <span
                                className={`text-[11px] font-medium font-mono ${
                                  group.scoreDelta > 0
                                    ? "text-emerald-700"
                                    : "text-rose-700"
                                }`}
                              >
                                {group.scoreDelta > 0
                                  ? `+${Number(group.scoreDelta.toFixed(2))}`
                                  : Number(group.scoreDelta.toFixed(2))}{" "}
                                pts
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Score & Accuracy Box - Clean card style */}
                        <div className="flex items-center justify-between rounded-xl bg-slate-50/90 px-3 py-2 sm:px-3.5 sm:py-2.5 border border-slate-200/70">
                          <div className="min-w-0">
                            <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-medium">
                              Score
                            </span>
                            <div className="flex items-baseline gap-1 sm:gap-1.5 mt-0.5 min-w-0 flex-wrap">
                              <span
                                className={`text-lg sm:text-xl font-bold font-mono ${scoreColor}`}
                              >
                                {Number(activeAttempt.score).toFixed(
                                  activeAttempt.score % 1 !== 0 ? 2 : 0,
                                )}
                              </span>
                              <span className="text-xs text-slate-400 font-mono">
                                / {activeAttempt.maxScore}
                              </span>
                              <span className="text-[10px] sm:text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.2 rounded-md">
                                {getAttemptPercentage(activeAttempt)}%
                              </span>
                            </div>
                          </div>
                          <div className="text-right shrink-0 pl-2">
                            <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-medium">
                              {isSubjCard ? "Attempt Yield" : "Accuracy"}
                            </span>
                            <div className="text-base sm:text-lg font-bold text-teal-700 font-mono mt-0.5">
                              {Math.round(activeAttempt.accuracyPct || 0)}%
                            </div>
                          </div>
                        </div>

                        {/* Question breakdown row */}
                        {isSubjCard ? (
                          <div className="flex items-center justify-between text-xs font-mono text-slate-500 px-1 pt-1 flex-wrap gap-1.5">
                            <span className="flex items-center gap-1">
                              <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                              <span className="text-slate-700 font-semibold">
                                {activeAttempt.correct}
                              </span>
                              <span className="text-slate-400 font-normal">
                                strong
                              </span>
                            </span>
                            <span className="flex items-center gap-1">
                              <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-500"></span>
                              <span className="text-slate-700 font-semibold">
                                {activeAttempt.partial ?? 0}
                              </span>
                              <span className="text-slate-400 font-normal">
                                partial
                              </span>
                            </span>
                            <span className="flex items-center gap-1">
                              <span className="inline-block h-1.5 w-1.5 rounded-full bg-rose-500"></span>
                              <span className="text-slate-700 font-semibold">
                                {activeAttempt.incorrect}
                              </span>
                              <span className="text-slate-400 font-normal">
                                needs work
                              </span>
                            </span>
                            {activeAttempt.unattempted > 0 && (
                              <span className="flex items-center gap-1">
                                <span className="inline-block h-1.5 w-1.5 rounded-full bg-slate-300"></span>
                                <span className="text-slate-700 font-semibold">
                                  {activeAttempt.unattempted}
                                </span>
                                <span className="text-slate-400 font-normal">
                                  skipped
                                </span>
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center justify-between text-xs font-mono text-slate-500 px-1 pt-1">
                            <span className="flex items-center gap-1">
                              <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                              <span className="text-slate-700 font-semibold">
                                {activeAttempt.correct}
                              </span>
                              <span className="text-slate-400 font-normal">
                                correct
                              </span>
                            </span>
                            <span className="flex items-center gap-1">
                              <span className="inline-block h-1.5 w-1.5 rounded-full bg-rose-500"></span>
                              <span className="text-slate-700 font-semibold">
                                {activeAttempt.incorrect}
                              </span>
                              <span className="text-slate-400 font-normal">
                                wrong
                              </span>
                            </span>
                            <span className="flex items-center gap-1">
                              <span className="inline-block h-1.5 w-1.5 rounded-full bg-slate-300"></span>
                              <span className="text-slate-700 font-semibold">
                                {activeAttempt.unattempted}
                              </span>
                              <span className="text-slate-400 font-normal">
                                skipped
                              </span>
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Bottom Actions: Re-attempt Mock + Review Assessment */}
                      <div
                        className={`mt-4 flex items-center justify-between gap-2 text-xs ${
                          performanceViewMode === "grid"
                            ? "border-t border-slate-100 pt-3"
                            : "border-t border-slate-100 pt-3 md:mt-0 md:border-l md:border-t-0 md:pl-5 md:pt-0 md:self-stretch md:flex md:flex-col md:justify-center"
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          {matchedPaper ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleStartExam(matchedPaper, "mock");
                              }}
                              className="cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-indigo-50 text-slate-600 hover:text-indigo-700 text-xs font-medium transition-colors"
                              title={`Re-attempt ${group.paperLabel} in Mock Exam mode`}
                            >
                              <RotateCcw className="h-3 w-3 text-slate-500 group-hover:text-indigo-600" />
                              <span>Re-attempt</span>
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void import("../lib/exportUtils").then(
                                ({ exportAttemptAsPrintPDF }) =>
                                  exportAttemptAsPrintPDF(
                                    activeAttempt,
                                    matchedPaper?.explanations,
                                    group.paperLabel,
                                    activeAttempt.maxScore,
                                    "",
                                    {
                                      parsedQuestions:
                                        matchedPaper?.parsedQuestions,
                                      answerKey: matchedPaper?.answerKey,
                                    },
                                  ),
                              );
                            }}
                            className="cursor-pointer inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-indigo-50 hover:border-indigo-200 text-slate-600 hover:text-indigo-700 text-xs font-medium transition-colors"
                            title="Export full report PDF (analytics, overall feedback, Q&A, solutions)"
                            aria-label={`Export ${group.paperLabel} report PDF`}
                          >
                            <FileText className="h-3 w-3" />
                            <span>PDF</span>
                          </button>
                        </div>
                        {paperDeleted && (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              onDeleteAttempt(activeAttempt.id);
                            }}
                            className="cursor-pointer rounded-lg p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
                            aria-label="Delete assessment"
                            title="Delete this assessment"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <span className="text-indigo-600 group-hover:text-indigo-700 font-medium text-xs flex items-center gap-0.5 transition-colors">
                          Review <ChevronRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            {filteredGrouped.length > visibleGroupCount && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => setVisibleGroupCount((prev) => prev + 20)}
                  className="cursor-pointer rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-5 py-2.5 text-xs font-semibold text-slate-700 shadow-2xs transition-colors"
                >
                  Show more ({filteredGrouped.length - visibleGroupCount} remaining)
                </button>
              </div>
            )}
            </>
          )}
        </>
      )}
    </div>
  );
}
