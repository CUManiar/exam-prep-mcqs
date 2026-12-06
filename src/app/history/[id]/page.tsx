"use client";

import { useState, useEffect, use } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "../../../context/AppContext";
import { AttemptReviewView } from "../../../components/review/AttemptReviewView";
import { getAttempts, getGuestReviewAttempt } from "../../../lib/storage";
import { Attempt } from "../../../lib/types";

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

  useEffect(() => {
    setHasMounted(true);
    // Wait for initial cloud sync before falling back to localStorage so refresh always reflects synced data
    const found =
      attempts.find((a) => a.id === resolvedParams.id) ||
      (!isLoading
        ? getAttempts().find((a) => a.id === resolvedParams.id) ||
          (getGuestReviewAttempt()?.id === resolvedParams.id
            ? getGuestReviewAttempt()
            : null)
        : null);
    if (found) {
      setActiveAttempt(found);
    }
  }, [attempts, isLoading, resolvedParams.id]);

  const attempt = activeAttempt;

  if (!hasMounted || isLoading) {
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
      papers={papers}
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
