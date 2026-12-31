"use client";

import { formatDateTime } from "@/lib/defaults";
import { isClozeAttempt } from "../lib/attemptAnalytics";
import {
  computeSubjectiveAttemptMetrics,
  isAttemptIncludedInSubjectiveDashboard,
} from "../lib/subjective";
import { useMemo, useState } from "react";
import { ActiveSessionDraft, Attempt, QuestionPaper } from "../lib/types";
import {
  getAttemptPercentage,
  getPaperCutoffStatus,
  isOfficialMockAttempt,
} from "../lib/defaults";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  BookOpenCheck,
  CheckCircle2,
  Clock3,
  FileCheck2,
  FileText,
  Flame,
  LayoutDashboard,
  RotateCcw,
  Sparkles,
  Target,
} from "lucide-react";
import { PageHeader } from "./PageHeader";
import { StrikeCalendar } from "./dashboard/StrikeCalendar";
import { LastThreePapersSummary } from "./dashboard/LastThreePapersSummary";
import { GoalsAndRemindersBoard } from "./dashboard/GoalsAndRemindersBoard";
import { RecentTestInsights } from "./dashboard/RecentTestInsights";
import { StrategicDiagnosticsWidget } from "./dashboard/StrategicDiagnosticsWidget";
import { SpacedRepetitionWidget } from "./dashboard/SpacedRepetitionWidget";
import { StudyHoursWidget } from "./dashboard/StudyHoursWidget";
import { DailyRevisionWordsWidget } from "./dashboard/DailyRevisionWordsWidget";
import dynamic from "next/dynamic";
const PracticeBuilder = dynamic(() =>
  import("./dashboard/PracticeBuilder").then((m) => m.PracticeBuilder),
);
const McqAndMockTrendsChart = dynamic(
  () =>
    import("./dashboard/McqAndMockTrendsChart").then(
      (m) => m.McqAndMockTrendsChart,
    ),
  { ssr: false },
);
const SubjectiveAnalyticsSection = dynamic(
  () =>
    import("./dashboard/SubjectiveAnalyticsSection").then(
      (m) => m.SubjectiveAnalyticsSection,
    ),
  { ssr: false },
);
import { WeeklyCaQuizWidget } from "./dashboard/WeeklyCaQuizWidget";
import { PracticeDiagnostics } from "./dashboard/PracticeDiagnostics";
import { ReadinessScoreWidget } from "./dashboard/ReadinessScoreWidget";

interface DashboardViewProps {
  papers: QuestionPaper[];
  attempts: Attempt[];
  onNavigatePapers: () => void;
  onNavigateHistory: () => void;
  onViewAttempt: (attempt: Attempt) => void;
  onDeleteAttempt?: (attemptId: string) => void;
  onStartExam?: (paper: QuestionPaper, mode?: "practice" | "mock") => void;
  activeDraft?: ActiveSessionDraft | null;
  onResumeDraft?: (draft: ActiveSessionDraft) => void;
  onDiscardDraft?: () => void;
}

function formatAttemptDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return formatDateTime(date);
}

function calculatePracticeStreak(attempts: Attempt[]) {
  if (attempts.length === 0) return { currentStreak: 0, isActiveToday: false };

  const uniqueDates = new Set<string>();
  attempts.forEach((a) => {
    const d = new Date(a.finishedAt || a.startedAt);
    if (!Number.isNaN(d.getTime())) {
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      uniqueDates.add(dateStr);
    }
  });

  const today = new Date();
  const formatD = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  const todayStr = formatD(today);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = formatD(yesterday);

  const isActiveToday = uniqueDates.has(todayStr);
  let streak = 0;

  let checkDate = isActiveToday ? today : yesterday;
  if (!isActiveToday && !uniqueDates.has(yesterdayStr)) {
    return { currentStreak: 0, isActiveToday: false };
  }

  while (uniqueDates.has(formatD(checkDate))) {
    streak++;
    const prev = new Date(checkDate);
    prev.setDate(prev.getDate() - 1);
    checkDate = prev;
  }

  return { currentStreak: streak, isActiveToday };
}

export function DashboardView({
  papers,
  attempts,
  onNavigatePapers,
  onNavigateHistory,
  onViewAttempt,
  onDeleteAttempt,
  onStartExam,
  activeDraft,
  onResumeDraft,
  onDiscardDraft,
}: DashboardViewProps) {
  const [focus, setFocus] =
    useState<import("./dashboard/PracticeBuilder").Focus>();
  const [insightCsat, setInsightCsat] = useState(false);
  const [analyticsMode, setAnalyticsMode] = useState<
    "objective" | "subjective"
  >("objective");
  const [dashboardSection, setDashboardSection] = useState<
    "overview" | "daily-prep" | "diagnostics"
  >("diagnostics");

  const paperMap = useMemo(
    () => new Map(papers.map((p) => [p.id, p])),
    [papers],
  );

  const isSubjectiveAttempt = (attempt: Attempt) =>
    attempt.examType === "subjective" ||
    attempt.category === "mains" ||
    paperMap.get(attempt.paperId)?.examType === "subjective";

  const analyticsAttempts = useMemo(
    () => attempts.filter((a) => !isClozeAttempt(a, paperMap.get(a.paperId))),
    [attempts, paperMap],
  );

  const completed = useMemo(
    () =>
      [...analyticsAttempts]
        .filter((attempt) => Boolean(attempt.finishedAt))
        .sort(
          (a, b) =>
            new Date(b.finishedAt || b.startedAt).getTime() -
            new Date(a.finishedAt || a.startedAt).getTime(),
        ),
    [analyticsAttempts],
  );

  const objectiveCompleted = useMemo(
    () => completed.filter((a) => !isSubjectiveAttempt(a)),
    [completed, paperMap],
  );

  const subjectiveCompleted = useMemo(
    () =>
      completed
        .filter((a) => isSubjectiveAttempt(a))
        .map((a) => {
          if (Object.keys(a.answers || {}).length === 0) return a;
          const m = computeSubjectiveAttemptMetrics(a, paperMap.get(a.paperId));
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
        }),
    [completed, paperMap],
  );

  const activeCompleted =
    analyticsMode === "objective" ? objectiveCompleted : subjectiveCompleted;

  const officialMocks = useMemo(() => {
    return objectiveCompleted.filter((attempt) =>
      isOfficialMockAttempt(attempt, paperMap.get(attempt.paperId)),
    );
  }, [objectiveCompleted, paperMap]);

  const questionsAnswered = useMemo(
    () =>
      officialMocks.reduce((sum, attempt) => sum + (attempt.answered || 0), 0),
    [officialMocks],
  );

  const averageAccuracy = useMemo(() => {
    if (!officialMocks.length) return null;
    return (
      Math.round(
        (officialMocks.reduce(
          (sum, attempt) => sum + (attempt.accuracyPct || 0),
          0,
        ) /
          officialMocks.length) *
          10,
      ) / 10
    );
  }, [officialMocks]);

  const subjectiveDashboardEligible = useMemo(
    () =>
      subjectiveCompleted.filter((a) =>
        isAttemptIncludedInSubjectiveDashboard(a, paperMap.get(a.paperId)),
      ),
    [subjectiveCompleted, paperMap],
  );

  const subjectiveSummary = useMemo(() => {
    const total = subjectiveDashboardEligible.length;
    const evaluated = subjectiveDashboardEligible.filter(
      (a) => a.score > 0 || Boolean(a.generalNotes),
    );
    const avgPct =
      evaluated.length > 0
        ? Math.round(
            (evaluated.reduce((sum, a) => sum + getAttemptPercentage(a), 0) /
              evaluated.length) *
              10,
          ) / 10
        : null;
    const bestPct =
      evaluated.length > 0
        ? Math.max(...evaluated.map((a) => getAttemptPercentage(a)))
        : null;
    const writtenCount = subjectiveDashboardEligible.reduce(
      (sum, a) => sum + (a.answered || 0),
      0,
    );
    return {
      total,
      evaluatedCount: evaluated.length,
      pendingCount: Math.max(0, total - evaluated.length),
      avgPct,
      bestPct,
      writtenCount,
    };
  }, [subjectiveDashboardEligible]);

  const streakData = useMemo(
    () => calculatePracticeStreak(completed),
    [completed],
  );

  // Today answered count for goal progress
  const todayAnsweredCount = useMemo(() => {
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    return completed
      .filter((a) => {
        const d = new Date(a.finishedAt || a.startedAt);
        if (Number.isNaN(d.getTime())) return false;
        const dStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        return dStr === todayStr;
      })
      .reduce((sum, a) => sum + (a.answered || 0), 0);
  }, [completed]);

  // This week mocks count for weekly mock goal
  const weekMocksCount = useMemo(() => {
    const today = new Date();
    const dayOfWeek = today.getDay() === 0 ? 6 : today.getDay() - 1;
    const monday = new Date(today);
    monday.setDate(today.getDate() - dayOfWeek);
    monday.setHours(0, 0, 0, 0);

    return completed.filter((a) => {
      if (a.mode !== "mock") return false;
      const d = new Date(a.finishedAt || a.startedAt);
      return !Number.isNaN(d.getTime()) && d.getTime() >= monday.getTime();
    }).length;
  }, [completed]);

  const metrics =
    analyticsMode === "objective"
      ? [
          {
            label: "Objective completed",
            value: objectiveCompleted.length,
            sublabel: `${objectiveCompleted.filter((c) => c.mode === "mock").length} mocks · ${objectiveCompleted.filter((c) => c.mode === "practice").length} practice`,
            icon: FileCheck2,
            iconClass: "text-indigo-600",
            iconBgClass: "bg-indigo-50 ring-indigo-100",
          },
          {
            label: "Practice streak",
            value: `${streakData.currentStreak} ${streakData.currentStreak === 1 ? "day" : "days"}`,
            sublabel: streakData.isActiveToday
              ? "Streak active today 🔥"
              : "Practice today to extend",
            icon: Flame,
            iconClass: "text-amber-500",
            iconBgClass: "bg-amber-50 ring-amber-100",
          },
          {
            label: "Questions answered",
            value: questionsAnswered,
            sublabel: `${todayAnsweredCount} answered today`,
            icon: Target,
            iconClass: "text-sky-600",
            iconBgClass: "bg-sky-50 ring-sky-100",
          },
          {
            label: "Average accuracy",
            value: averageAccuracy === null ? "—" : `${averageAccuracy}%`,
            sublabel: `Mean accuracy (${officialMocks.length} official ${officialMocks.length === 1 ? "mock" : "mocks"})`,
            icon: BarChart3,
            iconClass: "text-emerald-600",
            iconBgClass: "bg-emerald-50 ring-emerald-100",
          },
        ]
      : [
          {
            label: "Mains papers",
            value: subjectiveSummary.total,
            sublabel: `${subjectiveSummary.evaluatedCount} evaluated · ${subjectiveSummary.pendingCount} pending`,
            icon: FileText,
            iconClass: "text-violet-600",
            iconBgClass: "bg-violet-50 ring-violet-100",
          },
          {
            label: "Average Mains score",
            value:
              subjectiveSummary.avgPct === null
                ? "—"
                : `${subjectiveSummary.avgPct}%`,
            sublabel: "Across evaluated papers",
            icon: Sparkles,
            iconClass: "text-indigo-600",
            iconBgClass: "bg-indigo-50 ring-indigo-100",
          },
          {
            label: "Best Mains score",
            value:
              subjectiveSummary.bestPct === null
                ? "—"
                : `${subjectiveSummary.bestPct}%`,
            sublabel: "Highest subjective percentage",
            icon: Award,
            iconClass: "text-emerald-600",
            iconBgClass: "bg-emerald-50 ring-emerald-100",
          },
          {
            label: "Answers written",
            value: subjectiveSummary.writtenCount,
            sublabel: "Across all Mains papers",
            icon: Target,
            iconClass: "text-amber-600",
            iconBgClass: "bg-amber-50 ring-amber-100",
          },
        ];

  return (
    <div className="page-container space-y-4 sm:space-y-6">
      {/* Page Header */}
      <PageHeader
        eyebrow="UPSC preparation"
        title="My dashboard"
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <div
              role="tablist"
              aria-label="Analytics mode switch"
              className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-100 p-1 text-xs font-semibold"
            >
              <button
                type="button"
                role="tab"
                aria-selected={analyticsMode === "objective"}
                onClick={() => setAnalyticsMode("objective")}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  analyticsMode === "objective"
                    ? "bg-white text-indigo-700 shadow-2xs font-bold"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Prelims ({objectiveCompleted.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={analyticsMode === "subjective"}
                onClick={() => setAnalyticsMode("subjective")}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  analyticsMode === "subjective"
                    ? "bg-white text-violet-700 shadow-2xs font-bold"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Mains ({subjectiveCompleted.length})
              </button>
            </div>
            <button
              type="button"
              onClick={onNavigatePapers}
              className="button-primary cursor-pointer shadow-sm text-xs sm:text-sm py-1.5 sm:py-2"
            >
              <BookOpen className="h-4 w-4" /> Browse papers
            </button>
          </div>
        }
      />

      {/* Active Assessment Draft Alert Banner */}
      {activeDraft && (
        <section
          className="flex flex-col gap-3 sm:gap-4 rounded-xl sm:rounded-2xl border border-blue-200 bg-blue-50/80 p-3 sm:p-5 shadow-2xs sm:flex-row sm:items-center sm:justify-between"
          aria-label="Assessment in progress"
        >
          <div className="flex min-w-0 items-start gap-2.5 sm:gap-3">
            <span className="mt-0.5 flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-lg sm:rounded-xl bg-white text-blue-700 ring-1 ring-blue-200 shadow-2xs">
              <Clock3 className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-blue-800">
                Assessment in progress
              </p>
              <h2 className="mt-0.5 truncate text-sm sm:text-base font-bold text-slate-900">
                {activeDraft.paperLabel}
              </h2>
              <p className="mt-0.5 text-[11px] sm:text-xs text-slate-600 line-clamp-1 sm:line-clamp-none">
                Your answers and timer are saved in real-time. Resume whenever
                you are ready.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 gap-2 sm:pl-4">
            <button
              type="button"
              onClick={() => onResumeDraft?.(activeDraft)}
              className="button-primary text-xs py-1.5 cursor-pointer flex-1 sm:flex-none justify-center"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Resume assessment
            </button>
            <button
              type="button"
              onClick={onDiscardDraft}
              className="button-secondary text-xs py-1.5 cursor-pointer"
            >
              Discard
            </button>
          </div>
        </section>
      )}

      {/* Top 4 Key Performance Metrics */}
      <section className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4 w-full min-w-0">
        {metrics.map(
          ({ label, value, sublabel, icon: Icon, iconClass, iconBgClass }) => (
            <div
              key={label}
              className="surface-card flex items-start gap-2 sm:gap-3 p-2.5 sm:p-5 rounded-xl sm:rounded-2xl border border-slate-200/90 hover:border-slate-300 transition-colors min-w-0 overflow-hidden"
            >
              <span
                className={`hidden sm:flex h-8 w-8 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-lg sm:rounded-xl ring-1 ${iconBgClass}`}
              >
                <Icon className={`h-4 w-4 sm:h-5 sm:w-5 ${iconClass}`} />
              </span>
              <div className="min-w-0 flex-1 overflow-hidden">
                <span className="block text-[11px] sm:text-xs font-semibold text-slate-400">
                  {label}
                </span>
                <span className="mt-0.5 block text-base sm:text-2xl font-black tracking-tight text-slate-900 tabular-nums truncate">
                  {value}
                </span>
                <span className="mt-0.5 block text-[11px] font-medium text-slate-500">
                  {sublabel}
                </span>
              </div>
            </div>
          ),
        )}
      </section>

      {analyticsMode === "objective" ? (
        <>
          {/* Clear Section Navigation Cards */}
          <div
            role="tablist"
            aria-label="Dashboard sections"
            className="grid grid-cols-3 gap-1.5 sm:gap-3"
          >
            {(
              [
                {
                  id: "diagnostics",
                  label: "Insights",
                  desc: "Predictions, trends and calendar",
                  icon: BarChart3,
                },
                {
                  id: "overview",
                  label: "Overview",
                  desc: "Readiness and recent tests",
                  icon: LayoutDashboard,
                },
                {
                  id: "daily-prep",
                  label: "Daily prep",
                  desc: "Goals, study log, quiz and recall",
                  icon: BookOpenCheck,
                },
              ] as const
            ).map((tab) => {
              const TabIcon = tab.icon;
              const isActive = dashboardSection === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => {
                    setFocus(undefined);
                    setDashboardSection(tab.id);
                  }}
                  className={`cursor-pointer flex min-w-0 items-center justify-center sm:justify-start gap-2 rounded-xl border min-h-11 p-1 sm:p-3 text-left transition-all ${
                    isActive
                      ? "border-indigo-600 bg-indigo-50/70 ring-2 ring-indigo-600/15 shadow-2xs"
                      : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70"
                  }`}
                >
                  <span
                    className={`hidden sm:grid h-9 w-9 shrink-0 place-items-center rounded-lg ${
                      isActive
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    <TabIcon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <span
                      className={`block text-xs sm:text-sm font-bold ${
                        isActive ? "text-indigo-900" : "text-slate-900"
                      }`}
                    >
                      {tab.label}
                    </span>
                    <span className="hidden lg:block text-[11px] text-slate-500 truncate">
                      {tab.desc}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {dashboardSection === "overview" && (
            <>
              <ReadinessScoreWidget attempts={analyticsAttempts} />

              <LastThreePapersSummary
                attempts={objectiveCompleted}
                papers={papers}
                onViewAttempt={onViewAttempt}
                onNavigatePapers={onNavigatePapers}
                onStartExam={onStartExam}
              />
            </>
          )}

          {dashboardSection === "daily-prep" && (
            <>
              <StudyHoursWidget attempts={analyticsAttempts} />
              <DailyRevisionWordsWidget />
              {onStartExam && <PracticeBuilder />}
              <GoalsAndRemindersBoard
                todayAnsweredCount={todayAnsweredCount}
                weekMocksCount={weekMocksCount}
                onNavigatePapers={onNavigatePapers}
              />
              {onStartExam && (
                <>
                  <WeeklyCaQuizWidget onStartExam={onStartExam} />
                  <SpacedRepetitionWidget
                    attempts={analyticsAttempts}
                    papers={papers}
                    onStartExam={onStartExam}
                  />
                </>
              )}
            </>
          )}

          {dashboardSection === "diagnostics" && (
            <>
              {focus ? (
                <PracticeBuilder
                  focus={focus}
                  back={() => setFocus(undefined)}
                />
              ) : (
                <StrategicDiagnosticsWidget
                  attempts={officialMocks}
                  papers={papers}
                />
              )}

              <section className="grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-6 w-full min-w-0">
                <div className="lg:col-span-2 min-w-0 w-full">
                  <StrikeCalendar
                    attempts={objectiveCompleted}
                    mode="objective"
                  />
                </div>
                <div className="lg:col-span-1 min-w-0 w-full">
                  <RecentTestInsights
                    attempts={officialMocks}
                    papers={papers}
                    onNavigateHistory={onNavigateHistory}
                    onViewAttempt={onViewAttempt}
                  />
                </div>
              </section>

              <McqAndMockTrendsChart
                attempts={officialMocks}
                dailyTarget={
                  typeof window === "undefined"
                    ? 50
                    : Number(localStorage.getItem("exam_prep_daily_target")) ||
                      50
                }
              />

              {!focus && (
                <PracticeDiagnostics
                  attempts={objectiveCompleted}
                  initialCsat={insightCsat}
                  onPractise={(v) => {
                    setInsightCsat(v.csat);
                    setFocus(v);
                  }}
                />
              )}
            </>
          )}
        </>
      ) : (
        <>
          <SubjectiveAnalyticsSection
            attempts={subjectiveDashboardEligible}
            onViewAttempt={onViewAttempt}
            onNavigatePapers={onNavigatePapers}
          />
          <section className="grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-6 w-full min-w-0">
            <div className="lg:col-span-2 min-w-0 w-full">
              <StrikeCalendar
                attempts={subjectiveCompleted}
                mode="subjective"
              />
            </div>
            <div className="lg:col-span-1 min-w-0 w-full">
              <GoalsAndRemindersBoard
                todayAnsweredCount={todayAnsweredCount}
                weekMocksCount={weekMocksCount}
                onNavigatePapers={onNavigatePapers}
              />
            </div>
          </section>
        </>
      )}

      {/* Row 4: Recent Activity List (shown in Overview or Subjective mode only) */}
      {(analyticsMode === "subjective" || dashboardSection === "overview") && (
        <section className="space-y-3 pt-2">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="page-eyebrow">Recent activity</p>
              <h2 className="mt-1 text-base sm:text-lg font-semibold text-slate-900">
                {analyticsMode === "objective"
                  ? "Completed Objective Assessments"
                  : "Completed Subjective (Mains) Assessments"}
              </h2>
            </div>
            <button
              type="button"
              onClick={onNavigateHistory}
              className="text-xs font-semibold text-blue-700 hover:text-blue-800 cursor-pointer inline-flex items-center gap-1"
            >
              View full history ({activeCompleted.length}){" "}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="surface-card overflow-hidden rounded-xl sm:rounded-2xl border border-slate-200/90 shadow-2xs">
            {activeCompleted.length === 0 ? (
              <div className="px-4 py-8 sm:px-5 sm:py-10 text-center">
                <p className="text-sm font-medium text-slate-800">
                  No completed {analyticsMode} assessments yet
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Your scores and review history will appear here.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {activeCompleted.slice(0, 5).map((attempt) => {
                  const matchedPaper = paperMap.get(attempt.paperId);
                  const cutoffStatus = getPaperCutoffStatus(
                    matchedPaper,
                    attempt,
                  );
                  return (
                    <li key={attempt.id}>
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => onViewAttempt(attempt)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            onViewAttempt(attempt);
                          }
                        }}
                        className="flex w-full cursor-pointer flex-col gap-2 sm:gap-3 px-3.5 py-2.5 sm:px-5 sm:py-3.5 text-left transition hover:bg-slate-50/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <span className="min-w-0 flex-1 pr-2 sm:pr-4">
                          <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                            <span
                              className="truncate block"
                              title={attempt.paperLabel}
                            >
                              {attempt.paperLabel}
                            </span>
                            {!isAttemptIncludedInSubjectiveDashboard(
                              attempt,
                              matchedPaper,
                            ) && (
                              <span className="inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200/80 shrink-0">
                                Excluded from overall stats
                              </span>
                            )}
                            {cutoffStatus?.hasCutoff && (
                              <span
                                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold shrink-0 ${
                                  cutoffStatus.cutoffCleared
                                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200/70"
                                    : "bg-rose-50 text-rose-700 border border-rose-200/70"
                                }`}
                              >
                                {cutoffStatus.cutoffCleared ? (
                                  <CheckCircle2 className="h-3 w-3" />
                                ) : (
                                  <AlertTriangle className="h-3 w-3" />
                                )}
                                {cutoffStatus.badgeText}
                              </span>
                            )}
                          </span>
                          <span className="mt-0.5 block text-xs text-slate-500">
                            {formatAttemptDate(
                              attempt.finishedAt || attempt.startedAt,
                            )}{" "}
                            <span className="mx-1 text-slate-300">·</span>{" "}
                            <span className="font-medium text-slate-600 capitalize">
                              {attempt.mode === "mock"
                                ? "Mock Exam"
                                : "Practice"}
                            </span>
                          </span>
                        </span>

                        <span className="flex items-center gap-3 sm:gap-4 text-xs shrink-0 whitespace-nowrap sm:justify-end">
                          <span className="text-slate-600 font-medium whitespace-nowrap">
                            {attempt.answered}/{attempt.totalQuestions} answered
                          </span>
                          <span className="font-bold tabular-nums text-slate-900 whitespace-nowrap">
                            {attempt.score}/{attempt.maxScore}
                          </span>
                          <span className="font-bold tabular-nums text-indigo-700 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-md whitespace-nowrap">
                            {getAttemptPercentage(attempt)}%
                          </span>
                          <span className="font-bold tabular-nums text-emerald-700 whitespace-nowrap">
                            {Math.round(attempt.accuracyPct || 0)}% acc
                          </span>
                          <ArrowRight className="hidden h-4 w-4 text-slate-400 sm:block shrink-0" />
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
