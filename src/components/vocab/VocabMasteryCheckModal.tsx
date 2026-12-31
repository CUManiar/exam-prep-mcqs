"use client";

import { useState } from "react";
import {
  CheckCircle2,
  Loader2,
  ShieldCheck,
  X,
  AlertCircle,
  Plus,
  Lightbulb,
} from "lucide-react";
import { VocabCard } from "../../lib/vocabTypes";
import { getRevisionConfig } from "../../lib/revisionAi";

interface VocabMasteryCheckModalProps {
  card: VocabCard;
  onClose: () => void;
  onPassed: (result?: { scorePct?: number; feedback?: string }) => void;
}

export function VocabMasteryCheckModal({
  card,
  onClose,
  onPassed,
}: VocabMasteryCheckModalProps) {
  const [meaningAnswer, setMeaningAnswer] = useState("");
  const [exampleSentences, setExampleSentences] = useState<string[]>(["", ""]);
  const [synonymsAnswer, setSynonymsAnswer] = useState("");
  const [antonymsAnswer, setAntonymsAnswer] = useState("");
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    passed: boolean;
    scorePct?: number;
    feedback: string;
    corrections?: string;
  } | null>(null);

  const handleSentenceChange = (idx: number, val: string) => {
    setExampleSentences((prev) => prev.map((s, i) => (i === idx ? val : s)));
  };

  const handleAddSentence = () => {
    setExampleSentences((prev) => (prev.length < 5 ? [...prev, ""] : prev));
  };

  const handleRemoveSentence = (idx: number) => {
    if (idx < 2) return;
    setExampleSentences((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const filledSentences = exampleSentences
      .map((s) => s.trim())
      .filter(Boolean);

    if (!meaningAnswer.trim()) {
      setError("Please explain what the word means in your own words.");
      return;
    }
    if (filledSentences.length < 2) {
      setError("Please write at least 2 original example sentences.");
      return;
    }
    if (!synonymsAnswer.trim() || !antonymsAnswer.trim()) {
      setError("Please provide both synonyms and antonyms.");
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
          exampleSentences: filledSentences,
          synonymsAnswer,
          antonymsAnswer,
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
        onPassed({
          scorePct: json.data.scorePct,
          feedback: json.data.feedback,
        });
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
        className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/40 shrink-0">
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

        <form
          onSubmit={handleSubmit}
          className="p-5 space-y-3.5 overflow-y-auto"
        >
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

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                2. Original example sentences using &ldquo;{card.word}&rdquo;{" "}
                <span className="font-normal text-slate-400">
                  (min 2, up to 5)
                </span>
              </label>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowHint((prev) => !prev)}
                  aria-pressed={showHint}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                    showHint
                      ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-amber-50 hover:text-amber-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  }`}
                  title="Show sentence starter & context hint"
                >
                  <Lightbulb className="h-3 w-3" />
                  <span>{showHint ? "Hide hint" : "Show hint"}</span>
                </button>
                {exampleSentences.length < 5 && (
                  <button
                    type="button"
                    onClick={handleAddSentence}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 px-2 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors cursor-pointer shrink-0"
                    title="Add another practice sentence (max 5)"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Add ({exampleSentences.length}/5)</span>
                  </button>
                )}
              </div>
            </div>
            {showHint && (
              <div className="rounded-xl border border-amber-200/90 bg-amber-50/70 dark:border-amber-900/70 dark:bg-amber-950/30 p-3 text-[11px] text-amber-950 dark:text-amber-200 space-y-1.5">
                {card.collocations && card.collocations.length > 0 ? (
                  <p>
                    <span className="font-semibold">Useful phrases:</span>{" "}
                    {card.collocations.slice(0, 3).join(" · ")}
                  </p>
                ) : (
                  <p>
                    <span className="font-semibold">Starter idea:</span>{" "}
                    Describe a real situation where{" "}
                    <span className="font-semibold">{card.word}</span> applies
                    {card.partOfSpeech ? ` (use it as a ${card.partOfSpeech})` : ""}.
                  </p>
                )}
                {card.nuanceTip && (
                  <p>
                    <span className="font-semibold">Tone clue:</span>{" "}
                    {card.nuanceTip}
                  </p>
                )}
                {card.memoryHook && (
                  <p>
                    <span className="font-semibold">Memory hook:</span>{" "}
                    {card.memoryHook}
                  </p>
                )}
                {card.antonyms && card.antonyms.length > 0 && (
                  <p>
                    <span className="font-semibold">Contrast clue:</span>{" "}
                    Opposite of {card.antonyms.slice(0, 2).join(", ")}.
                  </p>
                )}
              </div>
            )}
            <div className="space-y-2">
              {exampleSentences.map((sent, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <span className="text-[11px] font-mono font-semibold text-slate-400 w-4 shrink-0">
                    {idx + 1}.
                  </span>
                  <input
                    type="text"
                    value={sent}
                    onChange={(e) => handleSentenceChange(idx, e.target.value)}
                    placeholder={`Sentence ${idx + 1} using "${card.word}"...`}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm text-slate-800 dark:text-slate-100"
                  />
                  {idx >= 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveSentence(idx)}
                      aria-label={`Remove sentence ${idx + 1}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                3. Synonyms (1–2)
              </label>
              <input
                type="text"
                value={synonymsAnswer}
                onChange={(e) => setSynonymsAnswer(e.target.value)}
                placeholder="e.g. burdensome, heavy"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm text-slate-800 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                4. Antonyms (1–2)
              </label>
              <input
                type="text"
                value={antonymsAnswer}
                onChange={(e) => setAntonymsAnswer(e.target.value)}
                placeholder="e.g. easy, effortless"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm text-slate-800 dark:text-slate-100"
              />
            </div>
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
