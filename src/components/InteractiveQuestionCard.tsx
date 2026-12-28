"use client";

import { signedMarks } from "../lib/markDisplay";

import { formatDateTime } from "../lib/defaults";
import { prelimsSyllabus } from "../lib/caQuiz";
import { getSubjectiveQuestionMaxMarks } from "../lib/subjective";
import {
  extractExplicitPyqFromExplanation,
  extractInlineMatchingLists,
} from "../lib/markdownPaperParser";
import { ConfidencePicker } from "./ConfidencePicker";
import { useState, useEffect, useRef, useCallback } from "react";
import type {
  QuestionPaper,
  QuestionAnswer,
  ConfidenceLevel,
  ExamShuffleState,
} from "../lib/types";
import {
  getAdjacentOriginalQuestion,
  getDisplayOptionLetter,
  getDisplayPositionForQuestion,
  getOrderedOptionKeys,
  getVisualOptionLabel,
  shouldKeepOptionsFixed,
} from "../lib/shuffleUtils";
import { MatchingItemsTable } from "./MatchingItemsTable";
import { HtmlExplanation } from "./HtmlExplanation";
import { InlineQuestionAiChat } from "./InlineQuestionAiChat";
import {
  CheckCircle2,
  XCircle,
  ChevronLeft,
  ChevronRight,
  Bookmark,
  ArrowRight,
  Lightbulb,
  Info,
  Clock,
  Sparkles,
  RotateCcw,
  FileText,
  History,
  Grid3X3,
  Edit3,
  Shuffle,
} from "lucide-react";

interface InteractiveQuestionCardProps {
  paper: QuestionPaper;
  currentQuestion: number | null;
  currentAnswer?: QuestionAnswer;
  mode: "practice" | "mock";
  idleTimeSeconds: number;
  fontScale?: "normal" | "large" | "xlarge";
  onSelectOption: (qNo: number, option: string) => void;
  onUpdateAnswer: (qNo: number, answer: string) => void;
  onClearOption: (qNo: number) => void;
  onNavigateQuestion: (qNo: number) => void;
  onStartExam: () => void;
  onToggleFlag?: (qNo: number) => void;
  onSetConfidence?: (qNo: number, conf: ConfidenceLevel) => void;
  onOpenPalette?: () => void;
  onOpenScratchpad?: () => void;
  hasScratchpadNote?: boolean;
  shuffleState?: ExamShuffleState | null;
  canShuffle?: boolean;
  isReattempt?: boolean;
  shuffleEnabled?: boolean;
  onToggleShuffle?: () => void;
}

interface ClozeAnswerInputProps {
  questionNo: number;
  initialValue: string;
  onSave: (qNo: number, value: string) => void;
}

function ClozeAnswerInput({
  questionNo,
  initialValue,
  onSave,
}: ClozeAnswerInputProps) {
  const [draft, setDraft] = useState<string>(initialValue);
  const draftRef = useRef<string>(initialValue);
  const savedRef = useRef<string>(initialValue);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const onSaveRef = useRef(onSave);
  useEffect(() => {
    onSaveRef.current = onSave;
  });

  useEffect(() => {
    setDraft(initialValue);
    draftRef.current = initialValue;
    savedRef.current = initialValue;
  }, [initialValue, questionNo]);

  // Auto-focus the answer input on test start and when moving to a new question
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      const len = el.value.length;
      try {
        el.setSelectionRange(len, len);
      } catch {}
    });
    return () => cancelAnimationFrame(raf);
  }, [questionNo]);

  const handleFlush = useCallback(() => {
    const current = draftRef.current.trim();
    if (current !== savedRef.current.trim()) {
      savedRef.current = draftRef.current;
      onSaveRef.current(questionNo, draftRef.current);
    }
  }, [questionNo]);

  useEffect(() => {
    return () => {
      const current = draftRef.current.trim();
      if (current !== savedRef.current.trim()) {
        savedRef.current = draftRef.current;
        onSaveRef.current(questionNo, draftRef.current);
      }
    };
  }, [questionNo]);

  return (
    <div className="space-y-2.5 pt-1">
      <div className="flex items-center justify-between px-1">
        <label
          htmlFor={`cloze-answer-${questionNo}`}
          className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block"
        >
          Your Answer
        </label>
        <span className="hidden lg:inline text-[10px] font-mono font-semibold text-indigo-600 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">
          T to focus • ⌘S to save & exit
        </span>
      </div>
      <textarea
        ref={textareaRef}
        id={`cloze-answer-${questionNo}`}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          draftRef.current = event.target.value;
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
            e.preventDefault();
            e.stopPropagation();
            handleFlush();
            (e.target as HTMLElement).blur();
          } else if (e.key === "Escape") {
            if (typeof document !== "undefined" && document.fullscreenElement) {
              e.preventDefault();
              document.exitFullscreen().catch(() => {});
            }
          }
        }}
        onBlur={handleFlush}
        rows={2}
        placeholder="Type a one- or two-line answer..."
        className="w-full resize-y rounded-2xl border border-slate-200 bg-white p-4 text-base leading-relaxed text-slate-800 shadow-2xs outline-none transition focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
      />
      <p className="px-1 text-[11px] text-slate-400">
        Saved when you switch questions.
      </p>
    </div>
  );
}

export function InteractiveQuestionCard({
  paper,
  currentQuestion,
  currentAnswer,
  mode,
  idleTimeSeconds,
  fontScale = "normal",
  onSelectOption,
  onUpdateAnswer,
  onClearOption,
  onNavigateQuestion,
  onStartExam,
  onToggleFlag,
  onSetConfidence,
  onOpenPalette,
  onOpenScratchpad,
  hasScratchpadNote,
  shuffleState,
  canShuffle = false,
  isReattempt = false,
  shuffleEnabled = false,
  onToggleShuffle,
}: InteractiveQuestionCardProps) {
  const [showExplanationManual, setShowExplanationManual] =
    useState<boolean>(false);
  const [isAiChatOpen, setIsAiChatOpen] = useState(false);

  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
    setShowExplanationManual(false);
    setIsAiChatOpen(false);
  }, [currentQuestion]);

  const questions = paper.parsedQuestions || [];

  // 1. INSTRUCTIONS / BUFFER SCREEN (When currentQuestion is null)
  if (currentQuestion === null) {
    return (
      <div className="flex-1 overflow-y-auto p-4 sm:p-8 bg-slate-50 flex flex-col justify-center items-center">
        <div className="max-w-2xl w-full bg-white rounded-3xl border border-slate-200/80 shadow-sm p-6 sm:p-8 space-y-6 animate-in fade-in">
          {/* Header */}
          <div className="space-y-2 text-center sm:text-left">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-bold uppercase tracking-wider">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Interactive Markdown Paper</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 leading-tight">
              {paper.title || paper.label}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 font-medium">
              {paper.subject} • {paper.year} Examination
            </p>
          </div>

          {/* Key Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 tabular-nums [overflow-wrap:anywhere]">
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-center">
              <span className="text-[11px] font-medium text-slate-400 block">
                Questions
              </span>
              <span className="text-base font-bold text-slate-800 font-mono mt-0.5 block">
                {paper.totalQuestions}
              </span>
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-center">
              <span className="text-[11px] font-medium text-slate-400 block">
                Time
              </span>
              <span className="text-base font-bold text-slate-800 font-mono mt-0.5 block">
                {paper.timeMinutes}m
              </span>
            </div>
            <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/50 p-3.5 text-center">
              <span className="text-[11px] font-medium text-emerald-600 block">
                Correct
              </span>
              <span className="text-base font-bold text-emerald-800 font-mono mt-0.5 block">
                {signedMarks(paper.correctMarks)}
              </span>
            </div>
            <div className="rounded-2xl border border-rose-200/80 bg-rose-50/50 p-3.5 text-center">
              <span className="text-[11px] font-medium text-rose-600 block">
                Wrong answer
              </span>
              <span className="text-base font-bold text-rose-800 font-mono mt-0.5 block">
                {signedMarks(-paper.incorrectMarks)}
              </span>
            </div>
          </div>

          {/* Instructions List */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2 text-slate-800 text-xs font-bold uppercase tracking-wider">
              <Info className="h-4 w-4 text-indigo-600" />
              <span>Exam Rules & Instructions</span>
            </div>
            <ul className="space-y-2 text-xs text-slate-600 leading-relaxed list-disc list-inside">
              {(paper.instructions && paper.instructions.length > 0
                ? paper.instructions
                : [
                    "All questions carry equal marks.",
                    "Each question has 4 options with single correct choice.",
                    "Negative marking applies for each wrong answer.",
                    "You can navigate freely using the question palette or arrow keys.",
                  ]
              ).map((inst, idx) => (
                <li key={idx} className="pl-1">
                  <span>{inst}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Buffer reading status */}
          <div className="flex items-center justify-between text-xs text-slate-500 pt-2 border-t border-slate-100">
            <span className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-amber-600" />
              <span>
                Instructions reading time: <strong>{idleTimeSeconds}s</strong>
              </span>
            </span>
            <span className="text-[11px] text-slate-400">
              Timer active (not charged to Q1)
            </span>
          </div>

          {/* Optional Shuffle Toggle (zero mutation, zero duplication) */}
          {canShuffle && onToggleShuffle && (
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-pressed={shuffleEnabled}
              className={`w-full rounded-2xl border p-4 text-left transition-all flex items-center justify-between gap-3 cursor-pointer ${
                shuffleEnabled
                  ? "border-indigo-400 bg-indigo-50/80 ring-2 ring-indigo-500/20"
                  : "border-slate-200 bg-slate-50/60 hover:bg-slate-100/70"
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <span
                  className={`mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                    shuffleEnabled
                      ? "bg-indigo-600 text-white border-indigo-700"
                      : "bg-white text-slate-600 border-slate-200"
                  }`}
                >
                  <Shuffle className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs sm:text-sm font-bold text-slate-900">
                      Shuffle questions &amp; options
                    </span>
                    {isReattempt && (
                      <span className="rounded-full bg-amber-100 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                        Re-attempt
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug mt-0.5">
                    Randomizes display order only. Original paper, answer key, and solutions stay untouched and exact.
                  </p>
                </div>
              </div>
              <span
                className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider border transition-colors ${
                  shuffleEnabled
                    ? "bg-indigo-600 text-white border-indigo-700"
                    : "bg-white text-slate-600 border-slate-300"
                }`}
              >
                {shuffleEnabled ? "ON" : "OFF"}
              </span>
            </button>
          )}

          {/* Start Action */}
          <button
            onClick={onStartExam}
            className="w-full rounded-2xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] text-white py-3.5 px-6 font-bold text-sm shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>{shuffleEnabled ? "Begin Shuffled" : "Begin"}</span>
            <ArrowRight className="h-4 w-4" />
            <kbd className="hidden sm:inline-block rounded bg-indigo-500/80 border border-indigo-400/50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-50">
              Enter
            </kbd>
          </button>
        </div>
      </div>
    );
  }

  const questionTextSize =
    fontScale === "xlarge"
      ? "text-base sm:text-lg lg:text-xl"
      : fontScale === "large"
        ? "text-sm sm:text-base lg:text-lg"
        : "text-xs sm:text-sm lg:text-base";

  const optionTextSize =
    fontScale === "xlarge"
      ? "text-sm sm:text-base lg:text-lg"
      : fontScale === "large"
        ? "text-xs sm:text-sm lg:text-base"
        : "text-xs sm:text-sm";

  // 2. ACTIVE QUESTION SCREEN
  const qData = questions.find((q) => q.questionNo === currentQuestion);

  if (!qData) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 bg-slate-50 text-slate-500 text-sm">
        Question {currentQuestion} not found in this paper.
      </div>
    );
  }

  const selectedOpt = currentAnswer?.selected?.toUpperCase() || null;
  const selectedText = currentAnswer?.selected || "";
  const correctOpt =
    paper.answerKey[currentQuestion]?.toUpperCase() ||
    qData.answer?.toUpperCase() ||
    currentAnswer?.correctAnswer?.toUpperCase();
  const hasOptions = Object.keys(qData.options || {}).length > 0;
  const hasAnswered = selectedText.trim().length > 0;
  const isCorrect =
    hasAnswered && correctOpt
      ? selectedText.trim().toUpperCase() === correctOpt
      : null;
  const explanation =
    qData.explanation || paper.explanations?.[currentQuestion];
  const questionMaxMarks =
    paper.examType === "subjective"
      ? qData.maxMarks ||
        getSubjectiveQuestionMaxMarks(currentQuestion || 1, paper)
      : qData.maxMarks;

  const isShuffled = Boolean(shuffleState?.enabled);
  const displayQNo = getDisplayPositionForQuestion(
    shuffleState,
    currentQuestion,
    paper.totalQuestions,
  );
  const orderedOptionKeys = getOrderedOptionKeys(
    shuffleState,
    currentQuestion,
    qData.options,
  );
  const optionsFixedDueToPosition =
    isShuffled && hasOptions && shouldKeepOptionsFixed(qData.options);
  const visualSelectedOpt = selectedOpt
    ? getVisualOptionLabel(shuffleState, currentQuestion, selectedOpt, qData.options)
    : null;
  const visualCorrectOpt = correctOpt
    ? getVisualOptionLabel(shuffleState, currentQuestion, correctOpt, qData.options)
    : null;
  const prevOrigQNo = getAdjacentOriginalQuestion(
    shuffleState,
    currentQuestion,
    -1,
    paper.totalQuestions,
  );
  const nextOrigQNo = getAdjacentOriginalQuestion(
    shuffleState,
    currentQuestion,
    1,
    paper.totalQuestions,
  );

  // In Practice mode, show explanation automatically once answered or manually requested
  const shouldShowExplanation =
    mode === "practice" &&
    (hasAnswered || showExplanationManual) &&
    !!explanation;

  return (
    <div
      ref={scroller}
      className="question-scroll flex-1 overflow-y-auto overscroll-y-contain p-4 sm:p-5 lg:p-6 bg-slate-50 flex flex-col justify-between touch-pan-y"
      style={{
        WebkitOverflowScrolling: "touch",
        touchAction: "pan-y",
      }}
    >
      <div className="max-w-3xl w-full mx-auto space-y-3 animate-in fade-in">
        {/* Top Question Status Bar */}
        <div className="flex items-center justify-between gap-3 flex-wrap pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center px-3 py-1 rounded-xl bg-indigo-600 text-white font-black text-xs shadow-xs">
              Q{displayQNo}
            </span>
            <span className="text-xs font-semibold text-slate-500">
              of {paper.totalQuestions}
            </span>
            {isShuffled && (
              <span
                className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200"
                title={`Display position ${displayQNo} corresponds to original Question ${currentQuestion}`}
              >
                <Shuffle className="h-2.5 w-2.5" />
                <span>Orig Q{currentQuestion}</span>
              </span>
            )}
            {paper.examType === "subjective" ? (
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200">
                Subjective
              </span>
            ) : (
              <>
                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                  {signedMarks(paper.correctMarks)}
                </span>
                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">
                  {signedMarks(-paper.incorrectMarks)}
                </span>
              </>
            )}
            {(() => {
              const pyqYears =
                qData.previousYears ||
                (qData.explanation
                  ? extractExplicitPyqFromExplanation(qData.explanation)
                  : "");
              if (!pyqYears) return null;
              return (
                <span
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200 shadow-2xs"
                  title="Previously asked in exam(s)"
                >
                  <History className="h-3 w-3 text-amber-600" />
                  <span>PYQ: {pyqYears}</span>
                </span>
              );
            })()}
          </div>

          <div className="flex items-center gap-2">
            {hasAnswered && (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                  mode === "practice"
                    ? isCorrect === true
                      ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                      : isCorrect === false
                        ? "bg-rose-100 text-rose-800 border border-rose-300"
                        : "bg-indigo-100 text-indigo-800 border border-indigo-300"
                    : "bg-indigo-100 text-indigo-800 border border-indigo-300"
                }`}
              >
                {mode === "practice" ? (
                  isCorrect === true ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Correct ({signedMarks(paper.correctMarks)})</span>
                    </>
                  ) : isCorrect === false ? (
                    <>
                      <XCircle className="h-3.5 w-3.5 text-rose-600" />
                      <span>
                        Incorrect ({signedMarks(-paper.incorrectMarks)})
                      </span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-indigo-600" />
                      <span>Answer recorded</span>
                    </>
                  )
                ) : (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-indigo-600" />
                    <span>
                      {hasOptions
                        ? `Option ${visualSelectedOpt || selectedOpt} Selected`
                        : "Answer recorded"}
                    </span>
                  </>
                )}
              </span>
            )}

            {mode === "practice" && explanation && !hasAnswered && (
              <button
                type="button"
                onClick={() => setShowExplanationManual(!showExplanationManual)}
                className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:text-indigo-800 px-2 py-1 rounded-lg hover:bg-indigo-50 transition-colors cursor-pointer"
              >
                <Lightbulb className="h-3.5 w-3.5" />
                <span>
                  {showExplanationManual ? "Hide Solution" : "Peek Solution"}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* 3-Tier Hierarchy & Marks / Word Limit */}
        {(qData.subject ||
          qData.chapter ||
          qData.topic ||
          qData.wordLimit ||
          questionMaxMarks) && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            {qData.subject && (
              <span className="inline-flex items-center rounded-md bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 font-semibold text-indigo-700">
                {qData.subject}
              </span>
            )}
            {qData.chapter && (
              <>
                <span className="text-slate-400">›</span>
                <span className="inline-flex items-center rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-slate-700 font-medium">
                  {qData.chapter}
                </span>
              </>
            )}
            {qData.topic && (
              <>
                <span className="text-slate-400">›</span>
                <span className="inline-flex items-center rounded-md bg-slate-50 border border-slate-200 px-2 py-0.5 text-slate-600">
                  {qData.topic}
                </span>
              </>
            )}
            {(questionMaxMarks || qData.wordLimit) && (
              <div className="ml-auto flex items-center gap-1.5">
                {questionMaxMarks && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 border border-violet-200 px-2 py-0.5 font-mono font-semibold text-violet-800">
                    {questionMaxMarks}{" "}
                    {questionMaxMarks === 1 ? "mark" : "marks"}
                  </span>
                )}
                {qData.wordLimit && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 font-mono font-semibold text-amber-800">
                    <FileText className="h-3 w-3 text-amber-600" />
                    {qData.wordLimit} words
                  </span>
                )}
              </div>
            )}
          </div>
        )}
        {qData.citation && /^https?:\/\//i.test(qData.citation.url) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs leading-5 text-slate-600">
            <a
              className="font-semibold text-indigo-700 underline underline-offset-2"
              target="_blank"
              rel="noopener noreferrer"
              href={qData.citation.url}
              title={qData.citation.title}
            >
              {qData.citation.publisher} · {formatDateTime(qData.citation.date)}{" "}
              ↗
            </a>
            <a
              className="font-semibold text-indigo-700 underline underline-offset-2"
              href={prelimsSyllabus}
              target="_blank"
              rel="noopener noreferrer"
            >
              Prelims GS I ↗
            </a>
            <span>{qData.citation.relevance}</span>
          </div>
        )}

        {/* Question Text Box */}
        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs space-y-3">
          {(() => {
            const hasExplicitMatching = Boolean(
              qData.matchingItems && qData.matchingItems.length > 0,
            );
            const inlineMatch = !hasExplicitMatching
              ? extractInlineMatchingLists(qData.text)
              : null;
            return (
              <>
                <div
                  className={`text-slate-900 ${questionTextSize} font-medium leading-relaxed whitespace-pre-wrap select-text`}
                >
                  {inlineMatch ? inlineMatch.stem : qData.text}
                </div>
                <MatchingItemsTable
                  items={hasExplicitMatching ? qData.matchingItems : inlineMatch?.items}
                  headers={
                    hasExplicitMatching
                      ? qData.matchingHeaders
                      : inlineMatch?.headers
                  }
                />
                {inlineMatch?.trailing && (
                  <div
                    className={`text-slate-900 ${questionTextSize} font-medium leading-relaxed whitespace-pre-wrap select-text`}
                  >
                    {inlineMatch.trailing}
                  </div>
                )}
              </>
            );
          })()}
        </div>

        {onSetConfidence && hasOptions && paper.examType !== "subjective" && (
          <ConfidencePicker
            value={currentAnswer?.confidence}
            onSelect={(level) => onSetConfidence(currentQuestion, level)}
          />
        )}
        {/* Options List or cloze response */}
        {hasOptions ? (
          <div role="group" aria-label="Select your answer">
            <div
              className={`grid grid-cols-1 gap-2 ${Object.values(qData.options ?? {}).every((text) => text.length <= 42) ? "sm:grid-cols-2" : ""}`}
            >
              {orderedOptionKeys.map((origOptKey, idx) => {
                const visualLetter = getDisplayOptionLetter(idx);
                const optText = qData.options?.[origOptKey] || `Option ${origOptKey}`;
                const isSelected = selectedOpt === origOptKey;
                const isOptionCorrect = correctOpt === origOptKey;

                let cardStyle =
                  "border-slate-200 hover:border-indigo-300 hover:bg-slate-50/80 text-slate-800 bg-white";
                let badgeStyle =
                  "bg-slate-100 text-slate-700 border-slate-200 group-hover:bg-indigo-50 group-hover:text-indigo-700";

                if (mode === "practice" && hasAnswered) {
                  if (isOptionCorrect) {
                    cardStyle =
                      "border-emerald-500 bg-emerald-50/90 text-emerald-950 ring-2 ring-emerald-500/30 shadow-xs";
                    badgeStyle = "bg-emerald-600 text-white border-emerald-700";
                  } else if (isSelected && !isOptionCorrect) {
                    cardStyle =
                      "border-rose-500 bg-rose-50/90 text-rose-950 ring-2 ring-rose-500/30 shadow-xs";
                    badgeStyle = "bg-rose-600 text-white border-rose-700";
                  } else {
                    cardStyle =
                      "border-slate-200 bg-white/60 text-slate-500 opacity-75";
                    badgeStyle = "bg-slate-100 text-slate-400 border-slate-200";
                  }
                } else if (isSelected) {
                  cardStyle =
                    "border-indigo-600 bg-indigo-50/90 text-indigo-950 ring-2 ring-indigo-600/30 font-semibold shadow-xs";
                  badgeStyle = "bg-indigo-600 text-white border-indigo-700";
                }

                return (
                  <button
                    key={origOptKey}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onSelectOption(currentQuestion, origOptKey)}
                    className={`group w-full rounded-xl border p-2.5 sm:p-3 text-left transition-all duration-150 flex items-start gap-3.5 cursor-pointer shadow-2xs ${cardStyle}`}
                  >
                    <span
                      className={`inline-flex items-center justify-center h-7 w-7 rounded-xl font-black text-xs shrink-0 border transition-all mt-0.5 ${badgeStyle}`}
                    >
                      {visualLetter}
                    </span>
                    <div
                      className={`flex-1 ${optionTextSize} leading-relaxed self-center font-normal`}
                    >
                      {optText}
                    </div>
                    {mode === "practice" && hasAnswered && isOptionCorrect && (
                      <span className="shrink-0 flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-100/90 px-2 py-0.5 rounded-md">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        <span className="hidden sm:inline">Correct</span>
                      </span>
                    )}
                    {mode === "practice" &&
                      hasAnswered &&
                      isSelected &&
                      !isOptionCorrect && (
                        <span className="shrink-0 flex items-center gap-1 text-[11px] font-bold text-rose-700 bg-rose-100/90 px-2 py-0.5 rounded-md">
                          <XCircle className="h-3.5 w-3.5 text-rose-600" />
                          <span className="hidden sm:inline">Your choice</span>
                        </span>
                      )}
                  </button>
                );
              })}
            </div>
          </div>
        ) : paper.examType === "subjective" ? null : (
          <ClozeAnswerInput
            key={currentQuestion}
            questionNo={currentQuestion}
            initialValue={selectedText}
            onSave={onUpdateAnswer}
          />
        )}

        <div className="flex items-center gap-1.5 lg:hidden">
          {onToggleFlag && (
            <button
              type="button"
              onClick={() => onToggleFlag(currentQuestion)}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                currentAnswer?.flagged
                  ? "bg-amber-500 border-amber-500 text-white shadow-2xs"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
              aria-pressed={!!currentAnswer?.flagged}
              title="Flag for review"
            >
              <Bookmark
                className={`h-3.5 w-3.5 ${currentAnswer?.flagged ? "fill-white text-white" : "text-amber-600"}`}
              />
              <span>{currentAnswer?.flagged ? "Flagged" : "Flag"}</span>
            </button>
          )}

          {onOpenScratchpad && (
            <button
              type="button"
              onClick={onOpenScratchpad}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                hasScratchpadNote
                  ? "bg-indigo-600 border-indigo-600 text-white shadow-2xs"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
              title="Open scratchpad notes"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>Notes</span>
              {hasScratchpadNote && (
                <span className="h-1.5 w-1.5 rounded-full bg-amber-300" />
              )}
            </button>
          )}
        </div>

        {/* Practice Mode Detailed Explanation Card */}
        {shouldShowExplanation && (
          <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50/80 via-white to-slate-50 p-5 sm:p-6 shadow-sm space-y-3 animate-in fade-in slide-in-from-bottom-2">
            <div className="flex items-center justify-between gap-2 border-b border-indigo-100 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="rounded-lg bg-indigo-600 text-white p-1.5">
                  <Lightbulb className="h-4 w-4" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap mb-1">
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                      Answer explanation
                    </h4>
                    <button
                      type="button"
                      onClick={() => setIsAiChatOpen((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold transition-colors shadow-2xs cursor-pointer ${
                        isAiChatOpen
                          ? "bg-indigo-600 border-indigo-600 text-white"
                          : "bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100"
                      }`}
                      title="Ask quick follow-up questions right here"
                    >
                      <Sparkles
                        className={`h-3 w-3 ${isAiChatOpen ? "text-white" : "text-indigo-600"}`}
                      />
                      <span>
                        {isAiChatOpen ? "Hide AI Doubt" : "Discuss with AI"}
                      </span>
                    </button>
                  </div>
                  <span className="text-[11px] text-slate-500 font-mono">
                    {correctOpt ? (
                      <>
                        Correct Option:{" "}
                        <strong className="text-emerald-700 font-bold">
                          {visualCorrectOpt || correctOpt}
                        </strong>
                        {isShuffled && visualCorrectOpt !== correctOpt && (
                          <span className="ml-1.5 text-slate-400">
                            (Original: {correctOpt})
                          </span>
                        )}
                      </>
                    ) : (
                      "Reference explanation"
                    )}
                    {optionsFixedDueToPosition && (
                      <span className="ml-2 text-[10px] text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                        Options fixed
                      </span>
                    )}
                  </span>
                </div>
              </div>
            </div>

            <HtmlExplanation text={explanation} className="text-slate-700" />
            {qData.citation && /^https?:\/\//i.test(qData.citation.url) && (
              <div className="border-l-2 border-indigo-300 pl-3 text-sm text-slate-700">
                <p>“{qData.citation.evidence}”</p>
                <a
                  href={qData.citation.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-medium text-indigo-700 underline"
                >
                  {qData.citation.title} ↗
                </a>
              </div>
            )}
            {isAiChatOpen && qData && (
              <InlineQuestionAiChat
                paperId={paper.id}
                paperTitle={paper.title}
                questionNo={currentQuestion}
                questionText={qData.text}
                options={Object.entries(qData.options || {}).map(
                  ([id, text]) => ({ id, text }),
                )}
                userAnswer={currentAnswer?.selected || null}
                correctAnswer={correctOpt || null}
                explanation={explanation}
                studentNote={currentAnswer?.note}
                onClose={() => setIsAiChatOpen(false)}
              />
            )}
          </div>
        )}
      </div>

      {/* Quick Navigation Footer */}
      <div className="question-navigation sticky bottom-0 z-10 shrink-0 bg-slate-50 max-w-3xl w-full mx-auto pt-2 pb-2 flex items-center justify-between gap-2 sm:gap-3 border-t border-slate-200/80 mt-4 sm:mt-6">
        <button
          type="button"
          disabled={prevOrigQNo === null}
          onClick={() =>
            prevOrigQNo !== null && onNavigateQuestion(prevOrigQNo)
          }
          className="flex items-center gap-1 sm:gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-30 disabled:pointer-events-none transition-colors shadow-2xs cursor-pointer"
        >
          <ChevronLeft className="h-4 w-4" />
          <span>Prev</span>
        </button>

        {/* Mobile Palette Trigger */}
        {onOpenPalette && (
          <button
            type="button"
            onClick={onOpenPalette}
            className="lg:hidden flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shadow-2xs cursor-pointer"
            title="Open question palette"
          >
            <Grid3X3 className="h-3.5 w-3.5 text-indigo-600" />
            <span>Palette</span>
          </button>
        )}

        {hasAnswered && (
          <button
            type="button"
            aria-label="Clear answer"
            onClick={() => onClearOption(currentQuestion)}
            className="flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Clear Choice</span>
          </button>
        )}

        <button
          type="button"
          disabled={nextOrigQNo === null}
          onClick={() =>
            nextOrigQNo !== null && onNavigateQuestion(nextOrigQNo)
          }
          className="flex items-center gap-1 sm:gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs hover:shadow-sm disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer"
        >
          <span>Next</span>
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
