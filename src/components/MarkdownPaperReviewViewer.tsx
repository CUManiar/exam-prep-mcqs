"use client";

import { SolutionPanel } from "./review/SolutionPanel";

import { signedMarks } from "../lib/markDisplay";

import { formatDateTime } from "../lib/defaults";
import { useRef, useEffect, useState } from "react";

import { QuestionPaper, ParsedQuestion, QuestionAnswer } from "../lib/types";
import {
  extractInlineMatchingLists,
  ParsedMarkdownHeader,
} from "../lib/markdownPaperParser";
import { MatchingItemsTable } from "./MatchingItemsTable";
import { formatTimeSeconds } from "../lib/defaults";
import {
  BookOpen,
  CheckCircle2,
  XCircle,
  Clock,
  Check,
  X,
  Info,
  HelpCircle,
  FileText,
  RotateCcw,
  Sparkles,
  History,
  Grid3X3,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Bookmark,
} from "lucide-react";
import { isSubjectiveQuestionAttempted } from "../lib/subjective";
import { HtmlExplanation } from "./HtmlExplanation";
import { InlineQuestionAiChat } from "./InlineQuestionAiChat";

interface MarkdownPaperReviewViewerProps {
  paper: QuestionPaper;
  questions: ParsedQuestion[];
  answers: Record<number, QuestionAnswer>;
  explanations?: Record<number, string>;
  instructions?: string[];
  header?: ParsedMarkdownHeader | string[] | null;
  activeQuestionNo?: number | null;
  onToggleReviewed?: (qNo: number) => void;
  onSelectQuestion?: (qNo: number) => void;
  onClose?: () => void;
  hasActiveFilters?: boolean;
  onResetFilters?: () => void;
  viewMode?: "all" | "single";
  onViewModeChange?: (mode: "all" | "single") => void;
}

export function MarkdownPaperReviewViewer({
  paper,
  questions = [],
  answers = {},
  explanations = {},
  instructions = [],
  header,
  activeQuestionNo,
  onToggleReviewed,
  onSelectQuestion,
  hasActiveFilters,
  onResetFilters,
  viewMode: propViewMode,
  onViewModeChange,
}: MarkdownPaperReviewViewerProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [internalViewMode, setInternalViewMode] = useState<"all" | "single">(
    "single",
  );
  const viewMode = propViewMode ?? internalViewMode;
  const setViewMode = (mode: "all" | "single") => {
    setInternalViewMode(mode);
    onViewModeChange?.(mode);
  };
  const [showPaperDetails, setShowPaperDetails] = useState<boolean>(false);
  const [marking, setMarking] = useState(false);
  const [isPaletteOpen, setIsPaletteOpen] = useState<boolean>(false);
  const [openAiQuestionNo, setOpenAiQuestionNo] = useState<number | null>(null);
  const [expandedEvalMap, setExpandedEvalMap] = useState<
    Record<number, boolean>
  >({});

  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(
    null,
  );

  const currentIndex = questions.findIndex(
    (q) =>
      q.questionNo === (activeQuestionNo || (questions[0]?.questionNo ?? 1)),
  );

  const handleNextQuestion = () => {
    if (currentIndex >= 0 && currentIndex < questions.length - 1) {
      onSelectQuestion?.(questions[currentIndex + 1].questionNo);
    }
  };

  const handlePrevQuestion = () => {
    if (currentIndex > 0) {
      onSelectQuestion?.(questions[currentIndex - 1].questionNo);
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    const target = e.target as HTMLElement;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "BUTTON" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }
    const touch = e.touches[0];
    touchStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      time: Date.now(),
    };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const touch = e.changedTouches[0];
    const deltaX = touch.clientX - touchStartRef.current.x;
    const deltaY = touch.clientY - touchStartRef.current.y;
    const deltaTime = Date.now() - touchStartRef.current.time;
    touchStartRef.current = null;

    // Only trigger horizontal navigation if the swipe was predominantly horizontal
    // and distinctly fast/long, preventing interference with normal vertical scrolling
    if (
      deltaTime < 500 &&
      Math.abs(deltaX) > 60 &&
      Math.abs(deltaX) > Math.abs(deltaY) * 2.0
    ) {
      if (deltaX < 0) {
        handleNextQuestion();
      } else {
        handlePrevQuestion();
      }
    }
  };

  const correctCount = questions.filter((q) => {
    const a = answers[q.questionNo];
    const isC = Object.keys(q.options || {}).length === 0;
    return (
      a?.selected?.trim() &&
      (isC ? a?.subjectiveAssessment === "strong" : a?.isCorrect === true)
    );
  }).length;
  const wrongCount = questions.filter((q) => {
    const a = answers[q.questionNo];
    const isC = Object.keys(q.options || {}).length === 0;
    return (
      a?.selected?.trim() &&
      (isC ? a?.subjectiveAssessment === "needs-work" : a?.isCorrect === false)
    );
  }).length;
  const partialCount = questions.filter(
    (q) => answers[q.questionNo]?.subjectiveAssessment === "partial",
  ).length;
  const skippedCount = questions.filter(
    (q) => !answers[q.questionNo]?.selected?.trim(),
  ).length;
  const flaggedCount = questions.filter((q) =>
    Boolean(answers[q.questionNo]?.flagged),
  ).length;

  // Auto-scroll to selected question inside the paper container only (never scrolling the window)
  useEffect(() => {
    if (!activeQuestionNo || !scrollContainerRef.current) return;
    const container = scrollContainerRef.current;
    const targetEl = document.getElementById(`paper-q-${activeQuestionNo}`);
    if (container && targetEl) {
      const containerRect = container.getBoundingClientRect();
      const targetRect = targetEl.getBoundingClientRect();
      const targetTop =
        targetRect.top - containerRect.top + container.scrollTop;
      container.scrollTo({
        top: Math.max(0, targetTop - 12),
        behavior: "smooth",
      });
    }
  }, [activeQuestionNo]);

  // Keyboard navigation shortcuts: J/K for single questions, Up/Down arrows for scrolling
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const activeEl = document.activeElement as HTMLElement | null;
      const isInput = (el: HTMLElement | null) => {
        if (!el) return false;
        const tag = el.tagName?.toUpperCase();
        return (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          el.isContentEditable ||
          el.getAttribute("role") === "textbox"
        );
      };

      if (isInput(target) || isInput(activeEl)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key;

      if (key === "j" || key === "J") {
        if (viewMode === "single") {
          e.preventDefault();
          handlePrevQuestion();
        }
      } else if (key === "k" || key === "K") {
        if (viewMode === "single") {
          e.preventDefault();
          handleNextQuestion();
        }
      } else if (key === "ArrowDown") {
        if (scrollContainerRef.current) {
          e.preventDefault();
          scrollContainerRef.current.scrollBy({ top: 120, behavior: "smooth" });
        }
      } else if (key === "ArrowUp") {
        if (scrollContainerRef.current) {
          e.preventDefault();
          scrollContainerRef.current.scrollBy({
            top: -120,
            behavior: "smooth",
          });
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [viewMode, currentIndex, questions, onSelectQuestion]);

  const hasRules = Boolean(
    header || instructions.length || paper.instructions?.length,
  );
  const visibleQuestions =
    viewMode === "single" && activeQuestionNo
      ? questions.filter((q) => q.questionNo === activeQuestionNo)
      : questions;

  return (
    <div className="flex flex-col h-full bg-slate-50 overflow-hidden relative">
      {/* 1. Header Toolbar */}
      <div className="flex items-center justify-between px-3 sm:px-3.5 py-1.5 sm:py-2 bg-white border-b border-slate-200 shrink-0 gap-2">
        <div className="flex items-center justify-between w-full gap-1.5 sm:gap-2">
          {/* View mode toggle - Desktop only, mobile defaults to focused single question */}
          <div className="hidden sm:flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            {(
              [
                ["all", "All questions"],
                ["single", "One question"],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  viewMode === mode
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {viewMode === "single" &&
            activeQuestionNo &&
            currentIndex >= 0 &&
            onToggleReviewed && (
              <button
                type="button"
                onClick={() => onToggleReviewed(activeQuestionNo)}
                aria-pressed={!!answers[activeQuestionNo]?.reviewed}
                className="min-h-11 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 aria-pressed:bg-emerald-600 aria-pressed:text-white"
              >
                {answers[activeQuestionNo]?.reviewed
                  ? "✓ Reviewed"
                  : "Mark reviewed"}
              </button>
            )}
          {hasRules && (
            <button
              type="button"
              aria-expanded={showPaperDetails}
              onClick={() => {
                setShowPaperDetails(!showPaperDetails);
                scrollContainerRef.current?.scrollTo({ top: 0 });
              }}
              className="text-xs font-semibold text-slate-600 hover:text-indigo-700 px-2 py-2 flex gap-2 items-center"
            >
              <BookOpen size={15} /> {showPaperDetails ? "Hide rules" : "Rules"}
            </button>
          )}
        </div>
      </div>

      {/* 2. Scrollable Paper Body with Touch Swipe Listener */}
      <div
        ref={scrollContainerRef}
        data-review-scroll-canvas=""
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="flex-1 overflow-y-auto overscroll-y-contain p-3.5 sm:p-6 space-y-4 bg-white pb-20 sm:pb-24 touch-pan-y"
        style={{
          WebkitOverflowScrolling: "touch",
          touchAction: "pan-y",
        }}
      >
        {/* Exam Header & Rules (Collapsible, collapsed by default to save vertical space) */}
        {hasRules && showPaperDetails && (
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            {
              <div className="p-3.5 border-t border-slate-200 space-y-3 bg-slate-50/50">
                {/* Key stats */}
                <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-slate-200 border-y border-slate-200 py-2 text-xs bg-white rounded-lg">
                  <div className="px-2 text-center first:pl-0">
                    <span className="text-[10px] font-medium text-slate-400 block">
                      Questions
                    </span>
                    <span className="font-mono font-semibold text-slate-800 mt-0.5 block">
                      {paper.totalQuestions || questions.length}
                    </span>
                  </div>
                  <div className="px-2 text-center">
                    <span className="text-[10px] font-medium text-slate-400 block">
                      Time Limit
                    </span>
                    <span className="font-mono font-semibold text-indigo-700 mt-0.5 block">
                      {paper.timeMinutes || 120}m
                    </span>
                  </div>
                  <div className="px-2 text-center">
                    <span className="text-[10px] font-medium text-slate-400 block">
                      Per Correct
                    </span>
                    <span className="font-mono font-semibold text-emerald-700 mt-0.5 block">
                      {signedMarks(paper.correctMarks ?? 2)}
                    </span>
                  </div>
                  <div className="px-2 text-center last:pr-0">
                    <span className="text-[10px] font-medium text-slate-400 block">
                      Penalty
                    </span>
                    <span className="font-mono font-semibold text-rose-700 mt-0.5 block">
                      {signedMarks(-(paper.incorrectMarks ?? 0.667))}
                    </span>
                  </div>
                </div>

                {/* Instructions list */}
                {((instructions && instructions.length > 0) ||
                  (paper.instructions && paper.instructions.length > 0)) && (
                  <div className="pt-1 space-y-1.5">
                    <span className="text-[10px] font-semibold text-slate-600 uppercase tracking-wider block">
                      Instructions
                    </span>
                    <ul className="space-y-1">
                      {(instructions.length > 0
                        ? instructions
                        : paper.instructions || []
                      ).map((rule, idx) => (
                        <li
                          key={idx}
                          className="flex items-start gap-1.5 text-xs text-slate-700 leading-relaxed"
                        >
                          <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{rule}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            }
          </div>
        )}

        {/* Questions List */}
        {questions.length === 0 ? (
          hasActiveFilters ? (
            <div className="p-10 text-center rounded-2xl border border-dashed border-slate-300 bg-white space-y-3.5 my-4">
              <div className="h-12 w-12 rounded-full bg-slate-100 flex items-center justify-center mx-auto text-slate-400">
                <RotateCcw className="h-5 w-5 text-slate-500" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-slate-800">
                  No matching questions
                </h4>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  No questions in this paper match the selected filter
                  combination.
                </p>
              </div>
              {onResetFilters && (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs cursor-pointer transition-colors"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Filters</span>
                </button>
              )}
            </div>
          ) : (
            <div className="p-8 text-center rounded-2xl border border-dashed border-slate-300 bg-white space-y-2">
              <Info className="h-8 w-8 text-slate-400 mx-auto" />
              <h4 className="text-sm font-bold text-slate-700">
                No questions found for this paper
              </h4>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                The markdown content for this paper could not be parsed into
                individual questions.
              </p>
            </div>
          )
        ) : (
          visibleQuestions.map((q) => {
            const ans = answers[q.questionNo];
            const userSelected = ans?.selected?.toUpperCase() || null;
            const isCloze = Object.keys(q.options || {}).length === 0;
            const correctOpt =
              paper.answerKey?.[q.questionNo]?.toUpperCase() ||
              q.answer?.toUpperCase() ||
              ans?.correctAnswer?.toUpperCase() ||
              null;

            const isSubjPaper = paper.examType === "subjective";
            const isAnswered = isSubjPaper
              ? isSubjectiveQuestionAttempted(ans, false)
              : Boolean(ans?.selected?.trim());
            const isPartial =
              isAnswered &&
              (ans?.subjectiveAssessment === "partial" ||
                (!isCloze &&
                  !isSubjPaper &&
                  ans?.isCorrect === null &&
                  ans?.subjectiveMarks !== undefined &&
                  ans.subjectiveMarks > 0));
            const isCorrect =
              isAnswered &&
              (isCloze || isSubjPaper
                ? ans?.subjectiveAssessment === "strong"
                : !isPartial &&
                  (ans?.isCorrect === true ||
                    ans?.subjectiveAssessment === "strong"));
            const isWrong =
              isAnswered &&
              (isCloze || isSubjPaper
                ? ans?.subjectiveAssessment === "needs-work"
                : !isPartial &&
                  !isCorrect &&
                  (ans?.isCorrect === false ||
                    ans?.subjectiveAssessment === "needs-work"));
            const isRegraded =
              !isCloze &&
              !isSubjPaper &&
              Boolean(
                ans &&
                (ans.subjectiveAssessment !== undefined ||
                  ans.subjectiveMarks !== undefined ||
                  (isAnswered &&
                    correctOpt &&
                    ans.isCorrect !== null &&
                    ans.isCorrect !== undefined &&
                    ans.isCorrect !== (userSelected === correctOpt))),
              );
            const isSelectedActive = activeQuestionNo === q.questionNo;

            const citation = q.citation ?? ans?.citation;
            const savedSource =
              !citation && paper.label?.startsWith("[CA]")
                ? [
                    paper.explanations?.[q.questionNo],
                    explanations[q.questionNo],
                    ans?.explanation,
                  ].find((html) => html?.includes("<a href="))
                : undefined;
            const explanationText =
              savedSource ||
              q.explanation ||
              explanations[q.questionNo] ||
              paper.explanations?.[q.questionNo] ||
              ans?.explanation;

            const timeSpent = ans?.timeSpentSeconds || 0;
            const correctMarksValue = paper.correctMarks ?? 2.0;
            const incorrectMarksValue = paper.incorrectMarks ?? 0.667;

            return (
              <div
                key={q.questionNo}
                id={`paper-q-${q.questionNo}`}
                className={`touch-pan-y ${
                  viewMode === "single"
                    ? ""
                    : "p-4 rounded-xl border " +
                      (isSelectedActive
                        ? "border-indigo-300"
                        : "border-slate-200")
                }`}
                style={{ touchAction: "pan-y" }}
              >
                {/* Top Question Status Bar */}
                <div className="flex items-center justify-between gap-2 flex-wrap pb-2 border-b border-slate-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-900">
                      Q{q.questionNo}
                    </span>

                    {viewMode === "all" && onToggleReviewed && (
                      <button
                        type="button"
                        className="min-h-11 px-2 text-xs font-semibold text-indigo-700"
                        aria-pressed={!!ans?.reviewed}
                        onClick={() => onToggleReviewed(q.questionNo)}
                      >
                        {ans?.reviewed ? "✓ Reviewed" : "Mark reviewed"}
                      </button>
                    )}
                    {/* Status Pill */}
                    {isPartial ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full shadow-2xs">
                        <span>
                          Partial · +
                          {Number(
                            (
                              ans?.subjectiveMarks ?? correctMarksValue * 0.5
                            ).toFixed(2),
                          )}{" "}
                          pts
                        </span>
                      </span>
                    ) : isCorrect ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full shadow-2xs">
                        <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                        <span>
                          {isSubjPaper ? "Strong" : "Correct"} · +
                          {Number(
                            (ans?.subjectiveMarks ?? correctMarksValue).toFixed(
                              2,
                            ),
                          )}
                        </span>
                      </span>
                    ) : isWrong ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-800 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full shadow-2xs">
                        {!isSubjPaper && (
                          <XCircle className="h-3 w-3 text-rose-600" />
                        )}
                        <span>
                          {isSubjPaper ? "Needs Work" : "Incorrect"} ·{" "}
                          {ans?.subjectiveMarks !== undefined
                            ? ans.subjectiveMarks > 0
                              ? `+${Number(ans.subjectiveMarks.toFixed(2))}`
                              : Number(ans.subjectiveMarks.toFixed(2))
                            : isSubjPaper
                              ? "0"
                              : signedMarks(-incorrectMarksValue)}
                          {userSelected && !isCloze && !isSubjPaper
                            ? ` · Picked ${userSelected}`
                            : ""}
                        </span>
                      </span>
                    ) : (isCloze || isSubjPaper) && isAnswered ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full shadow-2xs">
                        <HelpCircle className="h-3 w-3 text-indigo-600" />
                        <span>Pending Evaluation</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">
                        <HelpCircle className="h-3 w-3 text-slate-400" />
                        <span>Skipped · 0 pts</span>
                      </span>
                    )}

                    {isRegraded && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full shadow-2xs">
                        <span>Regraded</span>
                      </span>
                    )}

                    {(q.previousYears || ans?.previousYears) && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full shadow-2xs">
                        <History className="h-3 w-3 text-amber-600" />
                        <span>
                          PYQ: {q.previousYears || ans?.previousYears}
                        </span>
                      </span>
                    )}

                    {/* Confidence Tag */}
                    {ans?.confidence && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 bg-slate-50 border border-slate-200 px-2 py-0.5 rounded-full shadow-2xs">
                        {ans.confidence === "sure"
                          ? "🎯 Sure"
                          : ans.confidence === "50-50"
                            ? "⚖️ 50:50"
                            : ans.confidence === "elimination"
                              ? "✂️ Elim"
                              : "🎲 Guess"}
                      </span>
                    )}

                    {/* Flagged Tag */}
                    {ans?.flagged && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full shadow-2xs">
                        <Bookmark className="h-3 w-3 fill-amber-500 text-amber-500" />
                        <span>Flagged</span>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    {timeSpent > 0 && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 font-mono">
                        <Clock className="h-3 w-3 text-slate-400" />
                        <span>{formatTimeSeconds(timeSpent)}</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Question Prompt */}
                {(() => {
                  const hasExplicitMatching = Boolean(
                    q.matchingItems && q.matchingItems.length > 0,
                  );
                  const inlineMatch = !hasExplicitMatching
                    ? extractInlineMatchingLists(q.text)
                    : null;
                  return (
                    <div className="mt-4 space-y-3">
                      <p className="text-base font-semibold text-slate-900 leading-relaxed whitespace-pre-wrap">
                        {inlineMatch ? inlineMatch.stem : q.text}
                      </p>
                      {(hasExplicitMatching || inlineMatch) && (
                        <MatchingItemsTable
                          items={
                            hasExplicitMatching
                              ? q.matchingItems
                              : inlineMatch!.items
                          }
                          headers={
                            hasExplicitMatching
                              ? q.matchingHeaders
                              : inlineMatch?.headers
                          }
                        />
                      )}
                      {inlineMatch?.trailing && (
                        <p className="text-base font-semibold text-slate-900 leading-relaxed whitespace-pre-wrap">
                          {inlineMatch.trailing}
                        </p>
                      )}
                    </div>
                  );
                })()}

                {/* Cloze / Fill-in-the-blank response strip */}
                {isCloze && (
                  <div className="mt-4 space-y-3 text-sm">
                    <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 space-y-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Your answer
                      </span>
                      <div className="leading-relaxed text-slate-900 whitespace-pre-wrap break-words">
                        {ans?.selected && ans.selected.trim() ? (
                          ans.selected
                        ) : (
                          <span className="text-slate-400 italic font-sans font-normal">
                            No response entered
                          </span>
                        )}
                      </div>
                    </div>
                    {correctOpt &&
                      !/^refer to (?:the )?solution(?: below)?[.]?$/i.test(
                        correctOpt.trim(),
                      ) && (
                        <div className="border-l-2 border-emerald-500 px-3 py-1">
                          <span className="text-xs font-semibold text-emerald-700">
                            Expected answer
                          </span>
                          <HtmlExplanation
                            text={
                              paper.answerKey?.[q.questionNo] ||
                              q.answer ||
                              ans?.correctAnswer
                            }
                            className="text-sm text-slate-900 [&_p]:my-0.5"
                          />
                        </div>
                      )}
                  </div>
                )}

                {/* MCQ Options Grid */}
                {Object.keys(q.options || {}).length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3 pt-0.5">
                    {Object.entries(q.options).map(([optKey, optText]) => {
                      const normKey = optKey.toUpperCase();
                      const isUserPick = userSelected === normKey;
                      const isRightAnswer = correctOpt === normKey;

                      let optStyle =
                        "bg-slate-50 border-slate-200 text-slate-800";
                      let badgeEl: React.ReactNode = null;

                      if (isRightAnswer && isUserPick) {
                        optStyle =
                          "bg-emerald-50 border-2 border-emerald-500 text-emerald-950 font-semibold shadow-2xs";
                        badgeEl = (
                          <span className="text-[10px] font-bold text-emerald-800 ml-auto flex items-center gap-0.5 shrink-0 bg-emerald-100 px-1.5 py-0.5 rounded">
                            <Check className="h-3 w-3 text-emerald-700" /> Your
                            answer
                          </span>
                        );
                      } else if (isRightAnswer) {
                        optStyle =
                          "bg-emerald-50/80 border-2 border-emerald-400 text-emerald-950 font-semibold shadow-2xs";
                        badgeEl = (
                          <span className="text-[10px] font-bold text-emerald-800 ml-auto flex items-center gap-0.5 shrink-0 bg-emerald-100 px-1.5 py-0.5 rounded">
                            <Check className="h-3 w-3 text-emerald-700" />{" "}
                            Correct
                          </span>
                        );
                      } else if (isUserPick && isCorrect) {
                        optStyle =
                          "bg-emerald-50 border-2 border-emerald-500 text-emerald-950 font-semibold shadow-2xs";
                        badgeEl = (
                          <span className="text-[10px] font-bold text-emerald-800 ml-auto flex items-center gap-0.5 shrink-0 bg-emerald-100 px-1.5 py-0.5 rounded">
                            <Check className="h-3 w-3 text-emerald-700" /> Your
                            answer (Regraded)
                          </span>
                        );
                      } else if (isUserPick && isPartial) {
                        optStyle =
                          "bg-amber-50 border-2 border-amber-400 text-amber-950 font-semibold shadow-2xs";
                        badgeEl = (
                          <span className="text-[10px] font-bold text-amber-800 ml-auto flex items-center gap-0.5 shrink-0 bg-amber-100 px-1.5 py-0.5 rounded">
                            Your answer (Partial)
                          </span>
                        );
                      } else if (isUserPick) {
                        optStyle =
                          "bg-rose-50 border-2 border-rose-500 text-rose-950 font-semibold shadow-2xs";
                        badgeEl = (
                          <span className="text-[10px] font-bold text-rose-800 ml-auto flex items-center gap-0.5 shrink-0 bg-rose-100 px-1.5 py-0.5 rounded">
                            <X className="h-3 w-3 text-rose-700" /> Your answer
                          </span>
                        );
                      }

                      return (
                        <div
                          key={optKey}
                          className={`flex items-start gap-2 p-2.5 rounded-lg border text-xs leading-relaxed transition-colors ${optStyle}`}
                        >
                          <span
                            className={`font-mono text-[11px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                              isRightAnswer || (isUserPick && isCorrect)
                                ? "bg-emerald-600 text-white"
                                : isUserPick && isPartial
                                  ? "bg-amber-500 text-white"
                                  : isUserPick
                                    ? "bg-rose-600 text-white"
                                    : "bg-slate-200 text-slate-800"
                            }`}
                          >
                            {optKey}
                          </span>
                          <span className="whitespace-pre-wrap flex-1">
                            {optText}
                          </span>
                          {badgeEl}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Student Note (Hero Subject Matter Highlight - Above Explanation) */}
                {ans?.note && ans.note.trim() && (
                  <div className="mt-3 rounded-xl bg-amber-50 border border-amber-300 p-3 text-xs text-slate-900 font-mono shadow-2xs flex items-start gap-2.5">
                    <FileText className="h-4 w-4 text-amber-700 mt-0.5 shrink-0" />
                    <div className="flex-1 leading-relaxed whitespace-pre-wrap">
                      <strong className="text-amber-900 font-semibold block text-[10px] uppercase tracking-wider mb-0.5">
                        Student Note
                      </strong>
                      {ans.note.trim()}
                    </div>
                  </div>
                )}

                {/* Collapsible Evaluator Feedback (Below Student Note, Markdown papers only) */}
                {ans?.evaluationComment && ans.evaluationComment.trim() && (
                  <div className="mt-3 rounded-xl bg-sky-50/70 overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedEvalMap((prev) => ({
                          ...prev,
                          [q.questionNo]: !(prev[q.questionNo] ?? true),
                        }))
                      }
                      aria-expanded={expandedEvalMap[q.questionNo] ?? true}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-sky-100/50 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Sparkles className="h-3.5 w-3.5 text-sky-600 shrink-0" />
                        <span className="text-[10px] font-bold uppercase tracking-wider text-sky-900">
                          Evaluator Feedback
                        </span>
                        {ans.evaluationSource && (
                          <span className="text-[9px] font-mono uppercase font-bold px-1.5 py-0.5 rounded bg-sky-100 text-sky-700 border border-sky-200">
                            {ans.evaluationSource}
                          </span>
                        )}
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 shrink-0">
                        <span>
                          {(expandedEvalMap[q.questionNo] ?? true)
                            ? "Hide"
                            : "Show"}
                        </span>
                        {(expandedEvalMap[q.questionNo] ?? true) ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </span>
                    </button>
                    {(expandedEvalMap[q.questionNo] ?? true) && (
                      <div className="px-3 pb-3 pt-1 border-t border-sky-200/60">
                        <HtmlExplanation
                          text={ans.evaluationComment.trim()}
                          className="text-sm text-slate-800 leading-relaxed"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Explanation Box (Below Student Note, Improvised Typography) */}
                {citation &&
                  /^https?:\/\//i.test(citation.url) &&
                  !explanationText?.includes(citation.url) && (
                    <aside className="mt-3 rounded-lg border border-slate-200 p-3 text-sm">
                      <a
                        href={citation.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-blue-700 hover:underline"
                      >
                        {citation.publisher} · {formatDateTime(citation.date)} —{" "}
                        {citation.title} ↗
                      </a>
                      <blockquote className="mt-1">
                        “{citation.evidence}”
                      </blockquote>
                      <p className="mt-1 text-slate-600">
                        {citation.relevance}
                      </p>
                    </aside>
                  )}
                {explanationText && (
                  <div className="mt-3">
                    <SolutionPanel
                      title="Solution"
                      action={
                        <button
                          type="button"
                          onClick={() =>
                            setOpenAiQuestionNo((prev) =>
                              prev === q.questionNo ? null : q.questionNo,
                            )
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11px] sm:text-xs font-semibold transition-colors shadow-sm whitespace-nowrap cursor-pointer ${
                            openAiQuestionNo === q.questionNo
                              ? "bg-indigo-800 text-white"
                              : "text-indigo-700 bg-white ring-1 ring-violet-200 hover:bg-indigo-50"
                          }`}
                          title="Ask quick follow-up questions right here"
                        >
                          <Sparkles className="h-3 w-3 flex-shrink-0" />
                          <span>
                            {openAiQuestionNo === q.questionNo
                              ? "Hide AI Doubt"
                              : "Discuss with AI"}
                          </span>
                        </button>
                      }
                    >
                      <HtmlExplanation
                        text={explanationText}
                        className="text-sm sm:text-[15px] text-slate-900"
                      />
                      {openAiQuestionNo === q.questionNo && (
                        <InlineQuestionAiChat
                          paperId={paper.id}
                          paperTitle={paper.title}
                          questionNo={q.questionNo}
                          questionText={q.text}
                          options={Object.entries(q.options || {}).map(
                            ([id, text]) => ({ id, text }),
                          )}
                          userAnswer={userSelected || ans?.selected || null}
                          correctAnswer={correctOpt || null}
                          explanation={explanationText}
                          studentNote={ans?.note}
                          onClose={() => setOpenAiQuestionNo(null)}
                        />
                      )}
                    </SolutionPanel>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Sticky Bottom Navigator - hovering and docked at bottom while card scrolls freely behind */}
      {viewMode === "single" && questions.length > 0 && (
        <div className="absolute bottom-0 inset-x-0 z-20 p-2.5 sm:p-3 bg-white/95 backdrop-blur-md border-t border-slate-200 flex items-center justify-between gap-2 shadow-lg">
          <button
            type="button"
            disabled={currentIndex <= 0}
            onClick={handlePrevQuestion}
            title="Previous Question (shortcut: J)"
            className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Previous</span>
            <span className="sm:hidden">Prev</span>
            <kbd className="hidden sm:inline-block ml-1 px-1.5 py-0.5 text-[10px] font-mono text-slate-500 bg-slate-100 rounded border border-slate-200 shadow-2xs">
              J
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => {
              setMarking(false);
              setIsPaletteOpen(true);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-bold hover:bg-indigo-100 transition-colors shadow-2xs cursor-pointer"
          >
            <Grid3X3 className="h-3.5 w-3.5" />
            <span>
              {currentIndex + 1} of {questions.length}
            </span>
          </button>

          <button
            type="button"
            disabled={currentIndex >= questions.length - 1}
            onClick={handleNextQuestion}
            title="Next Question (shortcut: K)"
            className="flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-indigo-600 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40 disabled:pointer-events-none transition-colors shadow-xs cursor-pointer"
          >
            <span className="hidden sm:inline">Next Question</span>
            <span className="sm:hidden">Next</span>
            <kbd className="hidden sm:inline-block ml-1 px-1.5 py-0.5 text-[10px] font-mono text-indigo-100 bg-indigo-700/90 rounded border border-indigo-500/60 shadow-2xs">
              K
            </kbd>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Visual Question Palette Drawer / Bottom Sheet */}
      {isPaletteOpen && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end lg:justify-center lg:items-center">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => setIsPaletteOpen(false)}
          />

          {/* Modal / Sheet Container */}
          <div className="relative z-10 flex max-h-[90dvh] pb-[env(safe-area-inset-bottom)] lg:max-h-[80vh] w-full lg:max-w-xl flex-col rounded-t-3xl lg:rounded-3xl bg-white shadow-2xl animate-in slide-in-from-bottom duration-200">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2">
                <Grid3X3 className="h-4 w-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  {marking
                    ? "Tap numbers to mark or undo"
                    : `Questions (${questions.length})`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsPaletteOpen(false)}
                className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Close palette"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Status Legend */}
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2 text-[11px] font-medium text-slate-600 shrink-0">
              <span className="inline-flex items-center gap-1 shrink-0">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
                Correct ({correctCount})
              </span>
              {partialCount > 0 && (
                <span className="inline-flex items-center gap-1 shrink-0">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                  Partial ({partialCount})
                </span>
              )}
              <span className="inline-flex items-center gap-1 shrink-0">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-600" />
                Mistakes ({wrongCount})
              </span>
              <span className="inline-flex items-center gap-1 shrink-0">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-400" />
                Skipped ({skippedCount})
              </span>
              {flaggedCount > 0 && (
                <span className="inline-flex items-center gap-1 shrink-0">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                  Flagged ({flaggedCount})
                </span>
              )}
            </div>

            {/* Question Grid */}
            <div className="overflow-y-auto p-4 max-h-[55vh]">
              <div className="grid grid-cols-5 xs:grid-cols-6 sm:grid-cols-8 gap-2">
                {questions.map((q) => {
                  const ans = answers[q.questionNo];
                  const isCur = activeQuestionNo === q.questionNo;
                  const isCloze = Object.keys(q.options || {}).length === 0;
                  const isAnswered = Boolean(ans?.selected?.trim());
                  const isPartial =
                    isAnswered && ans?.subjectiveAssessment === "partial";
                  const isCorrect =
                    isAnswered &&
                    (isCloze
                      ? ans?.subjectiveAssessment === "strong"
                      : !isPartial && ans?.isCorrect === true);
                  const isWrong =
                    isAnswered &&
                    (isCloze
                      ? ans?.subjectiveAssessment === "needs-work"
                      : !isPartial && ans?.isCorrect === false);
                  const isFlagged = Boolean(ans?.flagged);

                  let badgeColor =
                    "bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200";

                  if (isCorrect) {
                    badgeColor =
                      "bg-emerald-600 text-white border-emerald-600 font-bold shadow-xs";
                  } else if (isWrong) {
                    badgeColor =
                      "bg-rose-600 text-white border-rose-600 font-bold shadow-xs";
                  } else if (isPartial) {
                    badgeColor =
                      "bg-amber-500 text-white border-amber-500 font-bold shadow-xs";
                  } else if (isAnswered) {
                    badgeColor =
                      "bg-indigo-600 text-white border-indigo-600 font-bold";
                  }

                  if (isCur) {
                    badgeColor +=
                      " ring-2 ring-indigo-600 ring-offset-2 scale-105 font-black";
                  }

                  return (
                    <button
                      key={q.questionNo}
                      type="button"
                      onClick={() => {
                        if (marking && onToggleReviewed) {
                          onToggleReviewed(q.questionNo);
                          return;
                        }
                        onSelectQuestion?.(q.questionNo);
                        setIsPaletteOpen(false);
                      }}
                      aria-label={`Question ${q.questionNo}, ${ans?.reviewed ? "reviewed" : "not reviewed"}`}
                      aria-pressed={marking ? !!ans?.reviewed : undefined}
                      className={`relative flex h-11 items-center justify-center rounded-xl border text-xs transition-all ${badgeColor}`}
                    >
                      <span>{q.questionNo}</span>
                      {ans?.reviewed && (
                        <span
                          aria-hidden="true"
                          className="absolute -top-1 -left-1 grid h-5 w-5 place-items-center rounded-full bg-slate-900 text-white ring-1 ring-white"
                        >
                          ✓
                        </span>
                      )}
                      {isFlagged && (
                        <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-amber-400 ring-1 ring-white" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 bg-slate-50 rounded-b-3xl">
              {onToggleReviewed && (
                <button
                  type="button"
                  className="min-h-11 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 aria-pressed:bg-indigo-600 aria-pressed:text-white"
                  aria-pressed={marking}
                  onClick={() => setMarking(!marking)}
                >
                  {marking ? "Done marking" : "Mark reviewed"}
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsPaletteOpen(false)}
                className="rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-indigo-700"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
