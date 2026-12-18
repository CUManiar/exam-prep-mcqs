"use client";

import { SolutionPanel } from "./SolutionPanel";

import { useState, useEffect } from "react";
import {
  QuestionAnswer,
  ParsedQuestion,
  SubjectiveAssessment,
} from "../../lib/types";
import {
  CheckCircle2,
  XCircle,
  FileText,
  Clock,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  Sparkles,
  Check,
  X,
} from "lucide-react";
import { isSubjectiveQuestionAttempted } from "../../lib/subjective";
import { SubjectiveAssessmentWidget } from "./SubjectiveAssessmentWidget";
import { HtmlExplanation } from "../HtmlExplanation";

interface QuestionPaletteProps {
  questions: QuestionAnswer[];
  activeQuestionNo: number;
  onSelectQuestion: (qNo: number) => void;
  isAssessmentQuestion: (qNo: number) => boolean;
  isClozeQuestion?: (qNo: number) => boolean;
  isMarkdownPaper?: boolean;
  markdownQuestions?: ParsedQuestion[];
  onSaveQuestionNote?: (qNo: number, note: string) => void;
  onToggleReviewed?: (qNo: number) => void;
  onSaveEvaluationComment?: (qNo: number, comment: string) => void;
  onSetSubjectiveAssessment?: (
    qNo: number,
    assessment: SubjectiveAssessment,
    marks?: number,
  ) => void;
  onSetSubjectiveMaxMarks?: (qNo: number, maxMarks?: number) => void;
  onNavigatePrev?: () => void;
  onNavigateNext?: () => void;
  onJumpToNextMistake?: () => void;
  onJumpToNextSkipped?: () => void;
  hasNextMistake?: boolean;
  hasNextSkipped?: boolean;
  canNavigatePrev?: boolean;
  canNavigateNext?: boolean;
  incorrectMarksPerQ?: number;
  getFullMarks?: (qNo: number) => number;
  filteredQuestionNos?: Set<number>;
  hasActiveFilters?: boolean;
  filterTab?: string;
  isSubjective?: boolean;
  hasSubmissionFile?: boolean;
}

export function QuestionPalette({
  questions,
  activeQuestionNo,
  onSelectQuestion,
  isAssessmentQuestion,
  isClozeQuestion,
  isMarkdownPaper = false,
  markdownQuestions = [],
  onSaveQuestionNote,
  onToggleReviewed,
  onSaveEvaluationComment,
  onSetSubjectiveAssessment,
  onSetSubjectiveMaxMarks,
  onNavigatePrev,
  onNavigateNext,
  onJumpToNextMistake,
  onJumpToNextSkipped,
  hasNextMistake,
  hasNextSkipped,
  canNavigatePrev,
  canNavigateNext,
  incorrectMarksPerQ = 0.667,
  getFullMarks,
  filteredQuestionNos,
  hasActiveFilters,
  filterTab,
  isSubjective = false,
  hasSubmissionFile = false,
}: QuestionPaletteProps) {
  // Collapsed by default until expanded by click
  const [expandedQNo, setExpandedQNo] = useState<number | null>(null);
  const [editingQNo, setEditingQNo] = useState<number | null>(null);
  const [noteDraft, setNoteDraft] = useState<string>("");

  // Sync expandedQNo when activeQuestionNo is explicitly navigated (e.g. Next Mistake)
  useEffect(() => {
    if (expandedQNo !== null) {
      setExpandedQNo(activeQuestionNo);
    }
  }, [activeQuestionNo]);

  const handleChipClick = (qNo: number) => {
    if (expandedQNo === qNo) {
      // Toggle collapse if already open
      setExpandedQNo(null);
    } else {
      // Expand clicked question details
      setExpandedQNo(qNo);
      onSelectQuestion(qNo);
    }
  };

  const expandedQuestion =
    expandedQNo !== null
      ? questions.find((q) => q.questionNo === expandedQNo)
      : null;
  const isEvaluable = expandedQuestion
    ? isAssessmentQuestion(expandedQuestion.questionNo)
    : false;
  const isCloze =
    expandedQuestion && isClozeQuestion
      ? isClozeQuestion(expandedQuestion.questionNo)
      : false;

  const expandedIsAnswered = isSubjective
    ? isSubjectiveQuestionAttempted(expandedQuestion, hasSubmissionFile)
    : isCloze
      ? Boolean(
          expandedQuestion?.selected?.trim() &&
          expandedQuestion?.selected !== "attempted",
        )
      : isEvaluable
        ? expandedQuestion?.selected === "attempted" ||
          Boolean(expandedQuestion?.selected?.trim())
        : expandedQuestion?.selected !== null &&
          expandedQuestion?.selected !== undefined;

  const expandedIsPartial = Boolean(
    expandedQuestion &&
    (expandedQuestion.subjectiveAssessment === "partial" ||
      (!isEvaluable &&
        expandedQuestion.isCorrect === null &&
        expandedQuestion.subjectiveMarks !== undefined &&
        expandedQuestion.subjectiveMarks > 0)),
  );

  const expandedIsCorrect = expandedQuestion
    ? isEvaluable
      ? expandedQuestion.subjectiveAssessment === "strong"
      : Boolean(
          expandedQuestion.selected &&
          !expandedIsPartial &&
          (expandedQuestion.isCorrect === true ||
            expandedQuestion.subjectiveAssessment === "strong"),
        )
    : false;

  const expandedIsWrong = expandedQuestion
    ? isEvaluable
      ? expandedQuestion.subjectiveAssessment === "needs-work"
      : Boolean(
          expandedQuestion.selected &&
          !expandedIsPartial &&
          !expandedIsCorrect &&
          (expandedQuestion.isCorrect === false ||
            expandedQuestion.subjectiveAssessment === "needs-work"),
        )
    : false;

  const expandedIsPending = Boolean(
    expandedQuestion &&
    isEvaluable &&
    expandedIsAnswered &&
    !expandedQuestion.subjectiveAssessment,
  );

  const parsedQ = expandedQuestion
    ? markdownQuestions.find(
        (mq) => mq.questionNo === expandedQuestion.questionNo,
      )
    : null;

  const rawCandidate = (expandedQuestion?.selected || "").trim();
  const rawKey = (
    parsedQ?.answer ||
    expandedQuestion?.correctAnswer ||
    ""
  ).trim();

  // Test if candidate/key is a standard single letter MCQ (A, B, C, D)
  const candidateLetterMatch = rawCandidate
    .replace(/[\(\)\[\]\.\s]/g, "")
    .toUpperCase();
  const isCandidateSingleLetter = /^[A-D]$/.test(candidateLetterMatch);

  const keyLetterMatch = rawKey.replace(/[\(\)\[\]\.\s]/g, "").toUpperCase();
  const isKeySingleLetter = /^[A-D]$/.test(keyLetterMatch);

  const explanationText = parsedQ?.explanation || expandedQuestion?.explanation;

  const expandedIsRegraded = Boolean(
    expandedQuestion &&
    !isEvaluable &&
    (expandedQuestion.subjectiveAssessment !== undefined ||
      expandedQuestion.subjectiveMarks !== undefined ||
      (expandedIsAnswered &&
        isKeySingleLetter &&
        expandedQuestion.isCorrect !== null &&
        expandedQuestion.isCorrect !== undefined &&
        expandedQuestion.isCorrect !==
          (candidateLetterMatch === keyLetterMatch))),
  );

  const fullMarks =
    expandedQuestion && getFullMarks
      ? getFullMarks(expandedQuestion.questionNo)
      : 2.0;

  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white p-3 sm:p-3.5 shadow-2xs space-y-2.5">
      {/* Header: Title + Status Dots Legend */}
      <div className="flex items-center justify-between gap-1 flex-wrap pb-1.5 border-b border-slate-100">
        <div className="flex items-center gap-1.5">
          <span className="font-bold text-slate-700 uppercase tracking-wider text-[11px]">
            Question Palette ({questions.length})
          </span>
          {(hasActiveFilters || (filterTab && filterTab !== "all")) &&
            filteredQuestionNos && (
              <span className="text-[10px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded-md">
                Match count: {filteredQuestionNos.size}
              </span>
            )}
        </div>
        <div className="flex items-center gap-2 text-[10px] text-slate-500 font-medium shrink-0 flex-wrap">
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {isSubjective ? "Strong" : "Correct"}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
            {isSubjective ? "Needs Work" : "Wrong"}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            Partial
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
            Pending
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-violet-500" />
            Skip
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-900 text-white inline-flex items-center justify-center">
              <Check className="h-1.5 w-1.5 stroke-[3]" />
            </span>
            Reviewed ({questions.filter((q) => q.reviewed).length})
          </span>
        </div>
      </div>

      {/* Palette Chips Grid */}
      <div className="flex flex-wrap gap-1.5 pt-0.5">
        {questions.map((q) => {
          const isSelected = q.questionNo === activeQuestionNo;
          const isCurrentExpanded = q.questionNo === expandedQNo;
          const isFilteredOut =
            (hasActiveFilters || (filterTab && filterTab !== "all")) &&
            filteredQuestionNos &&
            !filteredQuestionNos.has(q.questionNo);
          const qIsEvaluable = isAssessmentQuestion(q.questionNo);
          const qIsCloze = isClozeQuestion
            ? isClozeQuestion(q.questionNo)
            : false;
          const qIsAnswered = isSubjective
            ? isSubjectiveQuestionAttempted(q, hasSubmissionFile)
            : qIsCloze
              ? Boolean(q.selected?.trim() && q.selected !== "attempted")
              : qIsEvaluable
                ? q.selected === "attempted" || Boolean(q.selected?.trim())
                : q.selected !== null && q.selected !== undefined;

          const isPartial =
            q.subjectiveAssessment === "partial" ||
            (!qIsEvaluable &&
              q.isCorrect === null &&
              q.subjectiveMarks !== undefined &&
              q.subjectiveMarks > 0);
          const isCorrect = qIsEvaluable
            ? q.subjectiveAssessment === "strong"
            : Boolean(
                q.selected &&
                !isPartial &&
                (q.isCorrect === true || q.subjectiveAssessment === "strong"),
              );
          const isWrong = qIsEvaluable
            ? q.subjectiveAssessment === "needs-work"
            : Boolean(
                q.selected &&
                !isPartial &&
                !isCorrect &&
                (q.isCorrect === false ||
                  q.subjectiveAssessment === "needs-work"),
              );
          const isPending =
            qIsEvaluable && qIsAnswered && !q.subjectiveAssessment;
          const isSkipped = !qIsAnswered && !q.subjectiveAssessment;

          let badgeColor =
            "bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200";
          if (isCorrect) {
            badgeColor =
              "bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100";
          } else if (isWrong) {
            badgeColor =
              "bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100";
          } else if (isPartial) {
            badgeColor =
              "bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100";
          } else if (isPending) {
            badgeColor =
              "bg-indigo-50 text-indigo-700 border-indigo-300 hover:bg-indigo-100";
          } else if (isSkipped) {
            badgeColor =
              "bg-violet-50 text-violet-700 border-violet-300 border-dashed hover:bg-violet-100";
          }

          return (
            <button
              key={q.questionNo}
              type="button"
              onClick={() => handleChipClick(q.questionNo)}
              className={`relative h-7 w-7 rounded-lg border text-xs font-mono font-bold transition-all flex items-center justify-center cursor-pointer ${badgeColor} ${
                isFilteredOut
                  ? "opacity-30 hover:opacity-90 grayscale hover:grayscale-0"
                  : ""
              } ${
                isCurrentExpanded
                  ? "ring-2 ring-indigo-600 ring-offset-1 font-black shadow-xs z-10 scale-105"
                  : isSelected
                    ? "ring-2 ring-slate-400 font-black"
                    : q.reviewed
                      ? "ring-2 ring-slate-800/75 ring-offset-1"
                      : ""
              }`}
              title={`Question ${q.questionNo}${q.reviewed ? " (Reviewed)" : ""} - Click to ${isCurrentExpanded ? "collapse" : "view details"}`}
            >
              <span>{q.questionNo}</span>
              {q.reviewed && (
                <span
                  className="absolute -top-1.5 -left-1.5 h-3.5 w-3.5 rounded-full bg-slate-900 text-white flex items-center justify-center ring-1 ring-white shadow-2xs"
                  title="Reviewed"
                >
                  <Check className="h-2.5 w-2.5 stroke-[3]" />
                </span>
              )}
              {q.flagged && (
                <span className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-amber-500 ring-1 ring-white" />
              )}
              {q.evaluationComment && (
                <span
                  className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-indigo-600 ring-1 ring-white"
                  title="Evaluator feedback attached"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Always-visible Active Question Reviewed Quick Action */}
      {onToggleReviewed && (
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
          {(() => {
            const activeQ = questions.find(
              (q) => q.questionNo === activeQuestionNo,
            );
            const isActiveReviewed = Boolean(activeQ?.reviewed);
            return (
              <>
                <span className="text-[11px] font-mono font-bold text-slate-600">
                  Active: Q{activeQuestionNo}
                </span>
                <button
                  type="button"
                  onClick={() => onToggleReviewed(activeQuestionNo)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                    isActiveReviewed
                      ? "border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:border-teal-300 hover:bg-teal-50/60 hover:text-teal-800"
                  }`}
                  title="Toggle reviewed status (Shortcut: R)"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{isActiveReviewed ? "Reviewed" : "Mark Reviewed"}</span>
                  <kbd className="ml-0.5 rounded bg-white/80 border border-slate-200 px-1 text-[9px] font-mono text-slate-500">
                    R
                  </kbd>
                </button>
              </>
            );
          })()}
        </div>
      )}

      {/* Accordion Expansion Block (Opens on click, collapsed until expanded) */}
      {expandedQuestion && (
        <div className="mt-2.5 pt-2.5 border-t border-slate-200/90 space-y-3 animate-in fade-in duration-150">
          {/* Header Row: Q.No, Status pill, Confidence, Time, Collapse Button */}
          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <div className="flex items-center gap-1.5">
              <span className="font-mono font-black text-sm text-slate-900">
                Q{expandedQuestion.questionNo}
              </span>

              {/* Status Badge */}
              {expandedIsCorrect ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                  <CheckCircle2 className="h-3 w-3 text-emerald-600 shrink-0" />
                  <span>
                    {isSubjective ? "Strong" : "Correct"} (+
                    {(expandedQuestion.subjectiveMarks ?? fullMarks).toFixed(2)}
                    )
                  </span>
                </span>
              ) : expandedIsWrong ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-800 border border-rose-200">
                  {!isSubjective && (
                    <XCircle className="h-3 w-3 text-rose-600 shrink-0" />
                  )}
                  <span>
                    {isSubjective ? "Needs Work" : "Wrong"} (
                    {expandedQuestion.subjectiveMarks !== undefined
                      ? expandedQuestion.subjectiveMarks > 0
                        ? `+${expandedQuestion.subjectiveMarks.toFixed(2)}`
                        : expandedQuestion.subjectiveMarks.toFixed(2)
                      : isSubjective
                        ? "0.00"
                        : `-${incorrectMarksPerQ.toFixed(2)}`}
                    )
                  </span>
                </span>
              ) : expandedIsPartial ? (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                  Partial (+
                  {(
                    expandedQuestion.subjectiveMarks ?? fullMarks * 0.5
                  ).toFixed(2)}{" "}
                  pts)
                </span>
              ) : expandedIsPending ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 animate-pulse">
                  <Sparkles className="h-3 w-3 text-indigo-600 shrink-0" />
                  <span>Pending Evaluation</span>
                </span>
              ) : (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-violet-50 text-violet-700 border border-violet-200">
                  Skipped · 0 pts
                </span>
              )}

              {expandedIsRegraded && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                  Regraded
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 text-xs">
              {onToggleReviewed && (
                <button
                  type="button"
                  onClick={() => onToggleReviewed(expandedQuestion.questionNo)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                    expandedQuestion.reviewed
                      ? "border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100"
                      : "border-slate-200 bg-white text-slate-600 hover:border-teal-300 hover:text-teal-700"
                  }`}
                  title={
                    expandedQuestion.reviewed
                      ? "Marked as reviewed (click to undo)"
                      : "Mark this question as reviewed"
                  }
                >
                  <Check className="h-3 w-3" />
                  <span>
                    {expandedQuestion.reviewed ? "Reviewed" : "Mark Reviewed"}
                  </span>
                </button>
              )}
              <span className="font-mono text-xs text-slate-500 flex items-center gap-0.5">
                <Clock className="h-3 w-3 text-slate-400" />
                {expandedQuestion.timeSpentSeconds || 0}s
              </span>
              <button
                type="button"
                onClick={() => setExpandedQNo(null)}
                className="h-6 w-6 rounded-md hover:bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                title="Collapse details"
              >
                <ChevronUp className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* 3-Tier Topic Hierarchy & Word Limit Badge */}
          {(parsedQ?.subject ||
            expandedQuestion.subject ||
            parsedQ?.chapter ||
            expandedQuestion.chapter ||
            parsedQ?.topic ||
            expandedQuestion.topic ||
            parsedQ?.wordLimit ||
            parsedQ?.maxMarks ||
            expandedQuestion.customMaxMarks) && (
            <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-500">
              {(parsedQ?.subject || expandedQuestion.subject) && (
                <span className="inline-flex items-center rounded bg-indigo-50 border border-indigo-200/80 px-1.5 py-0.5 font-semibold text-indigo-700">
                  {parsedQ?.subject || expandedQuestion.subject}
                </span>
              )}
              {(parsedQ?.chapter || expandedQuestion.chapter) && (
                <>
                  <span className="text-slate-400">›</span>
                  <span className="inline-flex items-center rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 text-slate-700 font-medium">
                    {parsedQ?.chapter || expandedQuestion.chapter}
                  </span>
                </>
              )}
              {(parsedQ?.topic || expandedQuestion.topic) && (
                <>
                  <span className="text-slate-400">›</span>
                  <span className="inline-flex items-center rounded bg-slate-50 border border-slate-200 px-1.5 py-0.5 text-slate-600">
                    {parsedQ?.topic || expandedQuestion.topic}
                  </span>
                </>
              )}
              {(parsedQ?.maxMarks ||
                expandedQuestion.customMaxMarks ||
                parsedQ?.wordLimit) && (
                <div className="ml-auto flex items-center gap-1">
                  {(expandedQuestion.customMaxMarks || parsedQ?.maxMarks) && (
                    <span className="inline-flex items-center gap-1 rounded bg-violet-50 border border-violet-200 px-1.5 py-0.5 font-mono font-semibold text-violet-800">
                      {expandedQuestion.customMaxMarks ?? parsedQ?.maxMarks}M
                    </span>
                  )}
                  {parsedQ?.wordLimit && (
                    <span className="inline-flex items-center gap-1 rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 font-mono font-semibold text-amber-800">
                      <FileText className="h-2.5 w-2.5 text-amber-600" />
                      {parsedQ.wordLimit} words
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Answer Comparison Strip: responsive column on narrow, row on wider */}
          <div className="flex flex-col sm:flex-row gap-2 text-xs">
            {/* Candidate Pick */}
            <div
              className={`flex-1 min-w-0 p-2.5 rounded-xl border flex items-center justify-between gap-2 overflow-hidden transition-all ${
                expandedIsCorrect
                  ? "bg-emerald-50/70 border-emerald-200 text-emerald-950"
                  : expandedIsWrong
                    ? "bg-rose-50/70 border-rose-200 text-rose-950"
                    : expandedIsPartial
                      ? "bg-amber-50/70 border-amber-200 text-amber-950"
                      : expandedIsPending
                        ? "bg-indigo-50/70 border-indigo-200 text-indigo-950"
                        : "bg-slate-50 border-slate-200 text-slate-700"
              }`}
            >
              <div className="flex flex-col min-w-0 overflow-hidden flex-1">
                <span className="text-[9px] uppercase font-bold text-slate-500 tracking-wider">
                  Your Answer{" "}
                  {isEvaluable && expandedQuestion.subjectiveAssessment
                    ? `(${expandedQuestion.subjectiveAssessment})`
                    : isEvaluable && expandedIsAnswered
                      ? "(Awaiting Grade)"
                      : expandedIsRegraded
                        ? "(Regraded)"
                        : ""}
                </span>
                {isCandidateSingleLetter ? (
                  <span className="font-mono text-xs font-black truncate mt-0.5">
                    Option {candidateLetterMatch}
                  </span>
                ) : rawCandidate ? (
                  <p className="text-xs font-medium text-slate-900 mt-0.5 break-words line-clamp-3 leading-tight select-text">
                    {rawCandidate}
                  </p>
                ) : (
                  <span className="text-xs font-medium text-slate-400 mt-0.5 italic">
                    Unattempted
                  </span>
                )}
              </div>

              <span
                className={`h-6 w-6 rounded-lg flex items-center justify-center font-mono font-black text-xs shrink-0 border ${
                  expandedIsCorrect
                    ? "bg-emerald-600 text-white border-emerald-700"
                    : expandedIsWrong
                      ? "bg-rose-600 text-white border-rose-700"
                      : expandedIsPartial
                        ? "bg-amber-500 text-white border-amber-600"
                        : expandedIsPending
                          ? "bg-indigo-600 text-white border-indigo-700"
                          : "bg-slate-200 text-slate-500 border-slate-300"
                }`}
              >
                {isCandidateSingleLetter ? (
                  candidateLetterMatch
                ) : expandedIsCorrect ? (
                  <Check className="h-3.5 w-3.5 text-white" />
                ) : expandedIsWrong ? (
                  <X className="h-3.5 w-3.5 text-white" />
                ) : expandedIsPartial ? (
                  "½"
                ) : expandedIsPending ? (
                  <Sparkles className="h-3.5 w-3.5 text-white" />
                ) : (
                  "—"
                )}
              </span>
            </div>

            {/* Official Key */}
            <div className="flex-1 min-w-0 p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 text-emerald-950 flex items-center justify-between gap-2 overflow-hidden">
              <div className="flex flex-col min-w-0 overflow-hidden flex-1">
                <span className="text-[9px] uppercase font-bold text-emerald-800 tracking-wider">
                  Official Key
                </span>
                {isKeySingleLetter ? (
                  <span className="font-mono text-xs font-black truncate mt-0.5 text-emerald-900">
                    Option {keyLetterMatch}
                  </span>
                ) : rawKey ? (
                  <p className="text-xs font-medium text-emerald-900 mt-0.5 break-words line-clamp-3 leading-tight select-text">
                    {rawKey}
                  </p>
                ) : (
                  <span className="text-xs font-medium text-emerald-800 mt-0.5">
                    Refer below
                  </span>
                )}
              </div>
              <span className="h-6 w-6 rounded-lg flex items-center justify-center font-mono font-black text-xs shrink-0 bg-emerald-600 text-white border border-emerald-700">
                {isKeySingleLetter ? (
                  keyLetterMatch
                ) : (
                  <Check className="h-3.5 w-3.5 text-white" />
                )}
              </span>
            </div>
          </div>

          {/* Cloze / Subjective Response Self-Evaluation Marking System */}
          {isEvaluable &&
            onSetSubjectiveAssessment &&
            (() => {
              const paletteExplicitMax = isSubjective
                ? expandedQuestion.customMaxMarks &&
                  expandedQuestion.customMaxMarks > 0
                  ? expandedQuestion.customMaxMarks
                  : parsedQ?.maxMarks && parsedQ.maxMarks > 0
                    ? parsedQ.maxMarks
                    : undefined
                : undefined;
              return (
                <div className="space-y-2">
                  {isSubjective && onSetSubjectiveMaxMarks && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]">
                      <label className="inline-flex items-center gap-1.5 font-semibold text-slate-600">
                        <span>Max marks:</span>
                        <input
                          type="number"
                          min={0.25}
                          max={250}
                          step="0.5"
                          aria-label={`Max marks for Question ${expandedQuestion.questionNo}`}
                          placeholder={String(Number(fullMarks.toFixed(2)))}
                          value={paletteExplicitMax ?? ""}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            if (!raw) {
                              onSetSubjectiveMaxMarks(
                                expandedQuestion.questionNo,
                                undefined,
                              );
                              return;
                            }
                            const num = Number(raw);
                            if (Number.isFinite(num) && num > 0) {
                              onSetSubjectiveMaxMarks(
                                expandedQuestion.questionNo,
                                num,
                              );
                            }
                          }}
                          className="w-14 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-center font-mono text-xs font-bold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                        />
                        <span className="text-slate-400">pts</span>
                      </label>
                      <span className="font-mono text-xs font-bold text-slate-800">
                        {expandedQuestion.subjectiveMarks ?? 0}
                        {paletteExplicitMax !== undefined
                          ? ` / ${paletteExplicitMax} pts`
                          : " pts"}
                      </span>
                    </div>
                  )}
                  <SubjectiveAssessmentWidget
                    value={expandedQuestion.subjectiveAssessment}
                    isAnswered={expandedIsAnswered}
                    isSubjective={isSubjective}
                    partialMarks={expandedQuestion.subjectiveMarks}
                    maxPartialMarks={fullMarks}
                    explicitMaxMarks={paletteExplicitMax}
                    penaltyMarks={isCloze ? incorrectMarksPerQ : 0}
                    compact={true}
                    onChange={(assessment) =>
                      onSetSubjectiveAssessment(
                        expandedQuestion.questionNo,
                        assessment,
                      )
                    }
                    onPartialMarksChange={(marks) =>
                      onSetSubjectiveAssessment(
                        expandedQuestion.questionNo,
                        isSubjective &&
                          expandedQuestion.subjectiveAssessment === "needs-work"
                          ? "needs-work"
                          : "partial",
                        marks,
                      )
                    }
                  />
                </div>
              );
            })()}

          {/* Official Solution & Explanation: Shown only for PDF papers; in Markdown papers, solutions are already displayed in the main review center */}
          {!isMarkdownPaper &&
            (explanationText ? (
              <SolutionPanel title="Official Solution" compact>
                <HtmlExplanation
                  text={explanationText}
                  className="text-xs text-slate-800"
                />
              </SolutionPanel>
            ) : (
              <div className="text-[11px] text-slate-400 italic">
                No explanation recorded for this question.
              </div>
            ))}

          {/* Student Scratchpad Note & Evaluator Feedback: Shown only for PDF papers; in Markdown papers, both are displayed in the main review center */}
          {!isMarkdownPaper && (
            <>
              {/* Student Scratchpad Note */}
              {expandedQuestion.note && expandedQuestion.note.trim() ? (
                <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3 shadow-2xs space-y-1 overflow-hidden">
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-amber-900">
                    <span className="flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                      Student Note
                    </span>
                    {onSaveQuestionNote && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingQNo(expandedQuestion.questionNo);
                          setNoteDraft(expandedQuestion.note || "");
                        }}
                        className="text-[10px] font-semibold text-amber-900 bg-amber-100 hover:bg-amber-200 px-2 py-0.5 rounded cursor-pointer transition-colors"
                      >
                        Edit
                      </button>
                    )}
                  </div>
                  {editingQNo === expandedQuestion.questionNo ? (
                    <div className="space-y-1.5 pt-1">
                      <textarea
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        rows={2}
                        className="w-full rounded-lg border border-amber-300 bg-white p-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-200"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingQNo(null)}
                          className="px-2 py-0.5 text-xs text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onSaveQuestionNote?.(
                              expandedQuestion.questionNo,
                              noteDraft,
                            );
                            setEditingQNo(null);
                          }}
                          className="px-2.5 py-0.5 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded shadow-2xs cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs font-mono text-slate-900 leading-relaxed whitespace-pre-wrap break-words">
                      {expandedQuestion.note}
                    </div>
                  )}
                </div>
              ) : onSaveQuestionNote ? (
                editingQNo === expandedQuestion.questionNo ? (
                  <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3 space-y-1.5 shadow-2xs">
                    <textarea
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="Add formula, elimination logic or mistake note..."
                      rows={2}
                      className="w-full rounded-lg border border-amber-300 bg-white p-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-200"
                    />
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingQNo(null)}
                        className="px-2 py-0.5 text-xs text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onSaveQuestionNote?.(
                            expandedQuestion.questionNo,
                            noteDraft,
                          );
                          setEditingQNo(null);
                        }}
                        className="px-2.5 py-0.5 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded shadow-2xs cursor-pointer"
                      >
                        Save Note
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingQNo(expandedQuestion.questionNo);
                      setNoteDraft("");
                    }}
                    className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-amber-800 transition-colors font-medium cursor-pointer"
                  >
                    <FileText className="h-3 w-3 text-slate-400" />
                    <span>+ Add note for Q{expandedQuestion.questionNo}</span>
                  </button>
                )
              ) : null}

              {/* Evaluator / AI Attempt Feedback */}
              {expandedQuestion.evaluationComment &&
                expandedQuestion.evaluationComment.trim() && (
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/80 p-2.5 shadow-2xs space-y-1">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-indigo-950">
                      <Sparkles className="h-3 w-3 text-indigo-600 shrink-0" />
                      <span>Evaluator Feedback</span>
                      {expandedQuestion.evaluationSource && (
                        <span className="text-[8px] uppercase px-1 py-0.2 rounded font-mono font-semibold bg-indigo-100 text-indigo-700">
                          {expandedQuestion.evaluationSource === "mcp"
                            ? "MCP"
                            : expandedQuestion.evaluationSource === "ai"
                              ? "AI"
                              : "Examiner"}
                        </span>
                      )}
                    </div>
                    <HtmlExplanation
                      text={expandedQuestion.evaluationComment}
                      className="text-xs text-slate-800 leading-relaxed"
                    />
                  </div>
                )}
            </>
          )}

          {/* Card Navigation Footer */}
          <div className="pt-2.5 border-t border-slate-200 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              {/* Prev Button */}
              <button
                type="button"
                disabled={!canNavigatePrev}
                onClick={onNavigatePrev}
                title="Previous Question (shortcut: J)"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold disabled:opacity-30 disabled:pointer-events-none transition-all shadow-2xs cursor-pointer shrink-0"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Previous</span>
                <kbd className="hidden sm:inline-block ml-1 px-1 py-0.2 text-[9px] font-mono text-slate-400 bg-slate-100 rounded border border-slate-200">
                  J
                </kbd>
              </button>

              {/* Next Button */}
              <button
                type="button"
                disabled={!canNavigateNext}
                onClick={onNavigateNext}
                title="Next Question (shortcut: K)"
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-30 disabled:pointer-events-none transition-all shadow-2xs cursor-pointer shrink-0"
              >
                <span>Next</span>
                <kbd className="hidden sm:inline-block ml-1 px-1 py-0.2 text-[9px] font-mono text-slate-300 bg-slate-800 rounded border border-slate-700">
                  K
                </kbd>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Quick Jump Buttons: Next Mistake & Next Skipped */}
            {((hasNextMistake && onJumpToNextMistake) ||
              (hasNextSkipped && onJumpToNextSkipped)) && (
              <div className="flex items-center justify-center gap-1.5 flex-wrap">
                {hasNextMistake && onJumpToNextMistake && (
                  <button
                    type="button"
                    onClick={onJumpToNextMistake}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold transition-all shadow-2xs cursor-pointer"
                    title="Fast forward to next incorrect question"
                  >
                    <span>Next Mistake</span>
                    <ArrowRight className="h-3.5 w-3.5 text-rose-600" />
                  </button>
                )}

                {hasNextSkipped && onJumpToNextSkipped && (
                  <button
                    type="button"
                    onClick={onJumpToNextSkipped}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all shadow-2xs cursor-pointer"
                    title="Fast forward to next unattempted / skipped question"
                  >
                    <span>Next Skipped</span>
                    <ArrowRight className="h-3.5 w-3.5 text-slate-500" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
