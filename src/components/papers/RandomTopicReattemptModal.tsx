"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Shuffle,
  X,
  Sparkles,
  Play,
  BookOpen,
  Layers,
  FileText,
  Zap,
  Clock,
} from "lucide-react";
import type { QuestionPaper } from "../../lib/types";
import {
  buildEphemeralRandomTopicPaper,
  matchTopicsAcrossPapers,
  type RandomTopicCategory,
} from "../../lib/randomTopicMatcher";
import { saveEphemeralPracticePaper } from "../../lib/storage";

interface RandomTopicReattemptModalProps {
  isOpen: boolean;
  onClose: () => void;
  papers: QuestionPaper[];
  onStartPaper: (paper: QuestionPaper, mode: "practice" | "mock") => void;
}

const EXAMPLE_PROMPTS = [
  "I just finished Vedic, Mauryan and Mahajanapadas in History, want to revise",
  "Fundamental Rights, DPSP and Constitutional Amendments in Polity",
  "Monetary policy, inflation and banking system in Economy",
];

const CATEGORY_OPTIONS: Array<{
  id: RandomTopicCategory;
  label: string;
}> = [
  { id: "all", label: "All" },
  { id: "mcq", label: "MCQ" },
  { id: "cloze", label: "Cloze" },
  { id: "subjective", label: "Subjective" },
];

const COUNT_OPTIONS = [5, 10, 15, 20, 0]; // 0 = all matched

export function RandomTopicReattemptModal({
  isOpen,
  onClose,
  papers,
  onStartPaper,
}: RandomTopicReattemptModalProps) {
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [category, setCategory] = useState<RandomTopicCategory>("all");
  const [mode, setMode] = useState<"practice" | "mock">("practice");
  const [questionLimit, setQuestionLimit] = useState<number>(10);
  const [shuffleOnStart, setShuffleOnStart] = useState<boolean>(true);

  const results = useMemo(() => {
    if (!prompt.trim()) {
      return { keywords: [], questions: [], papers: [] };
    }
    return matchTopicsAcrossPapers(papers, prompt, category);
  }, [papers, prompt, category]);

  if (!isOpen) return null;

  const selectedQuestions =
    questionLimit > 0
      ? results.questions.slice(0, questionLimit)
      : results.questions;

  const sourcePaperCount = new Set(
    selectedQuestions.map((q) => q.sourcePaperId),
  ).size;

  const handleLaunchTemporaryTest = () => {
    if (selectedQuestions.length === 0) return;
    const tempPaper = buildEphemeralRandomTopicPaper(
      selectedQuestions,
      prompt,
      category,
    );
    saveEphemeralPracticePaper(tempPaper);
    onClose();
    router.push(
      `/exam?paperId=${encodeURIComponent(tempPaper.id)}&mode=${mode}${
        shuffleOnStart ? "&shuffle=1" : ""
      }`,
    );
  };

  const handleLaunchExistingPaper = (
    paper: QuestionPaper,
    shuffled: boolean,
  ) => {
    onClose();
    if (shuffled) {
      router.push(
        `/exam?paperId=${encodeURIComponent(paper.id)}&mode=${mode}&shuffle=1`,
      );
    } else {
      onStartPaper(paper, mode);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label="Random topic re-attempt"
    >
      <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 sm:p-6 space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="flex items-center gap-3">
            <span className="h-9 w-9 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600 shrink-0">
              <Shuffle className="h-4.5 w-4.5" />
            </span>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Random Topic Re-attempt
              </h3>
              <p className="text-xs text-slate-500">
                Describe what you revised to build a temporary test or re-open matching papers. No duplicates created.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Prompt input */}
        <div className="space-y-2">
          <label
            htmlFor="random-topic-prompt"
            className="text-xs font-bold uppercase tracking-wider text-slate-500 block"
          >
            What did you finish revising?
          </label>
          <textarea
            id="random-topic-prompt"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={2}
            placeholder="e.g. I just finished Vedic, Mauryan and Mahajanapadas in History, want to revise."
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:bg-white focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition-colors resize-none"
          />
          <div className="flex flex-wrap gap-1.5">
            {EXAMPLE_PROMPTS.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setPrompt(ex)}
                className="text-[11px] rounded-full border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-200 hover:text-indigo-700 px-2.5 py-1 text-slate-600 transition-colors cursor-pointer text-left"
              >
                {ex.length > 52 ? `${ex.slice(0, 52)}…` : ex}
              </button>
            ))}
          </div>
        </div>

        {/* Category + Mode + Limit + Shuffle */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
              Category
            </span>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCategory(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    category === opt.id
                      ? "bg-indigo-600 text-white border-indigo-600"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
              Mode &amp; Shuffle
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setMode("practice")}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  mode === "practice"
                    ? "bg-emerald-600 text-white border-emerald-600"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
              >
                <Zap className="h-3 w-3" />
                <span>Practice</span>
              </button>
              <button
                type="button"
                onClick={() => setMode("mock")}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  mode === "mock"
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
              >
                <Clock className="h-3 w-3" />
                <span>Mock</span>
              </button>
              <button
                type="button"
                onClick={() => setShuffleOnStart((prev) => !prev)}
                aria-pressed={shuffleOnStart}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  shuffleOnStart
                    ? "bg-indigo-50 text-indigo-700 border-indigo-300"
                    : "bg-white text-slate-500 border-slate-200 hover:bg-slate-50"
                }`}
              >
                <Shuffle className="h-3 w-3" />
                <span>{shuffleOnStart ? "Shuffle ON" : "Shuffle OFF"}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Matched Keywords */}
        {results.keywords.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
            <span className="font-semibold text-slate-400">Matching:</span>
            {results.keywords.map((kw) => (
              <span
                key={kw}
                className="rounded-md bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 font-mono font-semibold text-indigo-700"
              >
                {kw}
              </span>
            ))}
          </div>
        )}

        {/* Results */}
        {prompt.trim().length > 0 && (
          <div className="space-y-4">
            {/* Temporary pulled test card */}
            <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50/70 via-white to-slate-50 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-indigo-600" />
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                    Temporary Revision Test
                  </h4>
                </div>
                <span className="text-[11px] font-mono font-bold bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded-full">
                  {results.questions.length} matched
                </span>
              </div>

              {results.questions.length > 0 ? (
                <>
                  <div className="flex items-center justify-between gap-2 flex-wrap text-xs text-slate-600">
                    <span>
                      Pulls <strong>{selectedQuestions.length}</strong> question
                      {selectedQuestions.length === 1 ? "" : "s"} from{" "}
                      <strong>{sourcePaperCount}</strong> paper
                      {sourcePaperCount === 1 ? "" : "s"} without saving a duplicate.
                    </span>
                    <div className="flex items-center gap-1">
                      {COUNT_OPTIONS.map((cnt) => (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() => setQuestionLimit(cnt)}
                          className={`px-2 py-0.5 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                            questionLimit === cnt
                              ? "bg-indigo-600 text-white border-indigo-600"
                              : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                          }`}
                        >
                          {cnt === 0 ? "All" : cnt}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Preview top 3 matched question stems */}
                  <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                    {selectedQuestions.slice(0, 3).map((item, idx) => (
                      <div
                        key={`${item.sourcePaperId}-${item.question.questionNo}-${idx}`}
                        className="rounded-xl border border-slate-200/80 bg-white px-3 py-2 text-[11px] text-slate-700 flex items-start justify-between gap-2"
                      >
                        <span className="line-clamp-2 flex-1">
                          {item.question.text}
                        </span>
                        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-slate-600">
                          {item.questionFormat}
                        </span>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleLaunchTemporaryTest}
                    className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white py-2.5 px-4 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
                  >
                    {shuffleOnStart ? (
                      <Shuffle className="h-4 w-4" />
                    ) : (
                      <Play className="h-4 w-4" />
                    )}
                    <span>
                      Start Temporary Test ({selectedQuestions.length} Qs
                      {shuffleOnStart ? " · Shuffled" : ""})
                    </span>
                  </button>
                </>
              ) : (
                <p className="text-xs text-slate-500">
                  No indexed questions matched those exact words in this category. Try switching category to <strong>All</strong> or using broader topic terms.
                </p>
              )}
            </div>

            {/* Matching Existing Papers */}
            {results.papers.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>Matching Existing Papers ({results.papers.length})</span>
                </div>
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {results.papers.map(({ paper, matchedQuestionsCount }) => (
                    <div
                      key={paper.id}
                      className="rounded-xl border border-slate-200 bg-white p-3 flex items-center justify-between gap-3 hover:border-indigo-200 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-slate-900 truncate">
                            {paper.label}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            {paper.examType === "subjective" ? (
                              <FileText className="h-2.5 w-2.5" />
                            ) : (
                              <Layers className="h-2.5 w-2.5" />
                            )}
                            {paper.subject}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {matchedQuestionsCount > 0
                            ? `${matchedQuestionsCount} matching question${matchedQuestionsCount === 1 ? "" : "s"}`
                            : "Matches paper title / subject"}{" "}
                          · {paper.totalQuestions} Qs total
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleLaunchExistingPaper(paper, true)}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 hover:bg-indigo-600 border border-indigo-200 text-indigo-700 hover:text-white px-2.5 py-1.5 text-[11px] font-bold transition-colors cursor-pointer"
                          title="Open this paper with shuffle enabled"
                        >
                          <Shuffle className="h-3 w-3" />
                          <span>Shuffled</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleLaunchExistingPaper(paper, false)}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 px-2.5 py-1.5 text-[11px] font-bold transition-colors cursor-pointer"
                        >
                          <Play className="h-3 w-3" />
                          <span>Start</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
