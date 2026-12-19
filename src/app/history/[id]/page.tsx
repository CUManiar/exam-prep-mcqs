"use client";

import { useState, useEffect, use, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "../../../context/AppContext";
import { AttemptReviewView } from "../../../components/review/AttemptReviewView";
import { getAttempts, getGuestReviewAttempt } from "../../../lib/storage";
import {
  fetchCustomPaperByIdFromSupabase,
  fetchUserAttemptByIdFromSupabase,
} from "../../../lib/supabase";
import { Attempt, QuestionPaper } from "../../../lib/types";

export default function AttemptDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolvedParams = use(params);
  const router = useRouter();
  const {
    attempts,
    papers,
    handleUpdateAttempt,
    handleDeleteAttempt,
    isLoading,
    currentUser,
  } = useApp();

  const [hasMounted, setHasMounted] = useState(false);
  const [activeAttempt, setActiveAttempt] = useState<Attempt | null>(null);
  const [hydratedPaper, setHydratedPaper] = useState<QuestionPaper | null>(
    null,
  );
  const [isFetchingDirect, setIsFetchingDirect] = useState(false);

  useEffect(() => {
    setHasMounted(true);
    const fromApp = attempts.find((a) => a.id === resolvedParams.id);
    if (fromApp) {
      setActiveAttempt(fromApp);
      return;
    }
    if (!isLoading) {
      const fallback =
        getAttempts().find((a) => a.id === resolvedParams.id) ||
        (getGuestReviewAttempt()?.id === resolvedParams.id
          ? getGuestReviewAttempt()
          : null);
      if (fallback) {
        setActiveAttempt(fallback);
      }
      return;
    }

    // Fast direct fetch of the single attempt while AppContext loads full history
    if (currentUser?.id && !activeAttempt) {
      let cancelled = false;
      setIsFetchingDirect(true);
      fetchUserAttemptByIdFromSupabase(resolvedParams.id, currentUser.id)
        .then((direct) => {
          if (!cancelled && direct) {
            setActiveAttempt(direct);
          }
        })
        .finally(() => {
          if (!cancelled) setIsFetchingDirect(false);
        });
      return () => {
        cancelled = true;
      };
    }
  }, [attempts, isLoading, currentUser?.id, resolvedParams.id]);

  // Hydrate full custom paper content (markdown, parsedQuestions, explanations) on demand for this single review
  useEffect(() => {
    const paperId = activeAttempt?.paperId;
    if (!paperId || !currentUser?.id) return;
    const existing = papers.find((p) => p.id === paperId);
    const hasMissingSubjMarks = Boolean(
      existing?.examType === "subjective" &&
      existing.parsedQuestions?.length &&
      existing.parsedQuestions.some(
        (q) =>
          q.maxMarks === undefined ||
          !Number.isFinite(Number(q.maxMarks)) ||
          Number(q.maxMarks) <= 0,
      ),
    );
    const needsFullPaper =
      !existing ||
      (existing.isCustom &&
        !existing.markdownContent &&
        (!existing.parsedQuestions ||
          existing.parsedQuestions.length === 0 ||
          hasMissingSubjMarks));
    if (!needsFullPaper) return;
    if (hydratedPaper?.id === paperId) return;

    let cancelled = false;
    fetchCustomPaperByIdFromSupabase(paperId, currentUser.id).then((full) => {
      if (!cancelled && full) {
        setHydratedPaper(full);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeAttempt?.paperId, currentUser?.id, papers, hydratedPaper?.id]);

  const effectivePapers = useMemo(() => {
    if (!hydratedPaper) return papers;
    const idx = papers.findIndex((p) => p.id === hydratedPaper.id);
    if (idx < 0) return [hydratedPaper, ...papers];
    const next = [...papers];
    next[idx] = hydratedPaper;
    return next;
  }, [papers, hydratedPaper]);

  const attempt = activeAttempt;

  if (!hasMounted || (!attempt && (isLoading || isFetchingDirect))) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center space-y-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-indigo-600" />
        <span className="text-sm text-slate-500">
          Loading assessment report…
        </span>
      </div>
    );
  }

  if (!attempt) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 text-center space-y-4">
        <h2 className="text-xl font-semibold text-slate-900">
          Assessment not found
        </h2>
        <p className="text-sm text-slate-600">
          The requested exam evaluation record could not be found or was
          deleted.
        </p>
        <button
          onClick={() => router.push(currentUser ? "/history" : "/")}
          className="button-primary mx-auto cursor-pointer"
        >
          {currentUser ? "← Return to Mock History" : "← Return to Home"}
        </button>
      </div>
    );
  }

  return (
    <AttemptReviewView
      attempt={attempt}
      papers={effectivePapers}
      onBack={() => router.push(currentUser ? "/history" : "/")}
      onSwitchAttempt={(target) => {
        setActiveAttempt(target);
        router.push(`/history/${encodeURIComponent(target.id)}`);
      }}
      onUpdate={(updated) => {
        setActiveAttempt(updated);
        handleUpdateAttempt(updated);
      }}
      onDelete={(delId) => {
        handleDeleteAttempt(delId);
        router.push(currentUser ? "/history" : "/");
      }}
    />
  );
}
