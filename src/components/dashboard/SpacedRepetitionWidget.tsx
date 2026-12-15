"use client";

import { RevisionIndex } from "./RevisionIndex";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Play,
  RotateCcw,
  Shuffle,
} from "lucide-react";
import { Attempt, ParsedQuestion, QuestionPaper } from "../../lib/types";
import {
  getSrsQueue,
  loadSrsStates,
  recordSrsGrade,
  saveSrsStates,
  SrsQuality,
} from "../../lib/spacedRepetition";
import {
  fetchUserSrsCardsFromSupabase,
  fetchUserCustomPapersFromSupabase,
  upsertUserSrsCardToSupabase,
} from "../../lib/supabase";
import { getCustomPapers, saveEphemeralPracticePaper } from "../../lib/storage";
import { useApp } from "../../context/AppContext";
import { MatchingItemsTable } from "../MatchingItemsTable";
import { HtmlExplanation } from "../HtmlExplanation";

interface SpacedRepetitionWidgetProps {
  attempts: Attempt[];
  papers: QuestionPaper[];
  onStartExam: (paper: QuestionPaper, mode: "practice" | "mock") => void;
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function SpacedRepetitionWidget({
  attempts,
  papers,
  onStartExam,
}: SpacedRepetitionWidgetProps) {
  const { currentUser } = useApp();
  const [mounted, setMounted] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    setMounted(true);
    if (!currentUser?.id) return;
    let cancelled = false;
    fetchUserSrsCardsFromSupabase(currentUser.id).then((remote) => {
      if (cancelled || Object.keys(remote).length === 0) return;
      const local = loadSrsStates(currentUser.id);
      saveSrsStates({ ...local, ...remote }, currentUser.id);
      setRefreshTick((t) => t + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedOpt, setSelectedOpt] = useState<string | null>(null);
  const [isRevealed, setIsRevealed] = useState(false);

  const sources = useMemo(() => {
    if (!mounted) return papers;
    const byId = new Map(papers.map((p) => [p.id, p]));
    for (const local of getCustomPapers(currentUser?.id)) {
      const existing = byId.get(local.id);
      if (!existing?.parsedQuestions?.length && !existing?.markdownContent)
        byId.set(local.id, local);
    }
    return [...byId.values()];
  }, [mounted, papers, currentUser?.id]);

  const userId = currentUser?.id;
  const missingIds = useMemo(() => {
    if (!mounted || !userId) return [];
    const available = new Set(
      sources
        .filter((p) => p.markdownContent || p.parsedQuestions?.length)
        .map((p) => p.id),
    );
    return [
      ...new Set(
        attempts
          .filter(
            (a) =>
              a.finishedAt &&
              a.examType === "objective" &&
              !available.has(a.paperId) &&
              !a.paperId.startsWith("retest-") &&
              Object.values(a.answers ?? {}).some(
                (answer) =>
                  answer?.isCorrect === false &&
                  (!answer.questionText?.trim() ||
                    !Object.keys(answer.options ?? {}).length),
              ),
          )
          .map((a) => a.paperId),
      ),
    ].sort();
  }, [attempts, sources, mounted, userId]);

  const requestKey = JSON.stringify([userId, missingIds]);
  const [loaded, setLoaded] = useState<{
    key: string;
    papers: QuestionPaper[];
  }>();
  const loading = missingIds.length > 0 && loaded?.key !== requestKey;
  useEffect(() => {
    if (!loading || !userId) return;
    let cancelled = false;
    async function loadQuestions(id: string) {
      const full: QuestionPaper[] = [];
      for (let i = 0; i < missingIds.length; i += 20) {
        const batch = await fetchUserCustomPapersFromSupabase(id, {
          includeContent: true,
          paperIds: missingIds.slice(i, i + 20),
        });
        if (cancelled) return;
        full.push(...batch);
      }
      setLoaded({ key: requestKey, papers: full });
    }
    void loadQuestions(userId);
    return () => {
      cancelled = true;
    };
  }, [userId, loading, requestKey, missingIds]);

  const { allItems, due, upcomingCount, unavailableCount } = useMemo(() => {
    if (!mounted || loading)
      return { allItems: [], due: [], upcomingCount: 0, unavailableCount: 0 };
    const res = getSrsQueue(
      attempts,
      loaded?.key === requestKey ? [...sources, ...loaded.papers] : sources,
      userId,
    );
    return {
      allItems: res.allItems,
      due: res.due,
      upcomingCount: res.upcomingCount,
      unavailableCount: res.unavailableCount,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    attempts,
    sources,
    userId,
    refreshTick,
    mounted,
    loading,
    loaded,
    requestKey,
  ]);

  const currentItem = due[activeIndex] || due[0] || null;

  const handleGrade = (quality: SrsQuality) => {
    if (!currentItem) return;
    const updatedState = recordSrsGrade(
      currentItem.key,
      quality,
      currentUser?.id,
    );
    if (currentUser?.id) {
      void upsertUserSrsCardToSupabase(currentUser.id, updatedState);
    }
    setSelectedOpt(null);
    setIsRevealed(false);
    setActiveIndex(0);
    setRefreshTick((t) => t + 1);
  };

  const practiceableDue = useMemo(
    () =>
      due.filter((item) => Object.keys(item.question.options || {}).length > 0),
    [due],
  );

  const handleLaunchDueQuiz = () => {
    if (practiceableDue.length === 0) return;
    const batch = shuffleArray(practiceableDue).slice(0, 25);
    const paperId = `retest-srs-${Date.now()}`;
    const answerKey: Record<number, string> = {};
    const explanations: Record<number, string> = {};
    const parsedQuestions: ParsedQuestion[] = batch.map((item, idx) => {
      const qNo = idx + 1;
      if (item.correctAnswer) answerKey[qNo] = item.correctAnswer;
      if (item.explanation) explanations[qNo] = item.explanation;
      return {
        ...item.question,
        questionNo: qNo,
      };
    });

    const srsPaper: QuestionPaper = {
      id: paperId,
      label: `[SRS] Due Wrong-Answer Review (${batch.length}Q)`,
      title: `Spaced Repetition Review • ${batch.length} Questions`,
      year: String(new Date().getFullYear()),
      category: "prelims",
      examType: "objective",
      subject: "Spaced Repetition",
      totalQuestions: batch.length,
      totalMarks: batch.length * 2,
      correctMarks: 2.0,
      incorrectMarks: 0.667,
      timeMinutes: Math.max(5, Math.ceil(batch.length * 1.5)),
      qpUrl: `local://${paperId}`,
      answerKey,
      explanations,
      parsedQuestions,
      isCustom: true,
    };

    saveEphemeralPracticePaper(srsPaper);
    onStartExam(srsPaper, "practice");
  };

  return (
    <section className="surface-card overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-violet-100 text-violet-700 shrink-0">
            <Brain className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Spaced Repetition (Wrong Answers)
            </h3>
            <p className="text-xs text-slate-500">
              {loading
                ? "Loading questions…"
                : due.length > 0
                  ? `${due.length} due today · ${upcomingCount} scheduled later`
                  : upcomingCount > 0
                    ? `All caught up · ${upcomingCount} scheduled for later`
                    : unavailableCount
                      ? "No complete questions available"
                      : "Complete an objective test to schedule wrong answers"}
            </p>
          </div>
        </div>

        {practiceableDue.length > 0 && (
          <button
            type="button"
            onClick={handleLaunchDueQuiz}
            className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition-colors cursor-pointer shrink-0"
          >
            <Play className="h-3.5 w-3.5" />
            <span>Practice Due ({Math.min(25, practiceableDue.length)})</span>
          </button>
        )}
      </div>

      {userId && allItems.length > 0 && (
        <RevisionIndex userId={userId} items={allItems} />
      )}
      {unavailableCount > 0 && (
        <p className="px-5 pt-3 text-xs text-slate-500">
          {unavailableCount} excluded because question text or options are
          missing.
        </p>
      )}
      {loading ? null : currentItem ? (
        <div
          className={`p-4 sm:p-5 space-y-4 ${currentItem.wrongCount > 1 ? "border-l-4 border-rose-500" : ""}`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 break-words rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">
              {currentItem.paperLabel} · Q{currentItem.question.questionNo}
            </span>
            {currentItem.wrongCount > 1 && (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-rose-700 px-2 py-1 text-xs font-semibold text-white">
                <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />
                Wrong {currentItem.wrongCount} times
              </span>
            )}
          </div>
          <p className="whitespace-pre-wrap text-base text-slate-800 leading-relaxed font-medium">
            {currentItem.question.text}
          </p>

          <MatchingItemsTable
            items={currentItem.question.matchingItems}
            headers={currentItem.question.matchingHeaders}
          />

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                <Clock className="h-3 w-3" />
                {currentItem.daysOverdue > 0
                  ? `${currentItem.daysOverdue}d overdue`
                  : "Due today"}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {due.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedOpt(null);
                    setIsRevealed(false);
                    setActiveIndex(
                      (idx) => (idx - 1 + due.length) % due.length,
                    );
                  }}
                  className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  title="Previous card"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Prev</span>
                </button>
              )}
              <span className="text-[11px] font-mono text-slate-400 px-1">
                Card {activeIndex + 1} of {due.length}
              </span>
              {due.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedOpt(null);
                      setIsRevealed(false);
                      setActiveIndex((idx) => (idx + 1) % due.length);
                    }}
                    className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                    title="Next card"
                  >
                    <span>Next</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedOpt(null);
                      setIsRevealed(false);
                      setActiveIndex(0);
                      setRefreshTick((t) => t + 1);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                    title="Shuffle due cards"
                  >
                    <Shuffle className="h-3 w-3" />
                    <span>Shuffle</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {Object.keys(currentItem.question.options || {}).length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {Object.entries(currentItem.question.options || {}).map(
                ([optKey, optText]) => {
                  const isCorrect =
                    currentItem.correctAnswer?.toUpperCase() ===
                    optKey.toUpperCase();
                  const isPicked = selectedOpt === optKey;
                  let cls =
                    "border-slate-200 bg-white hover:border-violet-300 text-slate-700";
                  if (isRevealed) {
                    if (isCorrect) {
                      cls =
                        "border-emerald-400 bg-emerald-50 text-emerald-900 font-semibold";
                    } else if (isPicked) {
                      cls = "border-rose-300 bg-rose-50 text-rose-900";
                    }
                  } else if (isPicked) {
                    cls = "border-violet-500 bg-violet-50 text-violet-900";
                  }
                  return (
                    <button
                      key={optKey}
                      type="button"
                      onClick={() => {
                        setSelectedOpt(optKey);
                        setIsRevealed(true);
                      }}
                      className={`rounded-xl border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${cls}`}
                    >
                      <span className="font-bold mr-1.5">{optKey}.</span>
                      <span>{optText}</span>
                    </button>
                  );
                },
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 font-semibold text-rose-800">
                Your choice: {currentItem.previousSelected || "—"}
              </span>
              {isRevealed && currentItem.correctAnswer && (
                <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800">
                  Correct answer: {currentItem.correctAnswer}
                </span>
              )}
            </div>
          )}

          {isRevealed && currentItem.explanation && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Solution &amp; Explanation
              </p>
              <HtmlExplanation
                text={currentItem.explanation}
                className="text-xs text-slate-700 leading-relaxed"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            {!isRevealed ? (
              <button
                type="button"
                onClick={() => setIsRevealed(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <span>Show Answer</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-semibold text-slate-500 mr-1">
                  Schedule next:
                </span>
                {(
                  [
                    {
                      id: "again",
                      label: "Again (1d)",
                      cls: "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100",
                    },
                    {
                      id: "hard",
                      label: "Hard",
                      cls: "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100",
                    },
                    {
                      id: "good",
                      label: "Good (3d+)",
                      cls: "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100",
                    },
                    {
                      id: "easy",
                      label: "Easy (5d+)",
                      cls: "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100",
                    },
                  ] as Array<{ id: SrsQuality; label: string; cls: string }>
                ).map((btn) => (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => handleGrade(btn.id)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer ${btn.cls}`}
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
            )}

            {due.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  setSelectedOpt(null);
                  setIsRevealed(false);
                  setActiveIndex((idx) => (idx + 1) % due.length);
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Skip</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="p-5 flex items-center gap-2.5 text-xs text-slate-500">
          <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
          <span>
            No wrong-answer cards due today. Keep practicing to build your
            spaced repetition queue.
          </span>
        </div>
      )}
    </section>
  );
}
