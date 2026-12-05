"use client";

import { useState } from "react";
import {
  CheckCircle2,
  Loader2,
  ShieldCheck,
  X,
  AlertCircle,
} from "lucide-react";
import { VocabCard } from "../../lib/vocabTypes";
import { getRevisionConfig } from "../../lib/revisionAi";

interface VocabMasteryCheckModalProps {
  card: VocabCard;
  onClose: () => void;
  onPassed: () => void;
}

export function VocabMasteryCheckModal({
  card,
  onClose,
  onPassed,
}: VocabMasteryCheckModalProps) {
  const [meaningAnswer, setMeaningAnswer] = useState("");
  const [exampleSentence, setExampleSentence] = useState("");
  const [synonymAntonymAnswer, setSynonymAntonymAnswer] = useState("");
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    passed: boolean;
    scorePct?: number;
    feedback: string;
    corrections?: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (
      !meaningAnswer.trim() ||
      !exampleSentence.trim() ||
      !synonymAntonymAnswer.trim()
    ) {
      setError("Please complete all 3 checks before submitting.");
      return;
    }

    setIsEvaluating(true);
    try {
      const providerConfig = getRevisionConfig();
      const res = await fetch("/api/vocab", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "evaluate_mastery_check",
          word: card.word,
          cardMeaning: card.meaning,
          meaningAnswer,
          exampleSentence,
          synonymAntonymAnswer,
          providerConfig,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.data) {
        setError(json.error || "Failed to evaluate mastery check.");
        return;
      }

      setResult(json.data);
      if (json.data.passed) {
        onPassed();
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to verify with AI.",
      );
    } finally {
      setIsEvaluating(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/40">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Mastery Cross-Check:{" "}
              <span className="text-indigo-600 dark:text-indigo-400">
                {card.word}
              </span>
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
          <div className="space-y-1">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              1. What does &ldquo;{card.word}&rdquo; mean in your own words?
            </label>
            <input
              type="text"
              value={meaningAnswer}
              onChange={(e) => setMeaningAnswer(e.target.value)}
              placeholder="Write a concise definition..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm text-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              2. Write 1–2 original example sentences using &ldquo;{card.word}
              &rdquo;
            </label>
            <textarea
              rows={2}
              value={exampleSentence}
              onChange={(e) => setExampleSentence(e.target.value)}
              placeholder={`Use "${card.word}" naturally in a sentence...`}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm text-slate-800 dark:text-slate-100 resize-y"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              3. Give 1–2 synonyms and 1–2 antonyms
            </label>
            <input
              type="text"
              value={synonymAntonymAnswer}
              onChange={(e) => setSynonymAntonymAnswer(e.target.value)}
              placeholder="e.g. Synonyms: ... | Antonyms: ..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm text-slate-800 dark:text-slate-100"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {result && (
            <div
              className={`rounded-xl border p-3 text-xs space-y-1 ${
                result.passed
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : "border-amber-200 bg-amber-50 text-amber-900"
              }`}
            >
              <div className="flex items-center gap-1.5 font-bold">
                {result.passed ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-amber-600" />
                )}
                <span>
                  {result.passed
                    ? `Mastery Verified (${result.scorePct ?? 100}%)`
                    : `Needs Revision (${result.scorePct ?? 0}%)`}
                </span>
              </div>
              <p>{result.feedback}</p>
              {result.corrections && (
                <p className="text-[11px] opacity-90">{result.corrections}</p>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 cursor-pointer"
            >
              {result?.passed ? "Done" : "Cancel"}
            </button>
            {!result?.passed && (
              <button
                type="submit"
                disabled={isEvaluating}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 px-4 py-2 text-xs font-bold text-white cursor-pointer"
              >
                {isEvaluating && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                <span>{isEvaluating ? "Evaluating…" : "Verify with AI"}</span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
