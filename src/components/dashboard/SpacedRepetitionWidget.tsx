"use client";

import { RevisionDeck } from "./RevisionDeck";
import { useState, useEffect, useMemo } from "react";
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
      for (const [key, value] of Object.entries(remote)) {
        if (
          !local[key] ||
          (value.lastReviewedAt || "") > (local[key].lastReviewedAt || "")
        )
          local[key] = value;
      }
      saveSrsStates(local, currentUser.id);
      setRefreshTick((t) => t + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);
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

  const { allItems, due, unavailableCount } = useMemo(() => {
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

  const handleGrade = (key: string, quality: SrsQuality) => {
    const updatedState = recordSrsGrade(key, quality, currentUser?.id);
    if (currentUser?.id) {
      void upsertUserSrsCardToSupabase(currentUser.id, updatedState);
    }
    setRefreshTick((t) => t + 1);
  };

  const handleLaunchDueQuiz = (practiceableDue: typeof due) => {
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
    <RevisionDeck
      key={userId}
      userId={userId}
      loading={!mounted || loading}
      items={allItems}
      due={due}
      unavailable={unavailableCount}
      grade={handleGrade}
      launch={handleLaunchDueQuiz}
    />
  );
}
