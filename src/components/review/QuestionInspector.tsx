"use client";

import { SolutionPanel } from "./SolutionPanel";
import { signedMarks } from "../../lib/markDisplay";

import { useState, useEffect } from "react";
import {
  QuestionAnswer,
  ParsedQuestion,
  SubjectiveAssessment,
} from "../../lib/types";
import {
  getSubjectiveQuestionScoredMarks,
  isSubjectiveQuestionAttempted,
} from "../../lib/subjective";
import { MatchingItemsTable } from "../MatchingItemsTable";
import { extractInlineMatchingLists } from "../../lib/markdownPaperParser";
import { SubjectiveAssessmentWidget } from "./SubjectiveAssessmentWidget";
import {
  CheckCircle2,
  XCircle,
  Clock,
  FileText,
  Edit3,
  Check,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Bookmark,
  ArrowRight,
  Eye,
  History,
  Sparkles,
  MessageSquare,
  Loader2,
  AlertCircle,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { HtmlExplanation } from "../HtmlExplanation";

interface QuestionInspectorProps {
  question: QuestionAnswer;
  parsedQuestion?: ParsedQuestion;
  totalQuestions: number;
  isAssessmentQuestion: (qNo: number) => boolean;
  isClozeQuestion: (qNo: number) => boolean;
  getFullMarks: (qNo: number) => number;
  incorrectMarksPerQ: number;
  onSaveQuestionNote: (qNo: number, note: string) => void;
  onToggleReviewed?: (qNo: number) => void;
  onSaveEvaluationComment?: (qNo: number, comment: string) => void;
  onSetSubjectiveAssessment: (
    qNo: number,
    assessment: SubjectiveAssessment,
    marks?: number,
  ) => void;
  onNavigatePrev: () => void;
  onNavigateNext: () => void;
  onJumpToNextMistake?: () => void;
  onJumpToNextSkipped?: () => void;
  hasNextMistake?: boolean;
  hasNextSkipped?: boolean;
  canPreviewPaper?: boolean;
  showPaperSplit?: boolean;
  onTogglePaperSplit?: () => void;
  solutionExpandSignal?: { open: boolean; seq: number } | null;
  isSubjective?: boolean;
  hasSubmissionFile?: boolean;
}

export function QuestionInspector({
  question,
  parsedQuestion,
  totalQuestions,
  isAssessmentQuestion,
  isClozeQuestion,
  getFullMarks,
  incorrectMarksPerQ,
  onSaveQuestionNote,
  onToggleReviewed,
  onSaveEvaluationComment,
  onSetSubjectiveAssessment,
  onNavigatePrev,
  onNavigateNext,
  onJumpToNextMistake,
  onJumpToNextSkipped,
  hasNextMistake,
  hasNextSkipped,
  canPreviewPaper,
  showPaperSplit,
  onTogglePaperSplit,
  solutionExpandSignal,
  isSubjective = false,
  hasSubmissionFile = false,
}: QuestionInspectorProps) {
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [noteText, setNoteText] = useState(question.note || "");

  const [isEditingEvalComment, setIsEditingEvalComment] = useState(false);
  const [evalCommentText, setEvalCommentText] = useState(
    question.evaluationComment || "",
  );
  const [isGeneratingEval, setIsGeneratingEval] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [isExplanationExpanded, setIsExplanationExpanded] = useState(false);

  useEffect(() => {
    setNoteText(question.note || "");
    setIsEditingNote(false);
    setEvalCommentText(question.evaluationComment || "");
    setIsEditingEvalComment(false);
    setEvalError(null);
    setIsExplanationExpanded(false);
  }, [question.questionNo, question.note, question.evaluationComment]);

  useEffect(() => {
    if (!solutionExpandSignal) return;
    setIsExplanationExpanded(solutionExpandSignal.open);
  }, [solutionExpandSignal]);

  const qNo = question.questionNo;
  const isEvaluable = isAssessmentQuestion(qNo);
  const isCloze = isClozeQuestion(qNo);
  const subjectiveAssessment = question.subjectiveAssessment;
  const isAnswered = isSubjective
    ? isSubjectiveQuestionAttempted(question, hasSubmissionFile)
    : isCloze
      ? Boolean(question.selected?.trim() && question.selected !== "attempted")
      : question.selected !== null && question.selected !== undefined;

  const hasMcqOptions = Boolean(
    !isSubjective &&
    !isCloze &&
    ((parsedQuestion?.options &&
      Object.keys(parsedQuestion.options).length > 0) ||
      (question.options && Object.keys(question.options).length > 0)),
  );
  const isPartial =
    !hasMcqOptions &&
    (subjectiveAssessment === "partial" ||
      (!isEvaluable &&
        question.isCorrect === null &&
        question.subjectiveMarks !== undefined &&
        question.subjectiveMarks > 0));
  const isCorrect = isEvaluable
    ? subjectiveAssessment === "strong"
    : Boolean(
        question.selected &&
        !isPartial &&
        (question.isCorrect === true || subjectiveAssessment === "strong"),
      );
  const isWrong = isEvaluable
    ? subjectiveAssessment === "needs-work"
    : Boolean(
        question.selected &&
        !isPartial &&
        !isCorrect &&
        (question.isCorrect === false || subjectiveAssessment === "needs-work"),
      );
  const isPendingSubjective =
    isSubjective && isAnswered && !subjectiveAssessment;
  const isSkipped =
    !isAnswered &&
    (!subjectiveAssessment || subjectiveAssessment === "no-attempt");
  const isSlow = (question.timeSpentSeconds || 0) >= 90;

  const fullMarks = getFullMarks(qNo);
  const explicitMaxMarks =
    parsedQuestion?.maxMarks && parsedQuestion.maxMarks > 0
      ? parsedQuestion.maxMarks
      : undefined;
  const maxMarksLabel =
    explicitMaxMarks !== undefined ? ` / ${explicitMaxMarks} pts` : " pts";
  const subjectiveAwardedMarks = isSubjective
    ? getSubjectiveQuestionScoredMarks({
        maxMarks: fullMarks,
        explicitMaxMarks,
        assessment: subjectiveAssessment,
        subjectiveMarks: question.subjectiveMarks,
        isAttempted: isAnswered,
      })
    : 0;
  const rawExpected = (
    parsedQuestion?.answer ||
    question.correctAnswer ||
    ""
  ).trim();
  const expectedAnswer = isCloze
    ? rawExpected
    : rawExpected.replace(/[\(\)\[\]\.\s]/g, "").toUpperCase();
  const rawCandidate = (question.selected || "").trim();
  const candidateAnswer = isCloze
    ? rawCandidate
    : rawCandidate.replace(/[\(\)\[\]\.\s]/g, "").toUpperCase();
  const isRegraded =
    !isEvaluable &&
    Boolean(
      subjectiveAssessment !== undefined ||
      question.subjectiveMarks !== undefined ||
      (isAnswered &&
        expectedAnswer &&
        question.isCorrect !== null &&
        question.isCorrect !== undefined &&
        question.isCorrect !== (candidateAnswer === expectedAnswer)),
    );
  const officialExplanation =
    parsedQuestion?.explanation || question.explanation;

  const isExplanationLong = Boolean(
    officialExplanation &&
    (officialExplanation.length > 320 ||
      officialExplanation.includes("\n\n") ||
      officialExplanation.includes("<table") ||
      officialExplanation.includes("<ul>") ||
      officialExplanation.includes("<ol>")),
  );

  let displayClozeAnswer = rawExpected;
  if (isCloze && !displayClozeAnswer && officialExplanation) {
    const exp = officialExplanation.trim();
    const ansMatch = exp.match(
      /^(?:Answer|Ans|Key|Reference|Correct\s*Answer)\s*[:\-]\s*([^\n\.]+)/i,
    );
    if (ansMatch) {
      displayClozeAnswer = ansMatch[1].trim();
    } else if (!exp.includes("\n") && exp.length <= 120) {
      displayClozeAnswer = exp;
    }
  }

  const handleSaveNote = () => {
    onSaveQuestionNote(qNo, noteText);
    setIsEditingNote(false);
  };

  const handleCancelNote = () => {
    setNoteText(question.note || "");
    setIsEditingNote(false);
  };

  const handleSaveEvalComment = () => {
    onSaveEvaluationComment?.(qNo, evalCommentText.trim());
    setIsEditingEvalComment(false);
  };

  const handleCancelEvalComment = () => {
    setEvalCommentText(question.evaluationComment || "");
    setIsEditingEvalComment(false);
  };

  const handleGenerateAiEvaluation = async () => {
    setIsGeneratingEval(true);
    setEvalError(null);
    try {
      const { getRevisionConfig } = await import("../../lib/revisionAi");
      const { getAuthHeaders } = await import("../../lib/supabase/client");
      const providerConfig = getRevisionConfig();
      const authHeaders = await getAuthHeaders();

      const res = await fetch("/api/attempts/evaluate-question", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({
          question: {
            questionNo: qNo,
            questionText: parsedQuestion?.text || `Question ${qNo}`,
            options: parsedQuestion?.options,
            correctAnswer: expectedAnswer,
            explanation: officialExplanation,
            selectedAnswer: question.selected,
            isCorrect: question.isCorrect,
            scratchpadNote: question.note,
            timeSpentSeconds: question.timeSpentSeconds,
            confidence: question.confidence,
          },
          providerConfig,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to evaluate question attempt.");
      }

      const generatedComment = String(data.comment || "").trim();
      onSaveEvaluationComment?.(qNo, generatedComment);
      setEvalCommentText(generatedComment);
      setIsEditingEvalComment(false);
    } catch (err: any) {
      setEvalError(err?.message || "Failed to generate evaluation feedback.");
    } finally {
      setIsGeneratingEval(false);
    }
  };

  const hasParsedOptions = Boolean(
    parsedQuestion?.options && Object.keys(parsedQuestion.options).length > 0,
  );

  return (
    <div
      className="rounded-2xl border border-slate-200/90 bg-white shadow-xs overflow-hidden flex flex-col flex-1 min-h-0 touch-pan-y"
      style={{ touchAction: "pan-y" }}
    >
      {/* 1. Header Bar: Q.No, Outcome, Marks, Time, Confidence */}
      <div className="border-b border-slate-200/90 bg-slate-50/70 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        {/* Left: Question No & Badges */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="inline-flex items-center justify-center px-3 py-1 rounded-xl bg-slate-900 text-white font-mono font-bold text-xs shadow-2xs">
            Question {qNo}
          </span>
          <span className="text-xs font-medium text-slate-400">
            of {totalQuestions}
          </span>

          {/* Outcome Pill */}
          {isSubjective ? (
            <>
              {isCorrect && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-2xs">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  Strong ({subjectiveAwardedMarks}
                  {maxMarksLabel})
                </span>
              )}
              {isWrong && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-300 shadow-2xs">
                  Needs Work ({subjectiveAwardedMarks}
                  {maxMarksLabel})
                </span>
              )}
              {isPartial && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300 shadow-2xs">
                  Partial ({subjectiveAwardedMarks}
                  {maxMarksLabel})
                </span>
              )}
              {isPendingSubjective && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-100 text-indigo-800 border border-indigo-200 shadow-2xs">
                  Awaiting Evaluation (0{maxMarksLabel})
                </span>
              )}
              {isSkipped && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-violet-50 text-violet-700 border border-violet-200">
                  Unattempted (0{maxMarksLabel})
                </span>
              )}
            </>
          ) : (
            <>
              {isCorrect && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-2xs">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  Correct ({signedMarks(
                    question.subjectiveMarks ?? fullMarks,
                  )}{" "}
                  pts)
                </span>
              )}
              {isWrong && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-300 shadow-2xs">
                  <XCircle className="h-3.5 w-3.5 text-rose-600" />
                  Incorrect (
                  {signedMarks(
                    question.subjectiveMarks ?? -incorrectMarksPerQ,
                  )}{" "}
                  pts)
                </span>
              )}
              {isPartial && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300 shadow-2xs">
                  Partial (
                  {signedMarks(question.subjectiveMarks ?? fullMarks * 0.5)}{" "}
                  pts)
                </span>
              )}
              {isSkipped && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-violet-50 text-violet-700 border border-violet-200">
                  Skipped (0 pts)
                </span>
              )}
            </>
          )}

          {isRegraded && (
            <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full">
              Regraded
            </span>
          )}

          {isCloze && (
            <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
              Cloze / Free-text
            </span>
          )}
        </div>

        {/* Right: Confidence Tag, Reviewed Toggle & Time Spent */}
        <div className="flex items-center gap-2.5 text-xs">
          {onToggleReviewed && (
            <button
              type="button"
              onClick={() => onToggleReviewed(qNo)}
              className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${
                question.reviewed
                  ? "bg-teal-50 text-teal-800 border-teal-300 hover:bg-teal-100"
                  : "bg-white text-slate-600 border-slate-200 hover:border-teal-300 hover:text-teal-700"
              }`}
              title={
                question.reviewed
                  ? "Marked as reviewed (click to undo)"
                  : "Mark this question as reviewed"
              }
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{question.reviewed ? "Reviewed" : "Mark Reviewed"}</span>
            </button>
          )}
          {question.confidence && (
            <span className="text-[11px] font-semibold text-slate-600 bg-white border border-slate-200 px-2 py-1 rounded-lg shadow-2xs">
              {question.confidence === "sure"
                ? "🎯 Sure"
                : question.confidence === "50-50"
                  ? "⚖️ 50:50"
                  : question.confidence === "elimination"
                    ? "✂️ Elim"
                    : "🎲 Guess"}
            </span>
          )}

          {question.flagged && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-1 rounded-lg">
              <Bookmark className="h-3 w-3 fill-amber-500 text-amber-500" />
              Flagged
            </span>
          )}

          {/* Compact altered indicator with inline trail */}
          {!isCloze &&
            Boolean(question.changesCount && question.changesCount > 0) &&
            (() => {
              const rawHistory = (question.answerHistory || [])
                .map((h) => h.trim().toUpperCase())
                .filter(Boolean);
              const finalChoice = (question.selected || "")
                .trim()
                .toUpperCase();
              const trail = [...rawHistory];
              if (finalChoice && trail[trail.length - 1] !== finalChoice) {
                trail.push(finalChoice);
              }
              const trailText = trail.join(" → ");
              return (
                <span
                  className={`inline-flex items-center gap-1.5 font-mono text-[11px] px-2 py-1 rounded-lg border ${
                    isCorrect
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-rose-200 bg-rose-50 text-rose-800"
                  }`}
                  title={
                    trailText
                      ? `Selection altered ${question.changesCount} time(s): ${trailText}`
                      : `Selection altered ${question.changesCount} time(s)`
                  }
                >
                  <RotateCcw className="h-3 w-3 shrink-0" />
                  <span>{question.changesCount}x altered</span>
                  {trailText && (
                    <span className="font-bold opacity-90 border-l border-current/20 pl-1.5">
                      {trailText}
                    </span>
                  )}
                </span>
              );
            })()}

          <div
            className={`inline-flex items-center gap-1 font-mono text-xs px-2.5 py-1 rounded-lg border ${
              isSlow
                ? "border-amber-300 bg-amber-50 text-amber-900 font-bold"
                : "border-slate-200 bg-white text-slate-700 shadow-2xs"
            }`}
            title={isSlow ? "Exceeded 90s benchmark" : "Pacing healthy"}
          >
            <Clock className="h-3.5 w-3.5 text-slate-400" />
            <span>{question.timeSpentSeconds || 0}s</span>
          </div>
        </div>
      </div>

      {/* 2. Main Question Statement & Options Area */}
      <div
        data-review-scroll-canvas=""
        className="p-4 sm:p-6 space-y-5 flex-1 min-h-0 overflow-y-auto overscroll-contain"
      >
        {/* 3-Tier Topic Hierarchy, PYQ Year & Word Limit Badge */}
        {(parsedQuestion?.subject ||
          question.subject ||
          parsedQuestion?.chapter ||
          question.chapter ||
          parsedQuestion?.topic ||
          question.topic ||
          parsedQuestion?.previousYears ||
          question.previousYears ||
          parsedQuestion?.wordLimit ||
          parsedQuestion?.maxMarks) && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 pb-1 border-b border-slate-100">
            {(parsedQuestion?.previousYears || question.previousYears) && (
              <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 font-bold text-amber-800 shadow-2xs">
                <History className="h-3 w-3 text-amber-600" />
                PYQ: {parsedQuestion?.previousYears || question.previousYears}
              </span>
            )}
            {(parsedQuestion?.subject || question.subject) && (
              <span className="inline-flex items-center rounded-md bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 font-semibold text-indigo-700">
                {parsedQuestion?.subject || question.subject}
              </span>
            )}
            {(parsedQuestion?.chapter || question.chapter) && (
              <>
                <span className="text-slate-400">›</span>
                <span className="inline-flex items-center rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-slate-700 font-medium">
                  {parsedQuestion?.chapter || question.chapter}
                </span>
              </>
            )}
            {(parsedQuestion?.topic || question.topic) && (
              <>
                <span className="text-slate-400">›</span>
                <span className="inline-flex items-center rounded-md bg-slate-50 border border-slate-200 px-2 py-0.5 text-slate-600">
                  {parsedQuestion?.topic || question.topic}
                </span>
              </>
            )}
            {(parsedQuestion?.maxMarks || parsedQuestion?.wordLimit) && (
              <div className="ml-auto flex items-center gap-1.5">
                {parsedQuestion?.maxMarks && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 border border-violet-200 px-2 py-0.5 font-mono font-semibold text-violet-800">
                    {parsedQuestion.maxMarks}{" "}
                    {parsedQuestion.maxMarks === 1 ? "mark" : "marks"}
                  </span>
                )}
                {parsedQuestion?.wordLimit && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 font-mono font-semibold text-amber-800">
                    <FileText className="h-3 w-3 text-amber-600" />
                    {parsedQuestion.wordLimit} words
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Question Text */}
        {(() => {
          const hasExplicitMatching = Boolean(
            parsedQuestion?.matchingItems &&
              parsedQuestion.matchingItems.length > 0,
          );
          const inlineMatch =
            !hasExplicitMatching && parsedQuestion?.text
              ? extractInlineMatchingLists(parsedQuestion.text)
              : null;
          return (
            <div className="space-y-3">
              {parsedQuestion?.text ? (
                <div className="text-sm sm:text-base text-slate-900 font-medium leading-relaxed whitespace-pre-wrap select-text">
                  {inlineMatch ? inlineMatch.stem : parsedQuestion.text}
                </div>
              ) : !showPaperSplit ? (
                <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3 text-xs text-slate-600 flex items-center justify-between gap-2.5">
                  <span>
                    Question {qNo} statement text is in the original Question
                    Paper PDF.
                  </span>
                  {canPreviewPaper && onTogglePaperSplit && (
                    <button
                      type="button"
                      onClick={onTogglePaperSplit}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs transition-colors shrink-0 cursor-pointer shadow-2xs"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>View Paper PDF</span>
                    </button>
                  )}
                </div>
              ) : null}

              {/* Matching Items Table (explicit or inline List-I / List-II) */}
              {(hasExplicitMatching || inlineMatch) && (
                <MatchingItemsTable
                  items={
                    hasExplicitMatching
                      ? parsedQuestion!.matchingItems!
                      : inlineMatch!.items
                  }
                  headers={
                    hasExplicitMatching
                      ? parsedQuestion?.matchingHeaders
                      : inlineMatch?.headers
                  }
                />
              )}
              {inlineMatch?.trailing && (
                <div className="text-sm sm:text-base text-slate-900 font-medium leading-relaxed whitespace-pre-wrap select-text">
                  {inlineMatch.trailing}
                </div>
              )}
            </div>
          );
        })()}

        {/* 3. Options List (For MCQ) OR Cloze Comparison OR PDF Paper Answer Comparison */}
        {isCloze ? (
          /* Cloze Response Evaluation Box */
          <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {/* Candidate written response */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1.5 shadow-2xs">
                <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider flex items-center gap-1.5">
                  <Edit3 className="h-3 w-3 text-indigo-600" />
                  Your Submitted Answer
                </span>
                <div className="p-2.5 rounded-lg bg-slate-50 font-mono text-sm font-semibold text-slate-900 border border-slate-200/80 min-h-[48px] flex items-center">
                  {question.selected && question.selected.trim() ? (
                    question.selected
                  ) : (
                    <span className="text-slate-400 italic font-normal text-xs">
                      No response entered (Unattempted)
                    </span>
                  )}
                </div>
              </div>

              {/* Official Answer Key */}
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 space-y-1.5 shadow-2xs">
                <span className="text-[10px] uppercase font-bold text-emerald-800 tracking-wider flex items-center gap-1.5">
                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                  Official Answer Key
                </span>
                <div className="p-2.5 rounded-lg bg-white text-sm font-bold text-emerald-950 border border-emerald-100 min-h-[48px] flex items-center">
                  {displayClozeAnswer ? (
                    <HtmlExplanation
                      text={displayClozeAnswer}
                      className="text-sm font-bold text-emerald-950 [&_p]:my-0"
                    />
                  ) : (
                    "Refer to Solution Key"
                  )}
                </div>
              </div>
            </div>

            {/* Evaluation Widget */}
            <SubjectiveAssessmentWidget
              value={subjectiveAssessment}
              isAnswered={isAnswered}
              partialMarks={question.subjectiveMarks}
              maxPartialMarks={fullMarks}
              penaltyMarks={incorrectMarksPerQ}
              onChange={(assessment) =>
                onSetSubjectiveAssessment(qNo, assessment)
              }
              onPartialMarksChange={(marks) =>
                onSetSubjectiveAssessment(qNo, "partial", marks)
              }
            />
          </div>
        ) : isSubjective ? (
          /* Subjective Answer Evaluation & Self/Mentor Marking Box */
          <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Subjective Response Status &amp; Marks
              </span>
              <span className="font-mono text-xs font-bold text-slate-900 bg-white border border-slate-200 px-2.5 py-1 rounded-lg">
                {subjectiveAwardedMarks}
                {maxMarksLabel}
              </span>
            </div>

            {rawCandidate && rawCandidate !== "attempted" && (
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-1 shadow-2xs">
                <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                  Recorded Answer Text
                </span>
                <div className="text-xs sm:text-sm text-slate-900 leading-relaxed whitespace-pre-wrap">
                  {rawCandidate}
                </div>
              </div>
            )}

            <SubjectiveAssessmentWidget
              value={subjectiveAssessment}
              isAnswered={isAnswered}
              isSubjective={true}
              partialMarks={question.subjectiveMarks}
              maxPartialMarks={fullMarks}
              explicitMaxMarks={explicitMaxMarks}
              onChange={(assessment) =>
                onSetSubjectiveAssessment(qNo, assessment)
              }
              onPartialMarksChange={(marks) =>
                onSetSubjectiveAssessment(
                  qNo,
                  subjectiveAssessment === "needs-work"
                    ? "needs-work"
                    : "partial",
                  marks,
                )
              }
            />
          </div>
        ) : hasParsedOptions ? (
          /* MCQ Option Cards with full text */
          <div className="space-y-2.5 pt-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block px-1">
              Options Comparison
            </span>

            <div className="grid grid-cols-1 gap-2.5">
              {(() => {
                const rawHistory = (question.answerHistory || [])
                  .map((h) => h.trim().toUpperCase())
                  .filter(Boolean);
                const finalChoice = (question.selected || "")
                  .trim()
                  .toUpperCase();
                const trail = [...rawHistory];
                if (finalChoice && trail[trail.length - 1] !== finalChoice) {
                  trail.push(finalChoice);
                }
                const priorPicks =
                  question.changesCount && question.changesCount > 0
                    ? trail.slice(0, -1)
                    : [];

                return ["A", "B", "C", "D"].map((optKey) => {
                  const optText = parsedQuestion!.options[optKey];
                  if (!optText) return null;

                  const isCandidateChoice = candidateAnswer === optKey;
                  const isOfficialCorrect = expectedAnswer === optKey;
                  const priorIndices = priorPicks
                    .map((p, idx) => (p === optKey ? idx + 1 : -1))
                    .filter((idx) => idx > 0);
                  const wasPreviouslyPicked =
                    !isCandidateChoice && priorIndices.length > 0;

                  let cardStyle =
                    "border-slate-200 bg-white text-slate-800 hover:border-slate-300";
                  let badgeStyle = "bg-slate-100 text-slate-700 border-slate-200";

                  if (isOfficialCorrect || (isCandidateChoice && isCorrect)) {
                    cardStyle =
                      "border-emerald-500 bg-emerald-50/90 text-emerald-950 ring-2 ring-emerald-500/20 shadow-xs";
                    badgeStyle = "bg-emerald-600 text-white border-emerald-700";
                  } else if (isCandidateChoice && isPartial) {
                    cardStyle =
                      "border-amber-400 bg-amber-50/90 text-amber-950 ring-2 ring-amber-400/20 shadow-xs";
                    badgeStyle = "bg-amber-500 text-white border-amber-600";
                  } else if (isCandidateChoice && !isOfficialCorrect) {
                    cardStyle =
                      "border-rose-500 bg-rose-50/90 text-rose-950 ring-2 ring-rose-500/20 shadow-xs";
                    badgeStyle = "bg-rose-600 text-white border-rose-700";
                  } else if (wasPreviouslyPicked) {
                    cardStyle =
                      "border-dashed border-amber-400 bg-amber-50/40 text-slate-800";
                    badgeStyle =
                      "bg-amber-100 text-amber-800 border-amber-300";
                  } else {
                    cardStyle = "border-slate-200 bg-white text-slate-700";
                    badgeStyle = "bg-slate-100 text-slate-500 border-slate-200";
                  }

                  return (
                    <div
                      key={optKey}
                      className={`w-full rounded-xl border p-3.5 text-left flex items-start gap-3 transition-all ${cardStyle}`}
                    >
                      <span
                        className={`inline-flex items-center justify-center h-6 w-6 rounded-lg font-black text-xs shrink-0 border transition-all mt-0.5 ${badgeStyle}`}
                      >
                        {optKey}
                      </span>
                      <div className="flex-1 text-xs sm:text-sm leading-relaxed self-center font-normal">
                        {optText}
                      </div>

                      {/* Status Tags */}
                      {isCandidateChoice && isOfficialCorrect && (
                        <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-md border border-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          <span>Your answer (Correct)</span>
                        </span>
                      )}
                      {isCandidateChoice && isCorrect && !isOfficialCorrect && (
                        <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-md border border-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          <span>Your answer (Regraded)</span>
                        </span>
                      )}
                      {isCandidateChoice && isPartial && !isOfficialCorrect && (
                        <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md border border-amber-300">
                          <span>Your answer (Partial)</span>
                        </span>
                      )}
                      {isCandidateChoice &&
                        !isOfficialCorrect &&
                        !isCorrect &&
                        !isPartial && (
                          <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-rose-800 bg-rose-100 px-2 py-0.5 rounded-md border border-rose-300">
                            <XCircle className="h-3.5 w-3.5 text-rose-600" />
                            <span>Your answer</span>
                          </span>
                        )}
                      {!isCandidateChoice && isOfficialCorrect && (
                        <div className="shrink-0 flex flex-wrap items-center justify-end gap-1.5">
                          {wasPreviouslyPicked && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md border border-amber-300">
                              <RotateCcw className="h-3 w-3" />
                              <span>
                                Earlier pick #{priorIndices.join(", #")}
                              </span>
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-md border border-emerald-300">
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                            <span>Correct answer</span>
                          </span>
                        </div>
                      )}
                      {!isCandidateChoice &&
                        !isOfficialCorrect &&
                        wasPreviouslyPicked && (
                          <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md border border-amber-300">
                            <RotateCcw className="h-3 w-3" />
                            <span>
                              Earlier pick #{priorIndices.join(", #")}
                            </span>
                          </span>
                        )}
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        ) : (
          /* PDF Papers / Questions without Parsed Markdown Options - Clean, Compact Answer Status Strip */
          <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 sm:p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Answer Evaluation & Key
              </span>
              <div className="text-xs font-semibold">
                {isCorrect ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full text-xs font-bold">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />+
                    {(question.subjectiveMarks ?? fullMarks).toFixed(2)} pts
                    awarded
                  </span>
                ) : isPartial ? (
                  <span className="inline-flex items-center gap-1 text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full text-xs font-bold">
                    +{(question.subjectiveMarks ?? fullMarks * 0.5).toFixed(2)}{" "}
                    pts partial
                  </span>
                ) : isWrong ? (
                  <span className="inline-flex items-center gap-1 text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-0.5 rounded-full text-xs font-bold">
                    <XCircle className="h-3.5 w-3.5 text-rose-600" />
                    {question.subjectiveMarks !== undefined
                      ? question.subjectiveMarks > 0
                        ? `+${question.subjectiveMarks.toFixed(2)} pts`
                        : `${question.subjectiveMarks.toFixed(2)} pts`
                      : `-${incorrectMarksPerQ.toFixed(2)} penalty`}
                  </span>
                ) : (
                  <span className="text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full text-xs font-medium">
                    Skipped · 0 pts
                  </span>
                )}
              </div>
            </div>

            {/* Crisp 2-Card Marked vs Official Key Grid */}
            <div className="grid grid-cols-2 gap-2.5">
              {/* Candidate Selection */}
              <div
                className={`rounded-xl border p-2.5 sm:p-3 flex items-center justify-between gap-2 transition-all ${
                  isCorrect
                    ? "border-emerald-300 bg-emerald-50/70 text-emerald-950"
                    : isWrong
                      ? "border-rose-300 bg-rose-50/70 text-rose-950"
                      : "border-slate-200 bg-slate-50 text-slate-700"
                }`}
              >
                <div className="flex flex-col min-w-0">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">
                    Your Answer
                  </span>
                  <span className="font-mono text-sm sm:text-base font-black truncate mt-0.5">
                    {candidateAnswer
                      ? `Option ${candidateAnswer}`
                      : "Unattempted"}
                  </span>
                </div>
                <span
                  className={`h-7 w-7 rounded-lg flex items-center justify-center font-mono font-black text-sm shrink-0 border ${
                    isCorrect
                      ? "bg-emerald-600 text-white border-emerald-700"
                      : isWrong
                        ? "bg-rose-600 text-white border-rose-700"
                        : "bg-slate-200 text-slate-500 border-slate-300"
                  }`}
                >
                  {candidateAnswer || "—"}
                </span>
              </div>

              {/* Official Key */}
              <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-2.5 sm:p-3 flex items-center justify-between gap-2 text-emerald-950">
                <div className="flex flex-col min-w-0">
                  <span className="text-[10px] uppercase font-bold text-emerald-800 tracking-wider">
                    Official Key
                  </span>
                  <span className="font-mono text-sm sm:text-base font-black truncate mt-0.5 text-emerald-900">
                    {expectedAnswer
                      ? `Option ${expectedAnswer}`
                      : "Refer below"}
                  </span>
                </div>
                <span className="h-7 w-7 rounded-lg flex items-center justify-center font-mono font-black text-sm shrink-0 bg-emerald-600 text-white border border-emerald-700">
                  {expectedAnswer || "✓"}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* 4. Student Scratchpad Note (Hero Position) */}
        {isEditingNote ? (
          <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3.5 space-y-2 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                <Edit3 className="h-3.5 w-3.5 text-amber-700" />
                Edit Candidate Scratchpad Note
              </span>
            </div>
            <textarea
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Keywords, formulas, elimination logic or mistakes made while solving this question..."
              rows={3}
              className="w-full rounded-lg border border-amber-300 bg-white p-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-200"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleCancelNote}
                className="px-2.5 py-1 rounded-md border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveNote}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-2xs cursor-pointer"
              >
                <Check className="h-3 w-3" />
                Save Note
              </button>
            </div>
          </div>
        ) : question.note && question.note.trim() ? (
          <div className="rounded-xl border border-amber-300/90 bg-amber-50/80 p-3.5 shadow-2xs flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <FileText className="h-4 w-4 text-amber-700 mt-0.5 shrink-0" />
              <div className="text-xs text-slate-900 font-mono leading-relaxed whitespace-pre-wrap break-words">
                <strong className="text-amber-900 font-semibold block text-[10px] uppercase tracking-wider mb-0.5">
                  Candidate Note / Elimination Scratchpad
                </strong>
                {question.note}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setNoteText(question.note || "");
                setIsEditingNote(true);
              }}
              className="text-xs font-semibold text-amber-900 bg-amber-100 hover:bg-amber-200 px-2.5 py-1 rounded-lg border border-amber-300 shrink-0 transition-colors cursor-pointer"
            >
              Edit Note
            </button>
          </div>
        ) : (
          <div className="pt-0.5">
            <button
              type="button"
              onClick={() => {
                setNoteText("");
                setIsEditingNote(true);
              }}
              className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-indigo-600 transition-colors font-medium cursor-pointer"
            >
              <FileText className="h-3.5 w-3.5 text-slate-400" />
              <span>+ Add note for this question</span>
            </button>
          </div>
        )}

        {/* 4b. Evaluator / AI Attempt Assessment & Feedback */}
        {isEditingEvalComment ? (
          <div className="rounded-xl border border-indigo-300 bg-indigo-50/70 p-3.5 space-y-2 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-950 flex items-center gap-1.5">
                <Edit3 className="h-3.5 w-3.5 text-indigo-700" />
                Edit Evaluator / Mentor Feedback Note
              </span>
            </div>
            <textarea
              value={evalCommentText}
              onChange={(e) => setEvalCommentText(e.target.value)}
              placeholder="Mentor comments on student's attempt, scratchpad reasoning, arithmetic blunders, or elimination traps..."
              rows={3}
              className="w-full rounded-lg border border-indigo-300 bg-white p-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleCancelEvalComment}
                className="px-2.5 py-1 rounded-md border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveEvalComment}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-2xs cursor-pointer"
              >
                <Check className="h-3 w-3" />
                Save Feedback
              </button>
            </div>
          </div>
        ) : question.evaluationComment && question.evaluationComment.trim() ? (
          <div className="rounded-xl border border-indigo-200/90 bg-indigo-50/70 p-3.5 shadow-2xs space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Sparkles className="h-4 w-4 text-indigo-600 mt-0.5 shrink-0" />
                <div className="text-xs text-slate-900 leading-relaxed whitespace-pre-wrap break-words">
                  <div className="flex items-center gap-2 mb-1">
                    <strong className="text-indigo-950 font-bold text-[10px] uppercase tracking-wider">
                      Evaluator & AI Attempt Feedback
                    </strong>
                    {question.evaluationSource && (
                      <span className="text-[9px] uppercase px-1.5 py-0.5 rounded font-mono font-bold bg-indigo-100 text-indigo-800 border border-indigo-200">
                        {question.evaluationSource === "mcp"
                          ? "MCP Mentor"
                          : question.evaluationSource === "ai"
                            ? "AI Evaluator"
                            : "Examiner Note"}
                      </span>
                    )}
                  </div>
                  <HtmlExplanation
                    text={question.evaluationComment}
                    className="text-xs text-slate-900 leading-relaxed"
                  />
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleGenerateAiEvaluation}
                  disabled={isGeneratingEval}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 bg-white hover:bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-200 transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
                  title="Re-audit this question with the currently selected AI model"
                >
                  {isGeneratingEval ? (
                    <Loader2 className="h-3 w-3 animate-spin text-indigo-600" />
                  ) : (
                    <Sparkles className="h-3 w-3 text-indigo-600" />
                  )}
                  <span>Re-audit</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEvalCommentText(question.evaluationComment || "");
                    setIsEditingEvalComment(true);
                  }}
                  className="text-xs font-semibold text-indigo-900 bg-indigo-100 hover:bg-indigo-200 px-2.5 py-1 rounded-lg border border-indigo-200 shrink-0 transition-colors cursor-pointer"
                >
                  Edit
                </button>
              </div>
            </div>
            {evalError && (
              <div className="text-[11px] text-rose-600 bg-rose-50 border border-rose-200 p-2 rounded-lg flex items-center gap-1.5">
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                <span>{evalError}</span>
              </div>
            )}
          </div>
        ) : (
          <div className="pt-0.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleGenerateAiEvaluation}
              disabled={isGeneratingEval}
              className="inline-flex items-center gap-1.5 text-xs text-indigo-700 bg-indigo-50/80 hover:bg-indigo-100/80 border border-indigo-200 px-3 py-1 rounded-lg transition-colors font-semibold shadow-2xs cursor-pointer disabled:opacity-60"
            >
              {isGeneratingEval ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
              )}
              <span>
                {isGeneratingEval
                  ? "Evaluating attempt & scratchpad..."
                  : "AI Evaluate Attempt"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEvalCommentText("");
                setIsEditingEvalComment(true);
              }}
              className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-indigo-600 transition-colors font-medium cursor-pointer"
            >
              <MessageSquare className="h-3.5 w-3.5 text-slate-400" />
              <span>+ Add evaluator comment</span>
            </button>
            {evalError && (
              <span className="text-[11px] text-rose-600 flex items-center gap-1">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                {evalError}
              </span>
            )}
          </div>
        )}

        {/* 5. Official Solution & Conceptual Breakdown */}
        {officialExplanation && (
          <SolutionPanel
            title="Official Explanation & Solution"
            action={
              isExplanationLong && (
                <button
                  type="button"
                  data-solution-expand-toggle=""
                  aria-expanded={isExplanationExpanded}
                  title="Expand or collapse solution details (shortcut: E)"
                  onClick={() =>
                    setIsExplanationExpanded(!isExplanationExpanded)
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 bg-white hover:bg-indigo-50/80 px-2 py-0.5 rounded-lg border border-indigo-200 shadow-2xs cursor-pointer transition-colors"
                >
                  <span>{isExplanationExpanded ? "Collapse" : "Expand"}</span>
                  {isExplanationExpanded ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </button>
              )
            }
          >
            <div
              className={
                isExplanationLong && !isExplanationExpanded
                  ? "relative max-h-40 overflow-hidden"
                  : ""
              }
            >
              <HtmlExplanation
                text={officialExplanation}
                className="text-xs sm:text-sm text-slate-800 leading-relaxed"
              />
              {isExplanationLong && !isExplanationExpanded && (
                <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-violet-50 via-violet-50/85 to-transparent flex items-end justify-center pb-0.5">
                  <button
                    type="button"
                    onClick={() => setIsExplanationExpanded(true)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 bg-white/95 hover:bg-white px-3 py-1 rounded-full border border-indigo-200 shadow-xs cursor-pointer transition-all"
                  >
                    <span>Read Full Solution</span>
                    <ChevronDown className="h-3.5 w-3.5 text-indigo-600" />
                  </button>
                </div>
              )}
            </div>
          </SolutionPanel>
        )}
      </div>

      {/* 3. Navigation Bar (Footer) */}
      <div className="border-t border-slate-200/90 bg-white p-3.5 sm:px-6 flex items-center justify-between gap-3 shrink-0">
        <button
          type="button"
          disabled={qNo <= 1}
          onClick={onNavigatePrev}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-30 disabled:pointer-events-none transition-colors shadow-2xs cursor-pointer"
        >
          <ChevronLeft className="h-4 w-4" />
          <span>Previous</span>
        </button>

        {/* Quick Jump Buttons */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {hasNextMistake && onJumpToNextMistake && (
            <button
              type="button"
              onClick={onJumpToNextMistake}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold transition-all shadow-2xs cursor-pointer"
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
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all shadow-2xs cursor-pointer"
              title="Fast forward to next unattempted / skipped question"
            >
              <span>Next Skipped</span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-500" />
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={qNo >= totalQuestions}
          onClick={onNavigateNext}
          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs hover:shadow-sm disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer"
        >
          <span>Next</span>
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
