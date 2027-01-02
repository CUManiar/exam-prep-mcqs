"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  Attempt,
  QuestionPaper,
  QuestionAnswer,
  SubjectiveAssessment,
  ParsedQuestion,
} from "../../lib/types";
import { useReviewData } from "./useReviewData";
import { ReviewHeader } from "./ReviewHeader";
import { ReviewScoreHero } from "./ReviewScoreHero";
import { QuestionFilterBar } from "./QuestionFilterBar";
import { QuestionPalette } from "./QuestionPalette";
import { QuestionInspector } from "./QuestionInspector";
import { mistakeSignal } from "../../lib/practicePlan";
import { PaperPreviewPanel } from "./PaperPreviewPanel";
import { GeneralNotesCard } from "./GeneralNotesCard";
import { DetailedSolutionModal } from "../DetailedSolutionModal";
import { BatchEvaluationModal } from "./BatchEvaluationModal";
import { MistakeReTestModal } from "./MistakeReTestModal";
import { createMistakeReTestPaper } from "../../lib/retestUtils";
import { saveEphemeralPracticePaper } from "../../lib/storage";
import { useApp } from "../../context/AppContext";
import {
  FilterTabType,
  SortOptionType,
  ReviewFilterState,
  EMPTY_FILTER_STATE,
  isFilterActive,
} from "./reviewTypes";
import { SUBJECTIVE_ASSESSMENT_META } from "../../lib/defaults";
import {
  computeSubjectiveAttemptMetrics,
  getExplicitSubjectiveQuestionMaxMarks,
  isAttemptIncludedInSubjectiveDashboard,
} from "../../lib/subjective";
import { uploadSubmissionFiles } from "../../lib/submissionUpload";
import { ChevronDown, ListFilter, RotateCcw } from "lucide-react";

interface AttemptReviewViewProps {
  attempt: Attempt;
  papers: QuestionPaper[];
  onBack: () => void;
  onUpdate: (updated: Attempt) => void;
  onDelete: (attemptId: string) => void;
  onSwitchAttempt?: (attempt: Attempt) => void;
}

const MISTAKE_CAUSES = [
  {
    key: "1",
    label: "Concept gap",
    hint: "Read, but clarity is missing — Re-study fundamentals & nuances",
  },
  {
    key: "2",
    label: "Not read",
    hint: "Never covered this topic yet — Add to study list (skip instead of guessing)",
  },
  {
    key: "3",
    label: "Recall",
    hint: "Forgot something you studied — Revise / spaced repetition",
  },
  {
    key: "4",
    label: "Silly slip",
    hint: "Misread + Wrong mark + Time pressure — Slow down & check option/qualifiers",
  },
  {
    key: "5",
    label: "Elimination",
    hint: "Narrowed wrong — Sharpen 50:50 & trap logic",
  },
  {
    key: "6",
    label: "Wild guess",
    hint: "Pure guess — Skip below breakeven",
  },
] as const;

const LEGACY_MISTAKE_CAUSE_MAP: Record<string, string> = {
  Misread: "Silly slip",
  "Wrong mark": "Silly slip",
  "Time pressure": "Silly slip",
  Guess: "Wild guess",
  "Bad guess": "Wild guess",
};

function normalizeMistakeCause(raw?: string): string {
  if (!raw) return "";
  return LEGACY_MISTAKE_CAUSE_MAP[raw] || raw;
}

export function AttemptReviewView({
  attempt,
  papers,
  onBack,
  onUpdate,
  onDelete,
  onSwitchAttempt,
}: AttemptReviewViewProps) {
  const router = useRouter();
  const { handleStartExam, attempts: allAttempts = [], loadAllData } = useApp();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefreshReview = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await loadAllData();
    } finally {
      setIsRefreshing(false);
    }
  };

  // Find all attempts for this same paper
  const relatedAttempts = useMemo(() => {
    const matching = allAttempts.filter((a) => a.paperId === attempt.paperId);
    const sameMode = matching.filter((a) => a.mode === attempt.mode);
    const pool = sameMode.length > 1 ? sameMode : matching;
    return [...pool].sort(
      (a, b) =>
        new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime(),
    );
  }, [allAttempts, attempt.paperId, attempt.mode]);

  const currentAttemptIndex = relatedAttempts.findIndex(
    (a) => a.id === attempt.id,
  );
  const totalRelatedAttempts = relatedAttempts.length;

  const handleSwitchAttempt = (target: Attempt) => {
    if (onSwitchAttempt) {
      onSwitchAttempt(target);
    } else {
      router.push(`/history/${encodeURIComponent(target.id)}`);
    }
  };

  // 1. Core data computation hook
  const {
    matchedPaper,
    isMarkdownPaper,
    markdownQuestions,
    markdownHeader,
    canPreviewPaper,
    displayPaperTitle,
    effectiveMaxScore,
    normalizedAttempt,
    scorePct,
    grossCorrectMarks,
    negativePenaltyMarks,
    netAlterationMarks,
    avgTimePerQ,
    cutoffVerdict,
    topTakeaways,
    isSubjectiveAttempt,
    questionList,
    alteredQuestions,
    slowQuestions,
    flaggedQuestions,
    incorrectQuestionsList,
    skippedQuestionsList,
    sureQuestions,
    fiftyFiftyQuestions,
    eliminationQuestions,
    guessQuestions,
    isClozeQuestion,
    isAssessmentQuestion,
    isQuestionAnswered,
    getFullMarks,
    getAssessmentMarks,
    formatReviewNumber,
    getFilteredQuestions,
  } = useReviewData(attempt, papers);

  // 2. View State: Composite AND Filter state
  const [filters, setFilters] = useState<ReviewFilterState>(EMPTY_FILTER_STATE);
  const [sortOption, setSortOption] = useState<SortOptionType>("qno_asc");
  const [activeQuestionNo, setActiveQuestionNo] = useState<number>(1);
  const [showPaperSplit, setShowPaperSplit] = useState<boolean>(
    () => attempt.examType !== "subjective",
  );
  const [reviewViewMode, setReviewViewMode] = useState<"all" | "single">(
    "single",
  );
  const [filtersVisible, setFiltersVisible] = useState(false);
  const [mobileEvaluationOpen, setMobileEvaluationOpen] = useState(false);
  const [solutionExpandSignal, setSolutionExpandSignal] = useState<{
    open: boolean;
    seq: number;
  } | null>(null);
  const [isUploadingSubmission, setIsUploadingSubmission] = useState(false);
  const [uploadSubmissionError, setUploadSubmissionError] = useState<
    string | null
  >(null);
  const reviewSectionRef = useRef<HTMLElement>(null);

  // Modals
  const [solutionModalOpen, setSolutionModalOpen] = useState(false);
  const [submissionModalOpen, setSubmissionModalOpen] = useState(false);
  const [batchEvalModalOpen, setBatchEvalModalOpen] = useState(false);
  const [retestModalOpen, setRetestModalOpen] = useState(false);

  // Filtered questions using AND interaction
  const filteredQuestions = useMemo(
    () => getFilteredQuestions(filters, sortOption),
    [getFilteredQuestions, filters, sortOption],
  );

  const hasActiveFilters = isFilterActive(filters);
  const evaluationCount = questionList.filter((q) =>
    Boolean(
      (q.evaluationComment && q.evaluationComment.trim().length > 0) ||
      q.evaluationSource ||
      q.evaluationUpdatedAt,
    ),
  ).length;

  // Ensure active question stays valid
  const currentQuestionAnswer = useMemo(() => {
    return (
      attempt.answers?.[activeQuestionNo] ||
      questionList.find((q) => q.questionNo === activeQuestionNo) ||
      questionList[0] || {
        questionNo: 1,
        selected: null,
      }
    );
  }, [attempt.answers, activeQuestionNo, questionList]);

  const currentParsedQuestion = useMemo(() => {
    return markdownQuestions.find((mq) => mq.questionNo === activeQuestionNo);
  }, [markdownQuestions, activeQuestionNo]);

  // Synchronized answers dictionary using evaluated questionList to ensure all review views stay in sync
  const synchronizedAnswers = useMemo(() => {
    const map: Record<number, QuestionAnswer> = {};
    for (const q of questionList) {
      map[q.questionNo] = q;
    }
    return map;
  }, [questionList]);

  const hasSubmissionFile = Boolean(
    attempt.userSubmissionPdfUrl ||
    (attempt.userSubmissionPageUrls &&
      attempt.userSubmissionPageUrls.length > 0),
  );

  // Auto-heal attempt only if subjective aggregates/flags drifted or objective penalty/partial corrupted
  useEffect(() => {
    if (!matchedPaper) return;

    if (isSubjectiveAttempt) {
      const m = computeSubjectiveAttemptMetrics(attempt, matchedPaper);
      const hasLegacyBoolFlag = Object.values(attempt.answers || {}).some(
        (a) => a.isCorrect === true || a.isCorrect === false,
      );
      const needsHeal =
        hasLegacyBoolFlag ||
        Math.abs((attempt.score ?? 0) - m.score) > 0.01 ||
        Math.abs((attempt.maxScore ?? 0) - m.maxScore) > 0.01 ||
        attempt.answered !== m.answered ||
        attempt.unattempted !== m.unattempted ||
        attempt.correct !== m.strongCount ||
        (attempt.partial ?? 0) !== m.partialCount ||
        attempt.incorrect !== m.needsWorkCount ||
        Math.abs((attempt.accuracyPct ?? 0) - m.attemptYieldPct) > 0.05;

      if (needsHeal) {
        const sanitizedAnswers: Record<number, QuestionAnswer> = {};
        for (const [key, ans] of Object.entries(attempt.answers || {})) {
          if (!ans) continue;
          sanitizedAnswers[Number(key)] = { ...ans, isCorrect: null };
        }
        onUpdate({
          ...attempt,
          correctMarks: 0,
          incorrectMarks: 0,
          totalMarks: m.maxScore,
          answers: sanitizedAnswers,
          answered: m.answered,
          correct: m.strongCount,
          partial: m.partialCount,
          incorrect: m.needsWorkCount,
          unattempted: m.unattempted,
          score: m.score,
          maxScore: m.maxScore,
          percentagePct: m.percentagePct,
          accuracyPct: m.attemptYieldPct,
        });
      }
      return;
    }

    const targetIncorrect =
      matchedPaper.incorrectMarks !== undefined &&
      Number(matchedPaper.incorrectMarks) >= 0
        ? Number(matchedPaper.incorrectMarks)
        : undefined;

    const penaltyMismatch =
      targetIncorrect !== undefined &&
      attempt.incorrectMarks !== undefined &&
      Number(attempt.incorrectMarks) !== targetIncorrect;

    const hasCorruptPartial = Object.values(attempt.answers || {}).some(
      (a) => a.subjectiveAssessment === "partial" && a.isCorrect !== null,
    );

    if (penaltyMismatch || hasCorruptPartial) {
      const correctMarksPerQ =
        matchedPaper.correctMarks !== undefined &&
        Number(matchedPaper.correctMarks) > 0
          ? Number(matchedPaper.correctMarks)
          : (attempt.correctMarks ?? 2.0);
      const incorrectMarksPerQ = targetIncorrect ?? attempt.incorrectMarks ?? 0;

      const updatedAnswers = { ...attempt.answers };
      if (hasCorruptPartial) {
        for (const [key, ans] of Object.entries(updatedAnswers)) {
          if (
            ans.subjectiveAssessment === "partial" &&
            ans.isCorrect !== null
          ) {
            updatedAnswers[Number(key)] = {
              ...ans,
              isCorrect: null,
            };
          }
        }
      }

      const allAnswers = Object.values(updatedAnswers);
      const attemptedAnswers = allAnswers.filter((a) => isQuestionAnswered(a));
      const score =
        Math.round(
          allAnswers.reduce((total, answer) => {
            if (isAssessmentQuestion(answer.questionNo)) {
              return isQuestionAnswered(answer)
                ? total +
                    getAssessmentMarks(
                      answer.questionNo,
                      answer.subjectiveAssessment,
                      answer.subjectiveMarks,
                    )
                : total;
            }
            if (answer.isCorrect === true) return total + correctMarksPerQ;
            if (answer.isCorrect === false) return total - incorrectMarksPerQ;
            return total;
          }, 0) * 100,
        ) / 100;

      const maxScore =
        effectiveMaxScore ||
        matchedPaper.totalMarks ||
        attempt.maxScore ||
        attempt.totalMarks ||
        0;

      const answered = attemptedAnswers.length;
      const correct = allAnswers.filter((answer) =>
        isAssessmentQuestion(answer.questionNo)
          ? isQuestionAnswered(answer) &&
            answer.subjectiveAssessment === "strong"
          : answer.isCorrect === true,
      ).length;
      const partial = allAnswers.filter(
        (answer) =>
          isAssessmentQuestion(answer.questionNo) &&
          isQuestionAnswered(answer) &&
          answer.subjectiveAssessment === "partial",
      ).length;
      const incorrect = allAnswers.filter((answer) =>
        isAssessmentQuestion(answer.questionNo)
          ? isQuestionAnswered(answer) &&
            answer.subjectiveAssessment === "needs-work"
          : answer.isCorrect === false,
      ).length;

      const percentagePct = maxScore
        ? Math.round((score / maxScore) * 1000) / 10
        : 0;
      const accuracyPct = answered
        ? Math.round((correct / answered) * 1000) / 10
        : 0;

      onUpdate({
        ...attempt,
        correctMarks: correctMarksPerQ,
        incorrectMarks: incorrectMarksPerQ,
        totalMarks: matchedPaper.totalMarks ?? attempt.totalMarks,
        answers: updatedAnswers,
        answered,
        correct,
        partial,
        incorrect,
        score,
        maxScore,
        percentagePct,
        accuracyPct,
      });
    }
  }, [matchedPaper?.id, attempt.id]);

  // Jump to specific question
  const jumpToQuestion = (qNo: number) => {
    setActiveQuestionNo(qNo);
  };

  const filteredQuestionNosSet = useMemo(() => {
    return new Set(filteredQuestions.map((q) => q.questionNo));
  }, [filteredQuestions]);

  // For Markdown paper: filter and sort questions respecting active filters and sortOption!
  // For PDF: "PDF no changes" (PDF remains full booklet)
  const displayedMarkdownQuestions = useMemo(() => {
    const mqMap = new Map<number, ParsedQuestion>();
    markdownQuestions.forEach((mq) => mqMap.set(mq.questionNo, mq));

    // Order matches filteredQuestions which respects both AND filters and sortOption!
    const result: ParsedQuestion[] = [];
    filteredQuestions.forEach((fq) => {
      const mq = mqMap.get(fq.questionNo);
      if (mq) {
        result.push(mq);
      }
    });

    if (
      result.length === 0 &&
      !hasActiveFilters &&
      markdownQuestions.length > 0
    ) {
      return [...markdownQuestions].sort((a, b) => {
        const timeA = attempt.answers?.[a.questionNo]?.timeSpentSeconds || 0;
        const timeB = attempt.answers?.[b.questionNo]?.timeSpentSeconds || 0;
        if (sortOption === "qno_desc") return b.questionNo - a.questionNo;
        if (sortOption === "time_desc") {
          const diff = timeB - timeA;
          return diff !== 0 ? diff : a.questionNo - b.questionNo;
        }
        if (sortOption === "time_asc") {
          const diff = timeA - timeB;
          return diff !== 0 ? diff : a.questionNo - b.questionNo;
        }
        return a.questionNo - b.questionNo;
      });
    }

    return result;
  }, [
    markdownQuestions,
    filteredQuestions,
    hasActiveFilters,
    attempt.answers,
    sortOption,
  ]);

  const syncActiveQuestionToMatches = (matches: QuestionAnswer[]) => {
    if (matches.length > 0) {
      const inMatches = matches.some((q) => q.questionNo === activeQuestionNo);
      if (!inMatches) {
        jumpToQuestion(matches[0].questionNo);
      }
    }
  };

  const handleChangeLogic = (logic: "AND" | "OR") => {
    setFilters((prev) => {
      const next = { ...prev, logic };
      syncActiveQuestionToMatches(getFilteredQuestions(next, sortOption));
      return next;
    });
  };

  const handleToggleOutcome = (
    outcome: "incorrect" | "correct" | "skipped" | "partial",
  ) => {
    setFilters((prev) => {
      const currentOutcomes =
        prev.outcomes && prev.outcomes.length > 0
          ? prev.outcomes
          : prev.outcome
            ? [prev.outcome]
            : [];
      let nextOutcomes: ("incorrect" | "correct" | "skipped" | "partial")[];

      if (prev.logic === "OR") {
        if (currentOutcomes.includes(outcome)) {
          nextOutcomes = currentOutcomes.filter((o) => o !== outcome);
        } else {
          nextOutcomes = [...currentOutcomes, outcome];
        }
      } else {
        if (currentOutcomes.includes(outcome)) {
          nextOutcomes = [];
        } else {
          nextOutcomes = [outcome];
        }
      }

      const next = {
        ...prev,
        outcome: nextOutcomes[0] || null,
        outcomes: nextOutcomes,
      };
      syncActiveQuestionToMatches(getFilteredQuestions(next, sortOption));
      return next;
    });
  };

  const handleToggleConfidence = (
    confidence: "sure" | "50-50" | "guess" | "elimination",
  ) => {
    setFilters((prev) => {
      const currentConfidences =
        prev.confidences && prev.confidences.length > 0
          ? prev.confidences
          : prev.confidence
            ? [prev.confidence]
            : [];
      let nextConfidences: ("sure" | "50-50" | "guess" | "elimination")[];

      if (prev.logic === "OR") {
        if (currentConfidences.includes(confidence)) {
          nextConfidences = currentConfidences.filter((c) => c !== confidence);
        } else {
          nextConfidences = [...currentConfidences, confidence];
        }
      } else {
        if (currentConfidences.includes(confidence)) {
          nextConfidences = [];
        } else {
          nextConfidences = [confidence];
        }
      }

      const next = {
        ...prev,
        confidence:
          (nextConfidences[0] as "sure" | "50-50" | "guess" | "elimination") ||
          null,
        confidences: nextConfidences,
      };
      syncActiveQuestionToMatches(getFilteredQuestions(next, sortOption));
      return next;
    });
  };

  const handleToggleFlagged = () => {
    setFilters((prev) => {
      const next = { ...prev, flagged: !prev.flagged };
      syncActiveQuestionToMatches(getFilteredQuestions(next, sortOption));
      return next;
    });
  };

  const handleToggleSlow = () => {
    setFilters((prev) => {
      const next = { ...prev, slow: !prev.slow };
      syncActiveQuestionToMatches(getFilteredQuestions(next, sortOption));
      return next;
    });
  };

  const handleToggleAltered = () => {
    setFilters((prev) => {
      const next = { ...prev, altered: !prev.altered };
      syncActiveQuestionToMatches(getFilteredQuestions(next, sortOption));
      return next;
    });
  };

  const handleToggleScratchpad = () => {
    setFilters((prev) => {
      const next = { ...prev, hasScratchpad: !prev.hasScratchpad };
      syncActiveQuestionToMatches(getFilteredQuestions(next, sortOption));
      return next;
    });
  };

  const handleToggleEvaluated = () => {
    setFilters((prev) => {
      const next = { ...prev, hasEvaluation: !prev.hasEvaluation };
      syncActiveQuestionToMatches(getFilteredQuestions(next, sortOption));
      return next;
    });
  };

  const handleResetFilters = () => {
    setFilters(EMPTY_FILTER_STATE);
    setSortOption("qno_asc");
    if (questionList.length > 0) {
      jumpToQuestion(1);
    }
  };

  const handleSortChange = (newSort: SortOptionType) => {
    setSortOption(newSort);
    const sorted = getFilteredQuestions(filters, newSort);
    if (sorted.length > 0) {
      setActiveQuestionNo(sorted[0].questionNo);
    }
  };

  const handleApplyTakeawayFilter = (
    tab: FilterTabType,
    filterState?: ReviewFilterState,
  ) => {
    if (filterState) {
      setFilters(filterState);
      syncActiveQuestionToMatches(
        getFilteredQuestions(filterState, sortOption),
      );
    } else {
      if (tab === "all") handleResetFilters();
      else if (tab === "incorrect") handleToggleOutcome("incorrect");
      else if (tab === "correct") handleToggleOutcome("correct");
      else if (tab === "skipped") handleToggleOutcome("skipped");
      else if (tab === "sure") handleToggleConfidence("sure");
      else if (tab === "50-50") handleToggleConfidence("50-50");
      else if (tab === "guess") handleToggleConfidence("guess");
      else if (tab === "slow") handleToggleSlow();
      else if (tab === "altered") handleToggleAltered();
    }
    setMobileEvaluationOpen(false);
  };

  // Next mistake navigation
  const handleJumpToNextMistake = () => {
    if (incorrectQuestionsList.length === 0) return;
    const currentIndex = incorrectQuestionsList.findIndex(
      (q) => q.questionNo > activeQuestionNo,
    );
    if (currentIndex !== -1) {
      jumpToQuestion(incorrectQuestionsList[currentIndex].questionNo);
    } else {
      // Loop back to first mistake
      jumpToQuestion(incorrectQuestionsList[0].questionNo);
    }
  };

  // Next skipped question navigation
  const handleJumpToNextSkipped = () => {
    if (skippedQuestionsList.length === 0) return;
    const currentIndex = skippedQuestionsList.findIndex(
      (q) => q.questionNo > activeQuestionNo,
    );
    if (currentIndex !== -1) {
      jumpToQuestion(skippedQuestionsList[currentIndex].questionNo);
    } else {
      jumpToQuestion(skippedQuestionsList[0].questionNo);
    }
  };

  const currentNavigationList = filteredQuestions;
  const currentNavIndex = currentNavigationList.findIndex(
    (q) => q.questionNo === activeQuestionNo,
  );
  const canNavigatePrev = currentNavIndex > 0;
  const canNavigateNext =
    currentNavIndex !== -1 &&
    currentNavIndex < currentNavigationList.length - 1;

  const handleNavigateNext = () => {
    if (
      currentNavIndex !== -1 &&
      currentNavIndex < currentNavigationList.length - 1
    ) {
      jumpToQuestion(currentNavigationList[currentNavIndex + 1].questionNo);
    } else if (currentNavIndex === -1 && currentNavigationList.length > 0) {
      const nextQ = currentNavigationList.find(
        (q) => q.questionNo > activeQuestionNo,
      );
      if (nextQ) jumpToQuestion(nextQ.questionNo);
    }
  };

  const handleNavigatePrev = () => {
    if (currentNavIndex > 0) {
      jumpToQuestion(currentNavigationList[currentNavIndex - 1].questionNo);
    } else if (currentNavIndex === -1 && currentNavigationList.length > 0) {
      const prevQ = [...currentNavigationList]
        .reverse()
        .find((q) => q.questionNo < activeQuestionNo);
      if (prevQ) jumpToQuestion(prevQ.questionNo);
    }
  };

  const handleToggleReviewed = (qNo: number) => {
    const updatedAnswers = { ...attempt.answers };
    const existing = updatedAnswers[qNo];
    const nextReviewed = !existing?.reviewed;
    if (existing) {
      updatedAnswers[qNo] = {
        ...existing,
        reviewed: nextReviewed,
        reviewedAt: nextReviewed ? new Date().toISOString() : undefined,
      };
    } else {
      updatedAnswers[qNo] = {
        questionNo: qNo,
        selected: null,
        reviewed: nextReviewed,
        reviewedAt: nextReviewed ? new Date().toISOString() : undefined,
      };
    }
    onUpdate({ ...attempt, answers: updatedAnswers });
  };

  // Keyboard navigation shortcuts: J/K for navigating single questions (REVIEW screen only)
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

      if (key === "j" || key === "J" || key === "ArrowLeft") {
        if (isMarkdownPaper && showPaperSplit && reviewViewMode === "all") {
          return;
        }
        if (canNavigatePrev) {
          e.preventDefault();
          handleNavigatePrev();
        }
      } else if (key === "k" || key === "K" || key === "ArrowRight") {
        if (isMarkdownPaper && showPaperSplit && reviewViewMode === "all") {
          return;
        }
        if (canNavigateNext) {
          e.preventDefault();
          handleNavigateNext();
        }
      } else if (
        (key === "ArrowUp" || key === "ArrowDown") &&
        isMarkdownPaper &&
        showPaperSplit &&
        reviewViewMode === "all"
      ) {
        const scroller = reviewSectionRef.current?.querySelector<HTMLElement>(
          "[data-review-scroll-canvas]",
        );
        if (!scroller) return;
        e.preventDefault();
        scroller.scrollBy({
          top: key === "ArrowUp" ? -160 : 160,
          behavior: "smooth",
        });
      } else if (key === "r" || key === "R") {
        e.preventDefault();
        handleToggleReviewed(activeQuestionNo);
      } else if (key === "i" || key === "I" || key === "m" || key === "M") {
        const scroller = reviewSectionRef.current?.querySelector<HTMLElement>(
          "[data-review-scroll-canvas]",
        );
        if (!scroller) return;
        e.preventDefault();
        scroller.scrollBy({
          top: key === "i" || key === "I" ? -160 : 160,
          behavior: "smooth",
        });
      } else if (key === "f" || key === "F") {
        e.preventDefault();
        setFiltersVisible((prev) => {
          const next = !prev;
          if (next) {
            requestAnimationFrame(() => {
              const container = document.getElementById("question-filters");
              const firstFocusable = container?.querySelector<HTMLElement>(
                'button:not([disabled]), [tabindex="0"], select:not([disabled])',
              );
              firstFocusable?.focus();
            });
          }
          return next;
        });
      } else if (
        key === "Escape" &&
        filtersVisible &&
        document.getElementById("question-filters")?.contains(document.activeElement)
      ) {
        e.preventDefault();
        setFiltersVisible(false);
      } else if (
        attempt.category === "prelims" &&
        (() => {
          const a = attempt.answers[activeQuestionNo];
          const isSkipped = !a || !a.selected || !a.selected.trim();
          return a?.isCorrect === false || isSkipped;
        })() &&
        (key === "0" || MISTAKE_CAUSES.some((c) => c.key === key))
      ) {
        e.preventDefault();
        const currentAns = attempt.answers[activeQuestionNo] || {
          questionNo: activeQuestionNo,
          selected: null,
        };
        const matchedCause = MISTAKE_CAUSES.find((c) => c.key === key);
        const normalizedCurrent = normalizeMistakeCause(
          currentAns.mistakeCause,
        );
        const nextCause =
          key === "0" ||
          (matchedCause && normalizedCurrent === matchedCause.label)
            ? undefined
            : matchedCause?.label;
        onUpdate({
          ...attempt,
          answers: {
            ...attempt.answers,
            [activeQuestionNo]: {
              ...currentAns,
              mistakeCause: nextCause,
            },
          },
        });
      } else if (key === "e" || key === "E") {
        const detailsList = Array.from(
          document.querySelectorAll<HTMLDetailsElement>(
            "[data-solution-panel] details",
          ),
        );
        const inspectorToggle = document.querySelector<HTMLButtonElement>(
          "[data-solution-expand-toggle]",
        );
        const hasCollapsedDetails = detailsList.some((d) => !d.open);
        const isInspectorCollapsed =
          inspectorToggle?.getAttribute("aria-expanded") === "false";
        if (detailsList.length === 0 && !inspectorToggle) return;
        e.preventDefault();
        const shouldOpen = hasCollapsedDetails || isInspectorCollapsed;
        for (const d of detailsList) {
          d.open = shouldOpen;
        }
        if (inspectorToggle) {
          setSolutionExpandSignal((prev) => ({
            open: shouldOpen,
            seq: (prev?.seq ?? 0) + 1,
          }));
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    activeQuestionNo,
    canNavigateNext,
    canNavigatePrev,
    handleNavigateNext,
    handleNavigatePrev,
    handleToggleReviewed,
    isMarkdownPaper,
    showPaperSplit,
    reviewViewMode,
    filtersVisible,
    attempt,
    onUpdate,
  ]);

  // Note update handler
  const handleSaveQuestionNote = (qNo: number, noteText: string) => {
    const updatedAnswers = { ...attempt.answers };
    if (updatedAnswers[qNo]) {
      updatedAnswers[qNo] = { ...updatedAnswers[qNo], note: noteText };
    } else {
      updatedAnswers[qNo] = {
        questionNo: qNo,
        selected: null,
        note: noteText,
      };
    }
    onUpdate({ ...attempt, answers: updatedAnswers });
  };

  // Evaluation comment handler
  const handleSaveEvaluationComment = (qNo: number, comment: string) => {
    const updatedAnswers = { ...attempt.answers };
    const timestamp = new Date().toISOString();
    if (updatedAnswers[qNo]) {
      updatedAnswers[qNo] = {
        ...updatedAnswers[qNo],
        evaluationComment: comment,
        evaluationSource: updatedAnswers[qNo].evaluationSource || "manual",
        evaluationUpdatedAt: timestamp,
      };
    } else {
      updatedAnswers[qNo] = {
        questionNo: qNo,
        selected: null,
        evaluationComment: comment,
        evaluationSource: "manual",
        evaluationUpdatedAt: timestamp,
      };
    }
    onUpdate({ ...attempt, answers: updatedAnswers });
  };

  // Batch evaluation comments handler
  const handleApplyBatchEvaluations = (
    results: Array<{ questionNo: number; comment: string }>,
  ) => {
    const updatedAnswers = { ...attempt.answers };
    const timestamp = new Date().toISOString();
    for (const { questionNo, comment } of results) {
      if (updatedAnswers[questionNo]) {
        updatedAnswers[questionNo] = {
          ...updatedAnswers[questionNo],
          evaluationComment: comment,
          evaluationSource: "ai",
          evaluationUpdatedAt: timestamp,
        };
      } else {
        updatedAnswers[questionNo] = {
          questionNo,
          selected: null,
          evaluationComment: comment,
          evaluationSource: "ai",
          evaluationUpdatedAt: timestamp,
        };
      }
    }
    onUpdate({ ...attempt, answers: updatedAnswers });
  };

  // Launch targeted mistake re-test session
  const handleStartMistakeReTest = (
    selectedQuestions: QuestionAnswer[],
    mode: "practice" | "mock",
    shuffle = false,
  ) => {
    if (!matchedPaper || selectedQuestions.length === 0) return;
    const retestPaper = createMistakeReTestPaper(
      matchedPaper,
      selectedQuestions,
    );
    saveEphemeralPracticePaper(retestPaper);
    if (shuffle) {
      router.push(
        `/exam?paperId=${encodeURIComponent(retestPaper.id)}&mode=${mode}&shuffle=1`,
      );
      return;
    }
    handleStartExam(retestPaper, mode);
  };

  // General note handler
  const handleSaveGeneralNote = (generalNotes: string) => {
    onUpdate({ ...attempt, generalNotes });
  };

  // Attach or replace answer booklet PDF/images from Review screen
  const handleUploadSubmission = async (files: FileList) => {
    if (isUploadingSubmission || files.length === 0) return;
    setIsUploadingSubmission(true);
    setUploadSubmissionError(null);
    try {
      const uploaded = await uploadSubmissionFiles(Array.from(files));
      if (!uploaded.primaryUrl) {
        throw new Error("Upload completed without returning a file URL.");
      }
      const baseNext: Attempt = {
        ...attempt,
        userSubmissionPdfUrl: uploaded.primaryUrl,
        userSubmissionPageUrls: uploaded.pageUrls,
      };
      if (isSubjectiveAttempt) {
        const m = computeSubjectiveAttemptMetrics(baseNext, matchedPaper);
        onUpdate({
          ...baseNext,
          totalMarks: m.maxScore,
          answered: m.answered,
          correct: m.strongCount,
          partial: m.partialCount,
          incorrect: m.needsWorkCount,
          unattempted: m.unattempted,
          score: m.score,
          maxScore: m.maxScore,
          percentagePct: m.percentagePct,
          accuracyPct: m.attemptYieldPct,
        });
      } else {
        onUpdate(baseNext);
      }
    } catch (err: any) {
      setUploadSubmissionError(
        err?.message || "Failed to upload answer booklet. Please try again.",
      );
    } finally {
      setIsUploadingSubmission(false);
    }
  };

  const commitSubjectiveAttemptAnswers = (
    updatedAnswers: Record<number, QuestionAnswer>,
  ) => {
    const nextAttempt = { ...attempt, answers: updatedAnswers };
    const m = computeSubjectiveAttemptMetrics(nextAttempt, matchedPaper);
    onUpdate({
      ...nextAttempt,
      correctMarks: 0,
      incorrectMarks: 0,
      totalMarks: m.maxScore,
      answered: m.answered,
      correct: m.strongCount,
      partial: m.partialCount,
      incorrect: m.needsWorkCount,
      unattempted: m.unattempted,
      score: m.score,
      maxScore: m.maxScore,
      percentagePct: m.percentagePct,
      accuracyPct: m.attemptYieldPct,
    });
  };

  // Subjective self-assessment scoring
  const handleSetSubjectiveAssessment = (
    qNo: number,
    assessment: SubjectiveAssessment,
    subjectiveMarks?: number,
  ) => {
    const updatedAnswers = { ...attempt.answers };
    const currentAnswer = updatedAnswers[qNo] || {
      questionNo: qNo,
      selected: null,
    };
    const qMax = getFullMarks(qNo);

    if (isSubjectiveAttempt) {
      const explicitMax = getExplicitSubjectiveQuestionMaxMarks(
        qNo,
        matchedPaper,
      );
      const effectiveQMax = explicitMax ?? qMax;
      const rawMarks =
        assessment === "no-attempt"
          ? 0
          : subjectiveMarks !== undefined
            ? explicitMax !== undefined
              ? Math.min(explicitMax, Math.max(0, Number(subjectiveMarks) || 0))
              : Math.max(0, Number(subjectiveMarks) || 0)
            : assessment === "strong"
              ? explicitMax !== undefined
                ? explicitMax
                : currentAnswer.subjectiveMarks !== undefined &&
                    currentAnswer.subjectiveMarks > 0
                  ? currentAnswer.subjectiveMarks
                  : effectiveQMax
              : assessment === "partial"
                ? currentAnswer.subjectiveMarks !== undefined &&
                  currentAnswer.subjectiveMarks > 0 &&
                  (explicitMax === undefined ||
                    currentAnswer.subjectiveMarks < explicitMax)
                  ? currentAnswer.subjectiveMarks
                  : Math.round(effectiveQMax * 0.5 * 100) / 100
                : currentAnswer.subjectiveAssessment === "needs-work"
                  ? (currentAnswer.subjectiveMarks ?? 0)
                  : 0;
      const resolvedMarks = Number(rawMarks.toFixed(6));

      updatedAnswers[qNo] = {
        ...currentAnswer,
        selected:
          assessment === "no-attempt"
            ? null
            : currentAnswer.selected || "attempted",
        subjectiveAssessment: assessment,
        subjectiveMarks: resolvedMarks,
        maxMarks: explicitMax,
        isCorrect: null,
      };

      commitSubjectiveAttemptAnswers(updatedAnswers);
      return;
    }

    const correctMarksPerQ =
      matchedPaper?.correctMarks !== undefined &&
      Number(matchedPaper.correctMarks) > 0
        ? Number(matchedPaper.correctMarks)
        : (attempt.correctMarks ?? 2.0);
    const incorrectMarksPerQ =
      matchedPaper?.incorrectMarks !== undefined &&
      Number(matchedPaper.incorrectMarks) >= 0
        ? Number(matchedPaper.incorrectMarks)
        : attempt.incorrectMarks !== undefined &&
            Number(attempt.incorrectMarks) >= 0
          ? Number(attempt.incorrectMarks)
          : 0.667;

    updatedAnswers[qNo] = {
      ...currentAnswer,
      selected: isClozeQuestion(qNo)
        ? currentAnswer.selected
        : assessment === "no-attempt"
          ? null
          : currentAnswer.selected || "attempted",
      subjectiveAssessment: assessment,
      subjectiveMarks:
        assessment === "partial"
          ? (subjectiveMarks ??
            currentAnswer.subjectiveMarks ??
            getFullMarks(qNo) * 0.5)
          : undefined,
      isCorrect:
        assessment === "strong"
          ? true
          : assessment === "needs-work"
            ? false
            : null,
    };

    const allAnswers = Object.values(updatedAnswers);
    const attemptedAnswers = allAnswers.filter((a) => isQuestionAnswered(a));
    const score =
      Math.round(
        allAnswers.reduce((total, answer) => {
          if (isAssessmentQuestion(answer.questionNo)) {
            return isQuestionAnswered(answer)
              ? total +
                  getAssessmentMarks(
                    answer.questionNo,
                    answer.subjectiveAssessment,
                    answer.subjectiveMarks,
                  )
              : total;
          }
          if (answer.isCorrect === true) return total + correctMarksPerQ;
          if (answer.isCorrect === false) return total - incorrectMarksPerQ;
          return total;
        }, 0) * 100,
      ) / 100;

    const maxScore =
      effectiveMaxScore ||
      matchedPaper?.totalMarks ||
      attempt.maxScore ||
      attempt.totalMarks ||
      0;
    const answered = attemptedAnswers.length;
    const subjectivePoints = attemptedAnswers.reduce(
      (total, answer) =>
        total +
        (isAssessmentQuestion(answer.questionNo) && answer.subjectiveAssessment
          ? SUBJECTIVE_ASSESSMENT_META[answer.subjectiveAssessment].fraction
          : answer.isCorrect === true
            ? 1
            : 0),
      0,
    );

    onUpdate({
      ...attempt,
      correctMarks: correctMarksPerQ,
      incorrectMarks: incorrectMarksPerQ,
      totalMarks: matchedPaper?.totalMarks ?? attempt.totalMarks,
      answers: updatedAnswers,
      answered,
      correct: allAnswers.filter((answer) =>
        isAssessmentQuestion(answer.questionNo)
          ? isQuestionAnswered(answer) &&
            answer.subjectiveAssessment === "strong"
          : answer.isCorrect === true,
      ).length,
      partial: allAnswers.filter(
        (answer) =>
          isAssessmentQuestion(answer.questionNo) &&
          isQuestionAnswered(answer) &&
          answer.subjectiveAssessment === "partial",
      ).length,
      incorrect: allAnswers.filter((answer) =>
        isAssessmentQuestion(answer.questionNo)
          ? isQuestionAnswered(answer) &&
            answer.subjectiveAssessment === "needs-work"
          : answer.isCorrect === false,
      ).length,
      unattempted: Math.max(0, attempt.totalQuestions - answered),
      score: Number(score.toFixed(2)),
      maxScore: Number(maxScore.toFixed(2)),
      percentagePct:
        maxScore > 0 ? Math.round((score / maxScore) * 100 * 10) / 10 : 0,
      accuracyPct:
        answered > 0
          ? Math.round((subjectivePoints / answered) * 100 * 10) / 10
          : 0,
    });
  };

  // Scroll to top on first mount
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [attempt.id]);

  return (
    <div className="h-screen h-[100dvh] bg-slate-100/60 text-slate-900 flex flex-col font-sans overflow-hidden">
      {/* 1. Sticky Header Bar */}
      <ReviewHeader
        filterControl={
          <button
            type="button"
            aria-expanded={filtersVisible}
            aria-controls="question-filters"
            aria-label={filtersVisible ? "Close filters" : "Filters"}
            onClick={() => {
              setMobileEvaluationOpen(false);
              setFiltersVisible((open) => !open);
            }}
            className={`inline-flex justify-center items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-all cursor-pointer shadow-2xs shrink-0 max-xl:min-h-10 max-xl:text-sm ${filtersVisible || hasActiveFilters ? "border-indigo-200 bg-indigo-50 text-indigo-700" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900"}`}
          >
            <ListFilter size={16} />
            <span className="hidden sm:inline">
              {filtersVisible ? "Close filters" : "Filters"}
            </span>
            {hasActiveFilters && (
              <span className="text-xs tabular-nums">
                {filteredQuestions.length}
              </span>
            )}
          </button>
        }
        attempt={normalizedAttempt}
        displayPaperTitle={displayPaperTitle}
        matchedPaper={matchedPaper}
        paperDeleted={!matchedPaper}
        canPreviewPaper={canPreviewPaper}
        showPaperSplit={showPaperSplit}
        onTogglePaperSplit={() => {
          setShowPaperSplit(!showPaperSplit);
        }}
        onBack={onBack}
        onDelete={onDelete}
        onReattempt={
          matchedPaper ? () => handleStartExam(matchedPaper, "mock") : undefined
        }
        onOpenMistakeReTest={
          !isSubjectiveAttempt &&
          matchedPaper &&
          incorrectQuestionsList.length > 0
            ? () => setRetestModalOpen(true)
            : undefined
        }
        mistakeCount={incorrectQuestionsList.length}
        onOpenBatchEvaluation={() => setBatchEvalModalOpen(true)}
        onOpenSolutionModal={
          matchedPaper?.exsUrl ? () => setSolutionModalOpen(true) : undefined
        }
        onOpenSubmissionModal={
          attempt.userSubmissionPdfUrl
            ? () => setSubmissionModalOpen(true)
            : undefined
        }
        onUploadSubmission={handleUploadSubmission}
        isUploadingSubmission={isUploadingSubmission}
        effectiveMaxScore={effectiveMaxScore}
        onRefresh={handleRefreshReview}
        isRefreshing={isRefreshing}
      />

      {uploadSubmissionError && (
        <div className="screen-only bg-rose-50 border-b border-rose-200 px-4 py-2 text-xs text-rose-800 flex items-center justify-between">
          <span>{uploadSubmissionError}</span>
          <button
            type="button"
            onClick={() => setUploadSubmissionError(null)}
            className="font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Multi-Attempt History Switcher Strip */}
      {totalRelatedAttempts > 1 && (
        <div className="screen-only border-b border-indigo-100 bg-indigo-50/70 px-3 sm:px-6 py-1.5 flex items-center justify-between gap-2 shrink-0 text-xs shadow-2xs z-20">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="flex h-4.5 w-4.5 items-center justify-center rounded-md bg-indigo-600 text-white text-[10px] font-bold shrink-0">
              {currentAttemptIndex >= 0 ? currentAttemptIndex + 1 : "?"}
            </span>
            <span className="text-xs font-semibold text-slate-800 truncate">
              <span className="hidden sm:inline">Attempt </span>#
              {currentAttemptIndex >= 0 ? currentAttemptIndex + 1 : 1} of{" "}
              {totalRelatedAttempts}
            </span>
          </div>

          {/* Quick Switch Attempt Pills */}
          <div className="flex items-center gap-1.5 shrink-0 overflow-x-auto py-0.5">
            {relatedAttempts.map((rel, idx) => {
              const isCurrent = rel.id === attempt.id;
              return (
                <button
                  key={rel.id}
                  onClick={() => {
                    if (!isCurrent) {
                      handleSwitchAttempt(rel);
                    }
                  }}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-bold transition-all cursor-pointer shrink-0 ${
                    isCurrent
                      ? "bg-indigo-600 text-white shadow-xs"
                      : "bg-white border border-slate-200 text-slate-700 hover:border-indigo-300 hover:text-indigo-600 shadow-2xs"
                  }`}
                  title={`Switch to Attempt #${idx + 1}`}
                >
                  <span>#{idx + 1}</span>
                  <span
                    className={`text-[10px] font-mono ${
                      isCurrent ? "text-indigo-100" : "text-slate-500"
                    }`}
                  >
                    ({formatReviewNumber(rel.score)} pts)
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <button
        type="button"
        aria-expanded={mobileEvaluationOpen}
        aria-controls="attempt-evaluation"
        onClick={() => setMobileEvaluationOpen((open) => !open)}
        className="lg:hidden flex items-center justify-between gap-2 shrink-0 min-h-11 px-3 py-2 text-xs bg-white border-b border-slate-200"
      >
        <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1 tabular-nums">
          <strong>
            {formatReviewNumber(normalizedAttempt.score)} / {effectiveMaxScore}
          </strong>
          <span>{scorePct}%</span>
          <span className="text-slate-600">
            {normalizedAttempt.examType === "subjective" ||
            normalizedAttempt.category === "mains"
              ? normalizedAttempt.answered + " attempted"
              : formatReviewNumber(normalizedAttempt.accuracyPct) +
                "% accuracy"}
          </span>
          {cutoffVerdict.hasCutoff && (
            <span
              className={`rounded px-1.5 py-0.5 ${cutoffVerdict.statusColor}`}
            >
              {cutoffVerdict.status}
            </span>
          )}
        </span>
        <span className="inline-flex items-center gap-1 shrink-0 font-semibold text-indigo-700">
          {mobileEvaluationOpen ? "Back to Q" + activeQuestionNo : "Evaluation"}
          <ChevronDown
            size={14}
            className={mobileEvaluationOpen ? "rotate-180" : ""}
          />
        </span>
      </button>

      <main className="mx-auto w-full max-w-[1720px] flex-1 min-h-0 px-3 py-3 sm:px-5 lg:py-4">
        <div className="h-full min-h-0 lg:grid lg:grid-cols-[minmax(0,1fr)_clamp(22rem,29vw,28rem)] lg:gap-4">
          <section
            ref={reviewSectionRef}
            aria-label="Question review"
            className={`min-w-0 flex-col h-full min-h-0 space-y-2.5 ${mobileEvaluationOpen ? "hidden lg:flex" : "flex"}`}
          >
            {/* Filter Bar: on top of the left panel (fixed, never scrolls) */}
            <div
              id="question-filters"
              hidden={!filtersVisible}
              className="w-full shrink-0 max-h-[35dvh] overflow-auto"
            >
              <QuestionFilterBar
                filters={filters}
                onToggleOutcome={handleToggleOutcome}
                onToggleFlagged={handleToggleFlagged}
                onToggleConfidence={handleToggleConfidence}
                onToggleSlow={handleToggleSlow}
                onToggleAltered={handleToggleAltered}
                onToggleScratchpad={handleToggleScratchpad}
                onToggleEvaluated={handleToggleEvaluated}
                onResetFilters={handleResetFilters}
                counts={{
                  all: questionList.length,
                  correct: normalizedAttempt.correct,
                  partial: normalizedAttempt.partial ?? 0,
                  incorrect: normalizedAttempt.incorrect,
                  skipped: normalizedAttempt.unattempted,
                  flagged: flaggedQuestions.length,
                  altered: alteredQuestions.length,
                  slow: slowQuestions.length,
                  sure: sureQuestions.length,
                  sureCorrect: sureQuestions.filter(
                    (q) => q.selected && q.isCorrect === true,
                  ).length,
                  fiftyFifty: fiftyFiftyQuestions.length,
                  fiftyFiftyCorrect: fiftyFiftyQuestions.filter(
                    (q) => q.selected && q.isCorrect === true,
                  ).length,
                  elimination: eliminationQuestions.length,
                  eliminationCorrect: eliminationQuestions.filter(
                    (q) => q.selected && q.isCorrect === true,
                  ).length,
                  guess: guessQuestions.length,
                  guessCorrect: guessQuestions.filter(
                    (q) => q.selected && q.isCorrect === true,
                  ).length,
                  hasScratchpad: questionList.filter((q) =>
                    Boolean(q.note && q.note.trim().length > 0),
                  ).length,
                  hasEvaluation: evaluationCount,
                }}
                sortOption={sortOption}
                onChangeSort={handleSortChange}
                filteredCount={filteredQuestions.length}
                onChangeLogic={handleChangeLogic}
                isSubjective={isSubjectiveAttempt}
              />
            </div>

            {attempt.category === "prelims" &&
              !(hasActiveFilters && filteredQuestions.length === 0) &&
              (() => {
                const a = attempt.answers[activeQuestionNo];
                const isSkipped = !a || !a.selected || !a.selected.trim();
                return a?.isCorrect === false || isSkipped;
              })() &&
              (() => {
                const currentAns = attempt.answers[activeQuestionNo] || {
                  questionNo: activeQuestionNo,
                  selected: null,
                };
                const activeCause = normalizeMistakeCause(
                  currentAns.mistakeCause,
                );
                const detected = mistakeSignal(currentAns);
                const setCause = (cause?: string) => {
                  onUpdate({
                    ...attempt,
                    answers: {
                      ...attempt.answers,
                      [activeQuestionNo]: {
                        ...currentAns,
                        mistakeCause:
                          activeCause === cause ? undefined : cause,
                      },
                    },
                  });
                };
                return (
                  <div
                    role="group"
                    aria-label="Mistake pattern"
                    className="flex flex-wrap items-center gap-1.5 text-xs"
                  >
                    <span className="text-[11px] font-semibold text-slate-500 mr-0.5">
                      Mistake pattern:
                    </span>
                    {MISTAKE_CAUSES.map((cause) => {
                      const isActive = activeCause === cause.label;
                      const [coversText, fixText] = cause.hint.split(" — ");
                      return (
                        <div key={cause.label} className="relative group/chip">
                          <button
                            type="button"
                            onClick={() => setCause(cause.label)}
                            aria-pressed={isActive}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium transition-all cursor-pointer ${
                              isActive
                                ? "border-indigo-600 bg-indigo-600 text-white shadow-xs"
                                : "border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/60"
                            }`}
                          >
                            <kbd
                              className={`inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded text-[10px] font-mono font-bold ${
                                isActive
                                  ? "bg-indigo-500 text-white"
                                  : "bg-slate-100 text-slate-500 border border-slate-200"
                              }`}
                            >
                              {cause.key}
                            </kbd>
                            <span>{cause.label}</span>
                          </button>
                          <div
                            role="tooltip"
                            className="pointer-events-none invisible opacity-0 group-hover/chip:visible group-hover/chip:opacity-100 group-focus-within/chip:visible group-focus-within/chip:opacity-100 transition-opacity duration-100 absolute left-0 top-full mt-1.5 z-40 w-64 rounded-xl bg-slate-900 px-3 py-2 text-left text-xs leading-snug text-white shadow-xl border border-slate-700"
                          >
                            <div className="flex items-center justify-between gap-2 font-semibold text-white">
                              <span>{cause.label}</span>
                              <span className="font-mono text-[10px] text-slate-300 bg-slate-800 px-1.5 py-0.5 rounded">
                                Key {cause.key}
                              </span>
                            </div>
                            <p className="mt-1 text-[11px] text-slate-300">
                              {coversText}
                            </p>
                            {fixText && (
                              <p className="mt-1 text-[11px] font-medium text-emerald-300">
                                Fix: {fixText}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {!activeCause && detected && (
                      <span className="ml-1 text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200/80 px-2 py-0.5 rounded-full">
                        Detected: {detected}
                      </span>
                    )}
                    {activeCause && (
                      <button
                        type="button"
                        onClick={() => setCause(undefined)}
                        title="Press 0 to clear"
                        className="ml-0.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium text-slate-500 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <kbd className="text-[10px] font-mono px-1 rounded bg-slate-100 border border-slate-200">
                          0
                        </kbd>
                        Clear
                      </button>
                    )}
                  </div>
                );
              })()}

            {/* Paper Preview Panel (PDF Booklet or Markdown Paper) */}
            {showPaperSplit && canPreviewPaper ? (
              <div className="w-full flex-1 min-h-0 flex flex-col">
                <PaperPreviewPanel
                  matchedPaper={matchedPaper}
                  isMarkdownPaper={isMarkdownPaper}
                  markdownQuestions={displayedMarkdownQuestions}
                  markdownHeader={markdownHeader}
                  answers={synchronizedAnswers}
                  onToggleReviewed={handleToggleReviewed}
                  activeQuestionNo={activeQuestionNo}
                  onSelectQuestion={jumpToQuestion}
                  onClose={() => {
                    setShowPaperSplit(false);
                  }}
                  hasActiveFilters={hasActiveFilters}
                  onResetFilters={handleResetFilters}
                  viewMode={reviewViewMode}
                  onViewModeChange={setReviewViewMode}
                  attemptFallbackData={{
                    paperId: attempt.paperId,
                    paperLabel: attempt.paperLabel,
                    totalQuestions: attempt.totalQuestions,
                    maxScore: attempt.maxScore,
                    correctMarks: attempt.correctMarks,
                    incorrectMarks: attempt.incorrectMarks,
                  }}
                />
              </div>
            ) : hasActiveFilters && filteredQuestions.length === 0 ? (
              <div className="w-full flex-1 min-h-0 flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-3.5 overflow-y-auto">
                <div className="h-12 w-12 rounded-full bg-slate-100 flex items-center justify-center mx-auto text-slate-400">
                  <RotateCcw className="h-5 w-5 text-slate-500" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm font-bold text-slate-800">
                    No matching questions
                  </h4>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto">
                    No questions match the active filter combination.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs cursor-pointer transition-colors"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Filters</span>
                </button>
              </div>
            ) : (
              /* Question Inspector (When paper preview is toggled off) */
              <div className="w-full flex-1 min-h-0 flex flex-col">
                <QuestionInspector
                  question={currentQuestionAnswer}
                  parsedQuestion={currentParsedQuestion}
                  totalQuestions={questionList.length}
                  isAssessmentQuestion={isAssessmentQuestion}
                  isClozeQuestion={isClozeQuestion}
                  getFullMarks={getFullMarks}
                  incorrectMarksPerQ={attempt.incorrectMarks ?? 0.667}
                  onSaveQuestionNote={handleSaveQuestionNote}
                  onToggleReviewed={handleToggleReviewed}
                  onSaveEvaluationComment={handleSaveEvaluationComment}
                  onSetSubjectiveAssessment={handleSetSubjectiveAssessment}
                  onNavigatePrev={handleNavigatePrev}
                  onNavigateNext={handleNavigateNext}
                  onJumpToNextMistake={handleJumpToNextMistake}
                  onJumpToNextSkipped={handleJumpToNextSkipped}
                  hasNextMistake={incorrectQuestionsList.length > 0}
                  hasNextSkipped={skippedQuestionsList.length > 0}
                  canPreviewPaper={canPreviewPaper}
                  showPaperSplit={showPaperSplit}
                  onTogglePaperSplit={() => setShowPaperSplit(!showPaperSplit)}
                  solutionExpandSignal={solutionExpandSignal}
                  isSubjective={isSubjectiveAttempt}
                  hasSubmissionFile={hasSubmissionFile}
                />
              </div>
            )}
          </section>

          <aside
            id="attempt-evaluation"
            aria-label="Attempt evaluation"
            className={`min-w-0 flex-col h-full min-h-0 gap-3 overflow-y-auto scrollbar-thin ${mobileEvaluationOpen ? "flex" : "hidden lg:flex"}`}
          >
            <div className="shrink-0">
              <ReviewScoreHero
                attempt={normalizedAttempt}
                questions={questionList}
                effectiveMaxScore={effectiveMaxScore}
                scorePct={scorePct}
                evaluationCount={evaluationCount}
                grossCorrectMarks={grossCorrectMarks}
                negativePenaltyMarks={negativePenaltyMarks}
                netAlterationMarks={netAlterationMarks}
                avgTimePerQ={avgTimePerQ}
                cutoffVerdict={cutoffVerdict}
                topTakeaways={topTakeaways}
                onSelectFilter={handleApplyTakeawayFilter}
                formatReviewNumber={formatReviewNumber}
                includedInOverallDashboard={isAttemptIncludedInSubjectiveDashboard(
                  attempt,
                  matchedPaper,
                )}
                onToggleSubjectiveDashboard={(included) =>
                  onUpdate({
                    ...attempt,
                    includeInSubjectiveDashboard: included,
                  })
                }
              />
            </div>

            <div className="shrink-0">
              <QuestionPalette
                questions={questionList}
                activeQuestionNo={activeQuestionNo}
                onSelectQuestion={(qNo) => {
                  if (hasActiveFilters && !filteredQuestionNosSet.has(qNo))
                    handleResetFilters();
                  jumpToQuestion(qNo);
                }}
                isAssessmentQuestion={isAssessmentQuestion}
                isClozeQuestion={isClozeQuestion}
                isMarkdownPaper={isMarkdownPaper}
                markdownQuestions={markdownQuestions}
                onSaveQuestionNote={handleSaveQuestionNote}
                onToggleReviewed={handleToggleReviewed}
                onSaveEvaluationComment={handleSaveEvaluationComment}
                onSetSubjectiveAssessment={handleSetSubjectiveAssessment}
                onNavigatePrev={handleNavigatePrev}
                onNavigateNext={handleNavigateNext}
                onJumpToNextMistake={handleJumpToNextMistake}
                onJumpToNextSkipped={handleJumpToNextSkipped}
                hasNextMistake={incorrectQuestionsList.length > 0}
                hasNextSkipped={skippedQuestionsList.length > 0}
                canNavigatePrev={canNavigatePrev}
                canNavigateNext={canNavigateNext}
                incorrectMarksPerQ={attempt.incorrectMarks ?? 0.667}
                getFullMarks={getFullMarks}
                filteredQuestionNos={filteredQuestionNosSet}
                hasActiveFilters={hasActiveFilters}
                isSubjective={isSubjectiveAttempt}
                hasSubmissionFile={hasSubmissionFile}
              />
            </div>

            <div className="shrink-0">
              <GeneralNotesCard
                initialNotes={attempt.generalNotes}
                onSaveNotes={handleSaveGeneralNote}
              />
            </div>
          </aside>
        </div>
      </main>

      {/* Solution Key Modal */}
      <DetailedSolutionModal
        isOpen={solutionModalOpen}
        onClose={() => setSolutionModalOpen(false)}
        pdfUrl={matchedPaper?.exsUrl}
        paperTitle={`${displayPaperTitle} - Official Solution Key`}
      />

      {/* Scanned Booklet Modal */}
      <DetailedSolutionModal
        isOpen={submissionModalOpen}
        onClose={() => setSubmissionModalOpen(false)}
        pdfUrl={attempt.userSubmissionPdfUrl}
        pageUrls={attempt.userSubmissionPageUrls}
        paperTitle={`${displayPaperTitle} - Handwritten Answer Copy`}
      />

      {/* Batch AI Evaluation Modal */}
      <BatchEvaluationModal
        isOpen={batchEvalModalOpen}
        onClose={() => setBatchEvalModalOpen(false)}
        attempt={normalizedAttempt}
        questions={questionList}
        parsedQuestions={markdownQuestions}
        paperExplanations={matchedPaper?.explanations}
        onApplyBatchEvaluations={handleApplyBatchEvaluations}
      />

      {/* Mistake Re-Test Modal */}
      {matchedPaper && (
        <MistakeReTestModal
          isOpen={retestModalOpen}
          onClose={() => setRetestModalOpen(false)}
          matchedPaper={matchedPaper}
          incorrectQuestions={incorrectQuestionsList}
          skippedQuestions={skippedQuestionsList}
          onStartReTest={handleStartMistakeReTest}
        />
      )}
    </div>
  );
}
