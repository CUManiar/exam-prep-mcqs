"use client";

import { useEffect, useRef, useState } from "react";
import {
  Sparkles,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FileText,
  XCircle,
  Layers,
  Settings2,
} from "lucide-react";
import { QuestionAnswer, ParsedQuestion, Attempt } from "../../lib/types";
import { QuestionEvaluationParams } from "../../lib/questionEvaluation";
import {
  PROVIDER_INFO,
  RevisionProviderConfig,
  getProviderVault,
  getRevisionConfig,
  switchActiveProvider,
} from "../../lib/revisionAi";
import { RevisionSettingsModal } from "../revision/RevisionSettingsModal";

interface BatchEvaluationModalProps {
  isOpen: boolean;
  onClose: () => void;
  attempt: Attempt;
  questions: QuestionAnswer[];
  parsedQuestions?: ParsedQuestion[];
  paperExplanations?: Record<number, string>;
  onApplyBatchEvaluations: (
    results: Array<{ questionNo: number; comment: string }>,
  ) => void;
}

type BatchScope = "mistakes" | "scratchpads" | "all";

export function BatchEvaluationModal({
  isOpen,
  onClose,
  attempt,
  questions,
  parsedQuestions = [],
  paperExplanations = {},
  onApplyBatchEvaluations,
}: BatchEvaluationModalProps) {
  const [scope, setScope] = useState<BatchScope>("mistakes");
  const [skipExisting, setSkipExisting] = useState(true);
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState<{
    current: number;
    total: number;
    currentQNo: number | null;
  }>({ current: 0, total: 0, currentQNo: null });
  const [completedResults, setCompletedResults] = useState<Array<{
    questionNo: number;
    comment: string;
  }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aiConfig, setAiConfig] = useState<RevisionProviderConfig | null>(null);
  const [savedProviders, setSavedProviders] = useState<string[]>([]);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const syncConfig = () => {
      setAiConfig(getRevisionConfig());
      setSavedProviders(Object.keys(getProviderVault()));
    };
    syncConfig();
    window.addEventListener("upsc-ai-config-changed", syncConfig);
    return () => {
      window.removeEventListener("upsc-ai-config-changed", syncConfig);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleQuickSwitchProvider = (provider: string) => {
    const switched = switchActiveProvider(provider);
    if (switched) {
      setAiConfig(switched);
      setError(null);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsRunning(false);
    setError("Evaluation cancelled. Any completed questions were saved.");
  };

  const mistakeQuestions = questions.filter((q) => q.isCorrect === false);
  const scratchpadQuestions = questions.filter(
    (q) => q.note && q.note.trim().length > 0,
  );
  const totalQuestions = questions;

  const scopedQuestions =
    scope === "mistakes"
      ? mistakeQuestions
      : scope === "scratchpads"
        ? scratchpadQuestions
        : totalQuestions;

  const existingAnalysisCount = scopedQuestions.filter((q) =>
    Boolean(q.evaluationComment && q.evaluationComment.trim().length > 0),
  ).length;

  const targetQuestions = skipExisting
    ? scopedQuestions.filter(
        (q) => !q.evaluationComment || q.evaluationComment.trim().length === 0,
      )
    : scopedQuestions;

  const handleStartEvaluation = async () => {
    if (targetQuestions.length === 0) {
      setError("No questions match the selected evaluation scope.");
      return;
    }

    setIsRunning(true);
    setError(null);
    setCompletedResults(null);
    setProgress({
      current: 0,
      total: targetQuestions.length,
      currentQNo: targetQuestions[0]?.questionNo ?? null,
    });

    try {
      const { getRevisionConfig } = await import("../../lib/revisionAi");
      const providerConfig = getRevisionConfig();

      const questionParamsList: QuestionEvaluationParams[] =
        targetQuestions.map((q) => {
          const pq = parsedQuestions.find((p) => p.questionNo === q.questionNo);
          const expl =
            q.explanation ||
            pq?.explanation ||
            paperExplanations[q.questionNo] ||
            "";
          return {
            questionNo: q.questionNo,
            questionText: pq?.text || `Question ${q.questionNo}`,
            options: pq?.options,
            correctAnswer: q.correctAnswer || pq?.answer,
            explanation: expl,
            selectedAnswer: q.selected,
            isCorrect: q.isCorrect,
            scratchpadNote: q.note,
            timeSpentSeconds: q.timeSpentSeconds,
            confidence: q.confidence,
          };
        });

      // Evaluate 1 question per request so progress advances immediately and never hits serverless timeouts
      const accumulatedResults: Array<{ questionNo: number; comment: string }> =
        [];
      const controller = new AbortController();
      abortRef.current = controller;

      for (let i = 0; i < questionParamsList.length; i++) {
        if (controller.signal.aborted) break;
        const item = questionParamsList[i];
        setProgress({
          current: i,
          total: questionParamsList.length,
          currentQNo: item.questionNo,
        });

        const timeoutId = setTimeout(() => controller.abort(), 30000);
        try {
          const { getAuthHeaders } = await import("../../lib/supabase/client");
          const authHeaders = await getAuthHeaders();
          const res = await fetch("/api/attempts/evaluate-batch", {
            method: "POST",
            headers: { "Content-Type": "application/json", ...authHeaders },
            signal: controller.signal,
            body: JSON.stringify({
              questions: [item],
              providerConfig,
            }),
          });

          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok) {
            throw new Error(data.error || "Batch evaluation failed.");
          }

          if (Array.isArray(data.results) && data.results.length > 0) {
            accumulatedResults.push(...data.results);
            onApplyBatchEvaluations([...accumulatedResults]);
          }
        } catch (qErr: any) {
          if (qErr?.name === "AbortError") {
            throw new Error(
              `Timed out or cancelled while evaluating Q${item.questionNo}. (${accumulatedResults.length} of ${questionParamsList.length} saved.)`,
            );
          }
          if (qErr?.message === "Failed to fetch") {
            throw new Error(
              `Connection lost while evaluating Q${item.questionNo}. If the server just restarted, refresh the page and retry.`,
            );
          }
          throw qErr;
        } finally {
          clearTimeout(timeoutId);
        }

        setProgress({
          current: i + 1,
          total: questionParamsList.length,
          currentQNo: questionParamsList[i + 1]?.questionNo ?? null,
        });
      }

      setProgress({
        current: questionParamsList.length,
        total: questionParamsList.length,
        currentQNo: null,
      });
      setCompletedResults(accumulatedResults);
    } catch (err: any) {
      setError(err?.message || "Failed to process batch AI evaluation.");
    } finally {
      abortRef.current = null;
      setIsRunning(false);
    }
  };

  const percentComplete =
    progress.total > 0
      ? Math.round((progress.current / progress.total) * 100)
      : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="relative w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 sm:p-6 space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <span className="h-8 w-8 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Batch AI Attempt Evaluation
              </h3>
              <p className="text-xs text-slate-500">
                Attach question-by-question examiner feedback across this
                attempt
              </p>
            </div>
          </div>
          {!isRunning && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Content */}
        {completedResults ? (
          <div className="space-y-4 py-2">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 flex items-start gap-3">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h4 className="text-xs font-bold text-emerald-950 uppercase tracking-wider">
                  Evaluation Complete!
                </h4>
                <p className="text-xs text-emerald-800 leading-relaxed">
                  Generated and attached personalized evaluation comments to{" "}
                  <strong>{completedResults.length} questions</strong>.
                  Scratchpad calculations and elimination steps have been
                  audited against the official solutions.
                </p>
              </div>
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                Done & View Review
              </button>
            </div>
          </div>
        ) : isRunning ? (
          <div className="space-y-4 py-4">
            <div className="space-y-2 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-indigo-600 mx-auto" />
              <p className="text-sm font-bold text-slate-800">
                Auditing questions with AI mentor...
              </p>
              <p className="text-xs text-slate-500 font-mono">
                {progress.currentQNo
                  ? `Analyzing Question ${progress.currentQNo} (${progress.current} of ${progress.total})`
                  : `Evaluating ${progress.current} of ${progress.total}...`}
              </p>
            </div>

            {/* Progress Bar */}
            <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
              <div
                className="bg-indigo-600 h-2.5 rounded-full transition-all duration-300"
                style={{ width: `${percentComplete}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-400 text-center font-mono">
              {percentComplete}% completed &bull; Scrutinizing scratchpad
              calculations
            </p>
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={handleCancel}
                className="px-3.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 space-y-2.5">
                <div className="flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                  <span className="leading-relaxed break-words min-w-0">
                    {error}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pl-6">
                  {savedProviders
                    .filter((p) => p !== aiConfig?.provider)
                    .map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => handleQuickSwitchProvider(p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold text-[11px] transition-colors cursor-pointer"
                      >
                        <span>
                          Switch to {PROVIDER_INFO[p]?.label || p}
                        </span>
                      </button>
                    ))}
                  <button
                    type="button"
                    onClick={() => setShowSettingsModal(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold text-[11px] transition-colors cursor-pointer"
                  >
                    <Settings2 className="h-3 w-3" />
                    <span>Change Provider / Key</span>
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-700 block uppercase tracking-wider">
                Select Questions to Audit:
              </label>

              <div className="grid grid-cols-1 gap-2.5 text-xs">
                {/* Option 1: Mistakes Only */}
                <button
                  type="button"
                  onClick={() => setScope("mistakes")}
                  className={`p-3 rounded-xl border text-left flex items-start justify-between gap-3 cursor-pointer transition-all ${
                    scope === "mistakes"
                      ? "border-rose-400 bg-rose-50/70 ring-2 ring-rose-200"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <XCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-slate-900">
                        Mistakes & Incorrect Questions
                      </p>
                      <p className="text-slate-500 text-[11px]">
                        Diagnoses trap premises, calculation slips, and
                        misreadings
                      </p>
                    </div>
                  </div>
                  <span className="font-mono font-bold text-xs px-2 py-0.5 rounded-md bg-white border border-slate-200 text-rose-700 shrink-0">
                    {mistakeQuestions.length} Qs
                  </span>
                </button>

                {/* Option 2: Scratchpads */}
                <button
                  type="button"
                  onClick={() => setScope("scratchpads")}
                  className={`p-3 rounded-xl border text-left flex items-start justify-between gap-3 cursor-pointer transition-all ${
                    scope === "scratchpads"
                      ? "border-amber-400 bg-amber-50/70 ring-2 ring-amber-200"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <FileText className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-slate-900">
                        Questions with Scratchpad Notes
                      </p>
                      <p className="text-slate-500 text-[11px]">
                        Audits formulas, calculations, and accidental correct
                        answers
                      </p>
                    </div>
                  </div>
                  <span className="font-mono font-bold text-xs px-2 py-0.5 rounded-md bg-white border border-slate-200 text-amber-700 shrink-0">
                    {scratchpadQuestions.length} Qs
                  </span>
                </button>

                {/* Option 3: All Questions */}
                <button
                  type="button"
                  onClick={() => setScope("all")}
                  className={`p-3 rounded-xl border text-left flex items-start justify-between gap-3 cursor-pointer transition-all ${
                    scope === "all"
                      ? "border-indigo-400 bg-indigo-50/70 ring-2 ring-indigo-200"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <Layers className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-slate-900">
                        Entire Question Set
                      </p>
                      <p className="text-slate-500 text-[11px]">
                        Full exam review across correct, incorrect, and skipped
                        questions
                      </p>
                    </div>
                  </div>
                  <span className="font-mono font-bold text-xs px-2 py-0.5 rounded-md bg-white border border-slate-200 text-indigo-700 shrink-0">
                    {totalQuestions.length} Qs
                  </span>
                </button>
              </div>
            </div>

            {/* Existing Analysis Protection */}
            {existingAnalysisCount > 0 && (
              <div
                className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                  skipExisting
                    ? "border-emerald-200 bg-emerald-50/60 text-emerald-900"
                    : "border-amber-200 bg-amber-50/70 text-amber-900"
                }`}
              >
                <label className="flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={skipExisting}
                    onChange={(e) => setSkipExisting(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  <span>
                    Skip questions with existing analysis (uncheck to re-audit
                    with current model)
                  </span>
                </label>
                <p className="text-[11px] pl-5 opacity-90">
                  {skipExisting
                    ? `${existingAnalysisCount} of ${scopedQuestions.length} selected question(s) already have analysis and will be preserved.`
                    : `Warning: Existing analysis on ${existingAnalysisCount} question(s) will be overwritten.`}
                </p>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowSettingsModal(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer transition-colors"
                title="Change AI provider or API key"
              >
                <Settings2 className="h-3.5 w-3.5 text-slate-500" />
                <span className="capitalize">
                  {aiConfig?.provider
                    ? PROVIDER_INFO[aiConfig.provider]?.label ||
                      aiConfig.provider
                    : "Configure AI"}
                </span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleStartEvaluation}
                  disabled={targetQuestions.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs cursor-pointer transition-all"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    Start Evaluation ({targetQuestions.length} Questions)
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <RevisionSettingsModal
        isOpen={showSettingsModal}
        onClose={() => setShowSettingsModal(false)}
        currentConfig={aiConfig}
        onSave={(cfg) => {
          setAiConfig(cfg);
          setSavedProviders(Object.keys(getProviderVault()));
          setError(null);
        }}
        onClear={() => {
          setAiConfig(getRevisionConfig());
          setSavedProviders(Object.keys(getProviderVault()));
        }}
      />
    </div>
  );
}
