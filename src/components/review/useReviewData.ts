import { reviewMarks } from "../../lib/markDisplay";
import { useMemo } from "react";
import {
  Attempt,
  QuestionAnswer,
  QuestionPaper,
  ParsedQuestion,
  SubjectiveAssessment,
} from "../../lib/types";
import {
  formatTimeSeconds,
  getPaperDisplayTitle,
  formatCustomIdentifier,
} from "../../lib/defaults";
import {
  extractExplicitPyqFromExplanation,
  hydratePaperParsedQuestions,
  parseQuestionnaireMarkdown,
  parseMarkdownHeader,
  ParsedMarkdownHeader,
} from "../../lib/markdownPaperParser";
import { getCustomPapers, getEphemeralPracticePaper } from "../../lib/storage";
import {
  computeSubjectiveAttemptMetrics,
  getExplicitSubjectiveQuestionMaxMarks,
  getSubjectiveQuestionMaxMarks,
  getSubjectiveQuestionScoredMarks,
  isSubjectiveQuestionAttempted,
  resolveSubjectivePaperTotalMarks,
} from "../../lib/subjective";
import {
  CutoffVerdict,
  TakeawayItem,
  FilterTabType,
  SortOptionType,
  ReviewFilterState,
} from "./reviewTypes";

// ─── Paper matching ────────────────────────────────────────────────────────────

function matchPaper(
  attempt: Attempt,
  papers: QuestionPaper[],
): QuestionPaper | undefined {
  const byId = papers.find(
    (p) =>
      p.id === attempt.paperId ||
      p.id.toLowerCase() === (attempt.paperId || "").toLowerCase(),
  );
  if (byId) return byId;

  if (
    attempt.paperId?.startsWith("custom_") ||
    attempt.paperId?.startsWith("topic-practice-") ||
    attempt.paperId?.startsWith("retest-")
  ) {
    const customPapers = getCustomPapers();
    const customMatch = customPapers.find(
      (p) =>
        p.id === attempt.paperId ||
        p.id.toLowerCase() === (attempt.paperId || "").toLowerCase(),
    );
    if (customMatch) return customMatch;

    const ephemeralMatch = getEphemeralPracticePaper(attempt.paperId);
    if (ephemeralMatch) return ephemeralMatch;
  }

  if (!attempt.paperId?.startsWith("custom_")) {
    const canonicalMatch = papers.find(
      (p) =>
        p.id
          .toLowerCase()
          .replace(/general_studies_paper_i(i?)/, (_, g) =>
            g ? "gsii_csat" : "gs_i",
          ) === (attempt.paperId || "").toLowerCase(),
    );
    if (canonicalMatch) return canonicalMatch;

    if (attempt.paperLabel) {
      const byLabel = papers.find(
        (p) => p.label.toLowerCase() === attempt.paperLabel.toLowerCase(),
      );
      if (byLabel) return byLabel;
    }
  }
  return undefined;
}

function resolveDisplayTitle(
  attempt: Attempt,
  matchedPaper?: QuestionPaper,
): string {
  if (matchedPaper) return getPaperDisplayTitle(matchedPaper);
  if (attempt.paperId?.startsWith("custom_")) {
    const fromId = formatCustomIdentifier(attempt.paperId);
    if (fromId) return fromId;
  }
  if (
    attempt.paperLabel &&
    !attempt.paperLabel.match(
      /^\d{4}\s*[-–—]\s*(GS\s*I|GS\s*II\s*CSAT|Mains.*)$/i,
    )
  ) {
    return attempt.paperLabel;
  }
  const fromId = formatCustomIdentifier(attempt.paperId);
  if (fromId) return fromId;
  return attempt.paperLabel || "Assessment Report";
}

function resolveMaxScore(
  attempt: Attempt,
  matchedPaper?: QuestionPaper,
): number {
  const isSubjective =
    attempt.examType === "subjective" ||
    matchedPaper?.examType === "subjective";
  if (isSubjective) {
    return resolveSubjectivePaperTotalMarks(
      matchedPaper?.parsedQuestions,
      matchedPaper?.totalMarks || attempt.totalMarks || attempt.maxScore,
      Math.max(attempt.totalQuestions || 0, matchedPaper?.totalQuestions || 0),
    );
  }

  const calculatedMax =
    attempt.totalQuestions > 0 &&
    attempt.correctMarks &&
    attempt.correctMarks > 0
      ? Math.round(attempt.totalQuestions * attempt.correctMarks * 100) / 100
      : null;

  if (matchedPaper?.totalMarks && matchedPaper.totalMarks > 0) {
    if (
      calculatedMax &&
      matchedPaper.totalMarks === 200 &&
      calculatedMax !== 200
    )
      return calculatedMax;
    return matchedPaper.totalMarks;
  }
  if (calculatedMax && (attempt.maxScore === 200 || !attempt.maxScore))
    return calculatedMax;
  if (attempt.totalMarks && attempt.totalMarks > 0) {
    if (calculatedMax && attempt.totalMarks === 200 && calculatedMax !== 200)
      return calculatedMax;
    return attempt.totalMarks;
  }
  if (calculatedMax) return calculatedMax;
  return attempt.maxScore || 200;
}

// ─── Hook ──────────────────────────────────────────────────────────────────────

export function useReviewData(attempt: Attempt, papers: QuestionPaper[]) {
  // Paper matching (always hydrate missing paper-setter maxMarks/wordLimit from markdown/instructions)
  const rawMatchedPaper = useMemo(
    () => matchPaper(attempt, papers),
    [papers, attempt.paperId, attempt.paperLabel],
  );
  const matchedPaper = useMemo(() => {
    if (!rawMatchedPaper) return undefined;
    const hydratedQs = hydratePaperParsedQuestions(rawMatchedPaper);
    return hydratedQs !== rawMatchedPaper.parsedQuestions
      ? { ...rawMatchedPaper, parsedQuestions: hydratedQs }
      : rawMatchedPaper;
  }, [rawMatchedPaper]);

  const isMarkdownPaper = useMemo(
    () =>
      (matchedPaper?.parsedQuestions &&
        matchedPaper.parsedQuestions.length > 0) ||
      Boolean(matchedPaper?.markdownContent) ||
      matchedPaper?.qpUrl?.startsWith("local://") ||
      attempt.paperId?.startsWith("custom_md_") ||
      false,
    [matchedPaper, attempt.paperId],
  );

  const canPreviewPaper = Boolean(
    matchedPaper && (matchedPaper.qpUrl || isMarkdownPaper),
  );
  const displayPaperTitle = useMemo(
    () => resolveDisplayTitle(attempt, matchedPaper),
    [matchedPaper, attempt.paperLabel, attempt.paperId],
  );
  const effectiveMaxScore = useMemo(
    () => resolveMaxScore(attempt, matchedPaper),
    [
      matchedPaper?.totalMarks,
      attempt.totalMarks,
      attempt.totalQuestions,
      attempt.correctMarks,
      attempt.maxScore,
    ],
  );

  // Markdown parsing
  const markdownQuestions: ParsedQuestion[] = useMemo(() => {
    if (matchedPaper) {
      const hydrated = hydratePaperParsedQuestions(matchedPaper);
      if (hydrated?.length) return hydrated;
    }
    const found = getCustomPapers().find((p) => p.id === attempt.paperId);
    if (found) {
      const hydrated = hydratePaperParsedQuestions(found);
      if (hydrated?.length) return hydrated;
    }
    if (matchedPaper?.markdownContent)
      return parseQuestionnaireMarkdown(matchedPaper.markdownContent);
    if (found?.markdownContent)
      return parseQuestionnaireMarkdown(found.markdownContent);

    const fromAnswers: ParsedQuestion[] = [];
    for (const ans of Object.values(attempt.answers || {})) {
      if (ans?.questionText) {
        fromAnswers.push({
          questionNo: ans.questionNo,
          text: ans.questionText,
          options: ans.options || {},
          answer: ans.correctAnswer,
          explanation: ans.explanation,
          subject: ans.subject,
          topic: ans.topic,
        });
      }
    }
    if (fromAnswers.length > 0) {
      return fromAnswers.sort((a, b) => a.questionNo - b.questionNo);
    }
    return [];
  }, [matchedPaper, attempt.paperId, attempt.answers]);

  const markdownHeader: ParsedMarkdownHeader | string[] | undefined =
    useMemo(() => {
      if (!isMarkdownPaper) return undefined;
      if (matchedPaper?.instructions) return matchedPaper.instructions;
      const raw =
        matchedPaper?.markdownContent ||
        getCustomPapers().find((p) => p.id === attempt.paperId)
          ?.markdownContent;
      return raw ? parseMarkdownHeader(raw) : undefined;
    }, [isMarkdownPaper, matchedPaper, attempt.paperId]);

  // Classification flags
  const isSubjectiveAttempt =
    attempt.examType === "subjective" ||
    matchedPaper?.examType === "subjective";
  const hasSubmissionFile = Boolean(
    attempt.userSubmissionPdfUrl ||
    (attempt.userSubmissionPageUrls &&
      attempt.userSubmissionPageUrls.length > 0),
  );
  const correctMarksPerQ = isSubjectiveAttempt
    ? 0
    : matchedPaper?.correctMarks !== undefined &&
        Number(matchedPaper.correctMarks) > 0
      ? Number(matchedPaper.correctMarks)
      : (attempt.correctMarks ?? 2.0);
  const incorrectMarksPerQ = isSubjectiveAttempt
    ? 0
    : matchedPaper?.incorrectMarks !== undefined &&
        Number(matchedPaper.incorrectMarks) >= 0
      ? Number(matchedPaper.incorrectMarks)
      : attempt.incorrectMarks !== undefined &&
          Number(attempt.incorrectMarks) >= 0
        ? Number(attempt.incorrectMarks)
        : 0.667;
  const subjectiveMarksPerQ =
    attempt.totalQuestions > 0
      ? (matchedPaper?.totalMarks ??
          attempt.totalMarks ??
          attempt.maxScore ??
          0) / attempt.totalQuestions
      : 0;

  // Helper functions (stable per render, depend on markdownQuestions / attempt)
  const isClozeQuestion = (qNo: number): boolean => {
    if (isSubjectiveAttempt) return false;
    const question = markdownQuestions.find((pq) => pq.questionNo === qNo);
    if (question && Object.keys(question.options || {}).length === 0)
      return true;
    const ans = attempt.answers?.[qNo];
    if (
      ans?.selected &&
      ans.selected.length > 1 &&
      !["A", "B", "C", "D"].includes(ans.selected.trim().toUpperCase()) &&
      ans.selected !== "attempted"
    )
      return true;
    return false;
  };

  const isAssessmentQuestion = (qNo: number) =>
    isSubjectiveAttempt || isClozeQuestion(qNo);

  const isQuestionAnswered = (answer?: QuestionAnswer): boolean => {
    if (!answer) return false;
    if (isSubjectiveAttempt) {
      return isSubjectiveQuestionAttempted(answer, hasSubmissionFile);
    }
    if (isClozeQuestion(answer.questionNo))
      return Boolean(
        answer.selected?.trim() && answer.selected !== "attempted",
      );
    return answer.selected !== null && answer.selected !== undefined;
  };

  const getFullMarks = (qNo: number) =>
    isSubjectiveAttempt
      ? getSubjectiveQuestionMaxMarks(
          qNo,
          matchedPaper,
          subjectiveMarksPerQ,
          getExplicitSubjectiveQuestionMaxMarks(qNo, matchedPaper),
        )
      : correctMarksPerQ;

  const getAssessmentMarks = (
    qNo: number,
    assessment?: SubjectiveAssessment,
    subjectiveMarks?: number,
  ): number => {
    const full = getFullMarks(qNo);
    if (isSubjectiveAttempt) {
      return getSubjectiveQuestionScoredMarks({
        maxMarks: full,
        explicitMaxMarks: getExplicitSubjectiveQuestionMaxMarks(
          qNo,
          matchedPaper,
        ),
        assessment,
        subjectiveMarks,
        isAttempted: isQuestionAnswered(attempt.answers?.[qNo]),
      });
    }
    if (!assessment) return 0;
    const penalty = isClozeQuestion(qNo) ? incorrectMarksPerQ : 0;
    if (assessment === "strong") return full;
    if (assessment === "partial")
      return Math.min(full, Math.max(0, subjectiveMarks ?? full * 0.5));
    if (assessment === "needs-work") return -penalty;
    return 0;
  };

  const formatReviewNumber = (value: number) => {
    if (!Number.isFinite(value)) return "0";
    return Number(value.toFixed(2)).toString();
  };

  // Question list
  // Dynamically binds latest answer keys and explanations from matchedPaper so updates reflect immediately.
  const questionList: QuestionAnswer[] = useMemo(
    () =>
      Array.from({ length: attempt.totalQuestions }, (_, i) => i + 1).map(
        (qNo) => {
          const ans = attempt.answers[qNo];
          const pq = markdownQuestions.find((m) => m.questionNo === qNo);
          const paperCorrect = matchedPaper?.answerKey?.[qNo] || pq?.answer;
          const paperExp = matchedPaper?.explanations?.[qNo] || pq?.explanation;
          const effectiveCorrect = paperCorrect || ans?.correctAnswer;
          const effectiveExp = paperExp || ans?.explanation;
          const isCloze = isClozeQuestion(qNo);
          const hasExplicitOverride =
            ans?.subjectiveAssessment !== undefined ||
            ans?.subjectiveMarks !== undefined;
          const isCorrect = isSubjectiveAttempt
            ? null
            : ans?.selected !== null && ans?.selected !== undefined
              ? isCloze
                ? ans.subjectiveAssessment
                  ? ans.subjectiveAssessment === "strong"
                    ? true
                    : ans.subjectiveAssessment === "needs-work"
                      ? false
                      : null
                  : null
                : hasExplicitOverride
                  ? ans.subjectiveAssessment === "strong"
                    ? true
                    : ans.subjectiveAssessment === "needs-work"
                      ? false
                      : ans.subjectiveAssessment === "partial" ||
                          ans.subjectiveAssessment === "no-attempt"
                        ? null
                        : ans.isCorrect !== undefined
                          ? ans.isCorrect
                          : (ans.subjectiveMarks ?? 0) >= correctMarksPerQ
                            ? true
                            : (ans.subjectiveMarks ?? 0) > 0
                              ? null
                              : false
                  : ans.isCorrect !== undefined && ans.isCorrect !== null
                    ? ans.isCorrect
                    : effectiveCorrect
                      ? ans.selected.trim().toUpperCase() ===
                        effectiveCorrect.trim().toUpperCase()
                      : ans.isCorrect
              : null;

          const effectivePreviousYears =
            pq?.previousYears ||
            ans?.previousYears ||
            (effectiveExp
              ? extractExplicitPyqFromExplanation(effectiveExp)
              : "") ||
            undefined;

          if (ans) {
            return {
              ...ans,
              correctAnswer: effectiveCorrect,
              explanation: effectiveExp,
              isCorrect,
              previousYears: effectivePreviousYears,
            };
          }
          return {
            questionNo: qNo,
            selected: null,
            correctAnswer: effectiveCorrect,
            explanation: effectiveExp,
            isCorrect: null,
            flagged: false,
            note: "",
            evaluationComment: undefined,
            timeSpentSeconds: 0,
            changesCount: 0,
            answerHistory: [],
            previousYears: effectivePreviousYears,
          };
        },
      ),
    [
      attempt,
      matchedPaper?.answerKey,
      matchedPaper?.explanations,
      markdownQuestions,
    ],
  );

  const subjectiveMetrics = useMemo(() => {
    if (!isSubjectiveAttempt) return null;
    if (Object.keys(attempt.answers || {}).length === 0) return null;
    return computeSubjectiveAttemptMetrics(attempt, matchedPaper);
  }, [isSubjectiveAttempt, attempt, matchedPaper]);

  const normalizedAttempt: Attempt = useMemo(() => {
    if (subjectiveMetrics) {
      return {
        ...attempt,
        score: subjectiveMetrics.score,
        maxScore: subjectiveMetrics.maxScore,
        totalMarks: subjectiveMetrics.maxScore,
        answered: subjectiveMetrics.answered,
        unattempted: subjectiveMetrics.unattempted,
        correct: subjectiveMetrics.strongCount,
        partial: subjectiveMetrics.partialCount,
        incorrect: subjectiveMetrics.needsWorkCount,
        percentagePct: subjectiveMetrics.percentagePct,
        accuracyPct: subjectiveMetrics.attemptYieldPct,
      };
    }

    // For Cloze / mixed attempts with per-question MCP or self-assessed grades,
    // derive the hero totals directly from question grades so stale top-level
    // fields can never show "0 / 40" when questions are visibly graded.
    const hasClozeGrades = questionList.some(
      (q) =>
        isClozeQuestion(q.questionNo) &&
        (q.subjectiveAssessment !== undefined ||
          q.subjectiveMarks !== undefined),
    );
    if (!hasClozeGrades) return attempt;

    let score = 0;
    let answered = 0;
    let correct = 0;
    let partial = 0;
    let incorrect = 0;
    let fractionPoints = 0;

    for (const q of questionList) {
      const qAnswered = isQuestionAnswered(q);
      if (qAnswered) answered += 1;

      if (isClozeQuestion(q.questionNo)) {
        if (qAnswered) {
          score += getAssessmentMarks(
            q.questionNo,
            q.subjectiveAssessment,
            q.subjectiveMarks,
          );
          if (q.subjectiveAssessment === "strong") {
            correct += 1;
            fractionPoints += 1;
          } else if (q.subjectiveAssessment === "partial") {
            partial += 1;
            fractionPoints += 0.5;
          } else if (q.subjectiveAssessment === "needs-work") {
            incorrect += 1;
          }
        }
      } else if (q.isCorrect === true) {
        score += correctMarksPerQ;
        correct += 1;
        fractionPoints += 1;
      } else if (q.isCorrect === false) {
        score -= incorrectMarksPerQ;
        incorrect += 1;
      }
    }

    const roundedScore = Math.round(score * 100) / 100;
    const maxScore = effectiveMaxScore || attempt.maxScore || attempt.totalMarks || 0;
    return {
      ...attempt,
      score: roundedScore,
      maxScore,
      answered,
      unattempted: Math.max(0, attempt.totalQuestions - answered),
      correct,
      partial,
      incorrect,
      percentagePct:
        maxScore > 0 ? Math.round((roundedScore / maxScore) * 100 * 10) / 10 : 0,
      accuracyPct:
        answered > 0
          ? Math.round((fractionPoints / answered) * 100 * 10) / 10
          : 0,
    };
  }, [
    attempt,
    subjectiveMetrics,
    questionList,
    correctMarksPerQ,
    incorrectMarksPerQ,
    effectiveMaxScore,
  ]);

  // Derived metrics
  const { grossCorrectMarks, negativePenaltyMarks } = reviewMarks(
    normalizedAttempt.score,
    normalizedAttempt.incorrect,
    incorrectMarksPerQ,
  );
  const subjectivePartialCount =
    normalizedAttempt.partial ??
    Object.values(normalizedAttempt.answers || {}).filter(
      (a) => a.subjectiveAssessment === "partial",
    ).length;

  const activeSolvingSeconds = Math.max(
    0,
    normalizedAttempt.durationSeconds -
      (normalizedAttempt.idleTimeSeconds || 0),
  );
  const avgTimePerQ =
    normalizedAttempt.avgTimePerQuestion ||
    (normalizedAttempt.answered > 0
      ? Math.round(activeSolvingSeconds / normalizedAttempt.answered)
      : 0);

  const scorePct = useMemo(() => {
    if (!effectiveMaxScore || effectiveMaxScore <= 0) return "0.0";
    return formatReviewNumber(
      (normalizedAttempt.score / effectiveMaxScore) * 100,
    );
  }, [normalizedAttempt.score, effectiveMaxScore]);

  // Confidence / status filtered lists
  const alteredQuestions = useMemo(
    () =>
      questionList.filter(
        (q) =>
          !isClozeQuestion(q.questionNo) &&
          q.changesCount &&
          q.changesCount > 0,
      ),
    [questionList],
  );
  const slowQuestions = useMemo(
    () => questionList.filter((q) => (q.timeSpentSeconds || 0) >= 90),
    [questionList],
  );
  const flaggedQuestions = useMemo(
    () => questionList.filter((q) => q.flagged),
    [questionList],
  );
  const incorrectQuestionsList = useMemo(
    () =>
      questionList.filter((q) =>
        isAssessmentQuestion(q.questionNo)
          ? q.subjectiveAssessment === "needs-work"
          : q.selected && q.isCorrect === false,
      ),
    [questionList],
  );
  const skippedQuestionsList = useMemo(
    () =>
      questionList.filter(
        (q) => !isQuestionAnswered(q) && !q.subjectiveAssessment,
      ),
    [questionList],
  );

  const sureQuestions = useMemo(
    () => questionList.filter((q) => q.confidence === "sure"),
    [questionList],
  );
  const sureCorrect = useMemo(
    () =>
      sureQuestions.filter((q) => q.selected && q.isCorrect === true).length,
    [sureQuestions],
  );
  const sureAccuracy =
    sureQuestions.length > 0
      ? Math.round((sureCorrect / sureQuestions.length) * 100)
      : 0;

  const fiftyFiftyQuestions = useMemo(
    () => questionList.filter((q) => q.confidence === "50-50"),
    [questionList],
  );
  const fiftyFiftyCorrect = useMemo(
    () =>
      fiftyFiftyQuestions.filter((q) => q.selected && q.isCorrect === true)
        .length,
    [fiftyFiftyQuestions],
  );
  const fiftyFiftyAccuracy =
    fiftyFiftyQuestions.length > 0
      ? Math.round((fiftyFiftyCorrect / fiftyFiftyQuestions.length) * 100)
      : 0;

  const eliminationQuestions = useMemo(
    () => questionList.filter((q) => q.confidence === "elimination"),
    [questionList],
  );
  const eliminationCorrect = useMemo(
    () =>
      eliminationQuestions.filter((q) => q.selected && q.isCorrect === true)
        .length,
    [eliminationQuestions],
  );
  const eliminationAccuracy =
    eliminationQuestions.length > 0
      ? Math.round((eliminationCorrect / eliminationQuestions.length) * 100)
      : 0;

  const guessQuestions = useMemo(
    () => questionList.filter((q) => q.confidence === "guess"),
    [questionList],
  );
  const guessCorrect = useMemo(
    () =>
      guessQuestions.filter((q) => q.selected && q.isCorrect === true).length,
    [guessQuestions],
  );
  const guessAccuracy =
    guessQuestions.length > 0
      ? Math.round((guessCorrect / guessQuestions.length) * 100)
      : 0;

  // Alteration impact
  const benefitGain =
    (attempt.alteredBenefitCount || 0) *
    (correctMarksPerQ + incorrectMarksPerQ);
  const harmLoss =
    (attempt.alteredHarmCount || 0) * (correctMarksPerQ + incorrectMarksPerQ);
  const netAlterationMarks = Math.round((benefitGain - harmLoss) * 100) / 100;

  // isCsat
  const isCsat = useMemo(() => {
    const label = (attempt.paperLabel || "").toLowerCase();
    const cat = (
      ((attempt as unknown as Record<string, unknown>).category as string) || ""
    ).toLowerCase();
    const subj = (matchedPaper?.subject || "").toLowerCase();
    return (
      cat === "csat" ||
      label.includes("csat") ||
      label.includes("paper 2") ||
      label.includes("paper ii") ||
      subj.includes("csat")
    );
  }, [attempt.paperLabel, matchedPaper?.subject]);

  // Cutoff verdict
  const cutoffVerdict: CutoffVerdict = useMemo(() => {
    // 1. Explicit cutoff configured on paper or attempt (highest priority)
    const configuredCutoffValue =
      matchedPaper?.cutoffValue ?? attempt.cutoffValue;
    const configuredCutoffType =
      matchedPaper?.cutoffType || attempt.cutoffType || "percentage";
    const cutoffExplicitlyConfigured =
      Boolean(matchedPaper?.cutoffEnabled || attempt.cutoffEnabled) &&
      configuredCutoffValue !== undefined &&
      Number.isFinite(configuredCutoffValue);
    const hasConfiguredValue =
      configuredCutoffValue !== undefined &&
      Number.isFinite(configuredCutoffValue) &&
      configuredCutoffValue > 0;

    if (cutoffExplicitlyConfigured || hasConfiguredValue) {
      const val = configuredCutoffValue!;
      const isPercentage = configuredCutoffType === "percentage";
      const target = isPercentage
        ? Number(((effectiveMaxScore || 200) * (val / 100)).toFixed(1))
        : Number(val.toFixed(1));
      const diff = Number((normalizedAttempt.score - target).toFixed(1));
      const isQualified = normalizedAttempt.score >= target;
      const targetLabel = isPercentage
        ? `${val}% (Qualifying)`
        : `${val} pts (Qualifying)`;

      return {
        hasCutoff: true,
        isCsat,
        targetScore: target,
        targetLabel,
        diff,
        status: isSubjectiveAttempt
          ? isQualified
            ? "Target Met"
            : "Below Target"
          : isQualified
            ? "Qualified"
            : "Revise Further",
        statusColor: isQualified
          ? "bg-emerald-50 text-emerald-800 border-emerald-200"
          : isSubjectiveAttempt
            ? "bg-amber-50 text-amber-800 border-amber-200"
            : "bg-rose-50 text-rose-800 border-rose-200",
        barColor: isQualified
          ? "bg-emerald-500"
          : isSubjectiveAttempt
            ? "bg-amber-500"
            : "bg-rose-500",
        message: isQualified
          ? `Met target benchmark by +${diff} pts (${val}${isPercentage ? "%" : " pts"} target).`
          : `${Math.abs(diff)} pts to target (target ${val}${isPercentage ? "%" : " pts"}).`,
      };
    }

    // 2. Default UPSC CSAT qualifying threshold (33.3%) when no explicit cutoff is set
    if (isCsat) {
      const target = Number(((effectiveMaxScore || 200) * (1 / 3)).toFixed(1));
      const diff = Number((normalizedAttempt.score - target).toFixed(1));
      const isQualified = normalizedAttempt.score >= target;
      return {
        hasCutoff: true,
        isCsat: true,
        targetScore: target,
        targetLabel: "33.3% (Qualifying)",
        diff,
        status: isQualified ? "Qualified" : "Revise Further",
        statusColor: isQualified
          ? "bg-emerald-50 text-emerald-800 border-emerald-200"
          : "bg-rose-50 text-rose-800 border-rose-200",
        barColor: isQualified ? "bg-emerald-500" : "bg-rose-500",
        message: isQualified
          ? `Cleared qualifying mark by +${diff} pts. Your score safely exceeds the 33.3% threshold.`
          : `Fell short of qualifying mark by ${Math.abs(diff)} pts (requires min 33.3% threshold).`,
      };
    }

    // 3. When no cutoff is specified and paper is not CSAT: do not fabricate qualification verdict
    return {
      hasCutoff: false,
      isCsat: false,
      targetScore: 0,
      targetLabel: "",
      diff: 0,
      status: "",
      statusColor: "",
      barColor: "",
      message: "",
    };
  }, [
    isCsat,
    isSubjectiveAttempt,
    effectiveMaxScore,
    normalizedAttempt.score,
    attempt.cutoffValue,
    attempt.cutoffType,
    attempt.cutoffEnabled,
    matchedPaper?.cutoffValue,
    matchedPaper?.cutoffType,
    matchedPaper?.cutoffEnabled,
  ]);

  // Top 3 takeaways
  const topTakeaways: TakeawayItem[] = useMemo(() => {
    const items: TakeawayItem[] = [];

    if (isSubjectiveAttempt) {
      const m = computeSubjectiveAttemptMetrics(attempt, matchedPaper);
      const evaluatedCount = m.strongCount + m.partialCount + m.needsWorkCount;
      items.push({
        id: "subjective_evaluation",
        title: "Evaluation Summary",
        metric: `${formatReviewNumber(m.score)} / ${m.maxScore} pts`,
        desc:
          evaluatedCount > 0
            ? `${evaluatedCount} of ${attempt.totalQuestions} answers graded (${m.percentagePct}% overall · ${m.attemptYieldPct}% attempt yield).`
            : `${m.answered} of ${attempt.totalQuestions} questions attempted — awaiting grading.`,
        badge:
          evaluatedCount > 0 ? `${m.attemptYieldPct}% yield` : "Pending grade",
        badgeStyle:
          evaluatedCount > 0
            ? "bg-indigo-100 text-indigo-800 border-indigo-200"
            : "bg-amber-100 text-amber-800 border-amber-200",
        iconType: "confidence",
        actionTab: "all",
        actionFilter: {},
        actionText: "Review all answers →",
      });

      items.push({
        id: "subjective_quality",
        title: "Answer Quality Mix",
        metric: `${m.strongCount} Strong · ${m.partialCount} Partial`,
        desc: `${m.needsWorkCount} answers marked as Needs Work, ${m.unattempted} skipped.`,
        badge: `${m.answered}/${attempt.totalQuestions} written`,
        badgeStyle: "bg-emerald-100 text-emerald-800 border-emerald-200",
        iconType: "confidence",
        actionTab: "all",
        actionFilter: {},
        actionText: "Inspect question-wise feedback →",
      });
    } else {
      // Compute per-question marking breakeven & confidence ROI buckets
      const denom = correctMarksPerQ + incorrectMarksPerQ;
      const breakevenPct =
        denom > 0 ? Math.round((incorrectMarksPerQ / denom) * 100) : 25;

      const tierBuckets = [
        {
          id: "sure" as const,
          label: "Sure",
          qs: sureQuestions,
          right: sureCorrect,
          acc: sureAccuracy,
        },
        {
          id: "50-50" as const,
          label: "50-50",
          qs: fiftyFiftyQuestions,
          right: fiftyFiftyCorrect,
          acc: fiftyFiftyAccuracy,
        },
        {
          id: "elimination" as const,
          label: "Elimination",
          qs: eliminationQuestions,
          right: eliminationCorrect,
          acc: eliminationAccuracy,
        },
        {
          id: "guess" as const,
          label: "Guess",
          qs: guessQuestions,
          right: guessCorrect,
          acc: guessAccuracy,
        },
      ]
        .filter((b) => b.qs.length > 0)
        .map((b) => {
          const wrong = b.qs.filter((q) => q.selected && q.isCorrect === false).length;
          const net =
            Math.round((b.right * correctMarksPerQ - wrong * incorrectMarksPerQ) * 100) /
            100;
          return { ...b, wrong, net };
        });

      const negativeTiers = tierBuckets.filter(
        (b) => b.qs.length >= 2 && b.net < 0,
      );
      const worstTier = [...tierBuckets].sort((a, b) => a.net - b.net)[0];
      const negConfidenceLoss =
        Math.round(
          negativeTiers.reduce((sum, b) => sum + Math.abs(b.net), 0) * 100,
        ) / 100;

      // Compute First-Instinct vs Final Score from answerHistory (falls back to saved counts)
      let firstPickHarm = attempt.alteredHarmCount || 0;
      let firstPickBenefit = attempt.alteredBenefitCount || 0;
      if (firstPickHarm === 0 && firstPickBenefit === 0 && alteredQuestions.length > 0) {
        for (const q of alteredQuestions) {
          const first = (q.answerHistory?.[0] || "").trim().toUpperCase();
          const final = (q.selected || "").trim().toUpperCase();
          const correct = (q.correctAnswer || "").trim().toUpperCase();
          if (!first || !final || !correct || first === final) continue;
          if (first === correct && final !== correct) firstPickHarm += 1;
          else if (first !== correct && final === correct) firstPickBenefit += 1;
        }
      }
      const deltaAlt =
        Math.round((firstPickBenefit - firstPickHarm) * denom * 100) / 100;
      const firstPickScore =
        Math.round((normalizedAttempt.score - deltaAlt) * 100) / 100;
      const firstInstinctGain =
        deltaAlt < 0 ? Math.round(Math.abs(deltaAlt) * 100) / 100 : 0;

      // 1. Technique Score Ceiling (same knowledge, better technique)
      const techniqueRecoverable =
        Math.round((firstInstinctGain + negConfidenceLoss) * 100) / 100;
      if (techniqueRecoverable > 0) {
        const ceilingScore = Math.min(
          effectiveMaxScore,
          Math.round((normalizedAttempt.score + techniqueRecoverable) * 100) /
            100,
        );
        const parts: string[] = [];
        if (firstInstinctGain > 0) {
          parts.push(`+${formatReviewNumber(firstInstinctGain)} keeping first pick`);
        }
        if (negConfidenceLoss > 0) {
          const labels = negativeTiers.map((t) => t.label).join(", ");
          parts.push(
            `+${formatReviewNumber(negConfidenceLoss)} skipping ${labels}`,
          );
        }
        items.push({
          id: "technique_ceiling",
          title: "Technique Score Ceiling",
          metric: `${formatReviewNumber(ceilingScore)} / ${effectiveMaxScore}`,
          desc: `Same knowledge, better technique: ${parts.join(" · ")}.`,
          badge: `+${formatReviewNumber(techniqueRecoverable)} pts recoverable`,
          badgeStyle: "bg-indigo-100 text-indigo-800 border-indigo-200",
          iconType: "confidence",
          actionTab: firstInstinctGain >= negConfidenceLoss ? "altered" : worstTier.id,
          actionFilter:
            firstInstinctGain >= negConfidenceLoss
              ? { altered: true }
              : { confidence: worstTier.id },
          actionText: "Inspect top leak →",
        });
      }

      // 2. First-Instinct vs Final-Answer Score
      if (alteredQuestions.length > 0) {
        items.push({
          id: "first_instinct_vs_final",
          title: "First-Instinct vs Final",
          metric: `${formatReviewNumber(firstPickScore)} → ${formatReviewNumber(normalizedAttempt.score)}`,
          desc:
            deltaAlt < 0
              ? `Second-guessing flipped ${firstPickHarm} Right→Wrong vs ${firstPickBenefit} Wrong→Right (${formatReviewNumber(deltaAlt)} pts).`
              : deltaAlt > 0
                ? `Altering helped! ${firstPickBenefit} Wrong→Right vs ${firstPickHarm} Right→Wrong (+${formatReviewNumber(deltaAlt)} pts).`
                : `Altered ${alteredQuestions.length} Qs with no net score change (${firstPickBenefit} gained, ${firstPickHarm} lost).`,
          badge:
            deltaAlt < 0
              ? `${formatReviewNumber(deltaAlt)} pts`
              : deltaAlt > 0
                ? `+${formatReviewNumber(deltaAlt)} pts`
                : "Net 0 pts",
          badgeStyle:
            deltaAlt < 0
              ? "bg-rose-100 text-rose-800 border-rose-200"
              : deltaAlt > 0
                ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                : "bg-slate-100 text-slate-700 border-slate-200",
          iconType: "negative",
          actionTab: "altered",
          actionFilter: { altered: true },
          actionText: `Review ${alteredQuestions.length} altered questions →`,
        });
      } else {
        items.push({
          id: "negative_erosion",
          title: "Negative Marks Erosion",
          metric: `${negativePenaltyMarks} pts lost`,
          desc:
            grossCorrectMarks > 0
              ? `Penalties cost ${Math.round((negativePenaltyMarks / grossCorrectMarks) * 100)}% of the ${grossCorrectMarks} marks earned before deductions.`
              : "No marks earned before deductions.",
          badge: `${attempt.incorrect} wrong`,
          badgeStyle: "bg-rose-100 text-rose-800 border-rose-200",
          iconType: "negative",
          actionTab: "incorrect",
          actionFilter: { outcome: "incorrect" },
          actionText: `Review ${attempt.incorrect} incorrect →`,
        });
      }

      // 3. Confidence ROI & Net Marks by Tier
      if (worstTier && tierBuckets.length > 0) {
        const isLoss = worstTier.net < 0;
        const targetTier = isLoss
          ? worstTier
          : [...tierBuckets].sort((a, b) => b.net - a.net)[0];
        items.push({
          id: "confidence_roi",
          title: `Confidence ROI · ${targetTier.label}`,
          metric: `${targetTier.net >= 0 ? "+" : ""}${formatReviewNumber(targetTier.net)} pts net`,
          desc: isLoss
            ? `'${targetTier.label}' hit ${targetTier.right}/${targetTier.qs.length} (${targetTier.acc}%, below ${breakevenPct}% breakeven). Skip or refine elimination here.`
            : `All tagged tiers beat ${breakevenPct}% breakeven. '${targetTier.label}' led with ${targetTier.right}/${targetTier.qs.length} (${targetTier.acc}%).`,
          badge: `${targetTier.right}/${targetTier.qs.length} (${targetTier.acc}%)`,
          badgeStyle: isLoss
            ? "bg-rose-100 text-rose-800 border-rose-200"
            : "bg-emerald-100 text-emerald-800 border-emerald-200",
          iconType: "confidence",
          actionTab: targetTier.id,
          actionFilter: isLoss
            ? { confidence: targetTier.id, outcome: "incorrect" }
            : { confidence: targetTier.id },
          actionText: `Inspect '${targetTier.label}' questions →`,
        });
      } else if (sureQuestions.length > 0 && sureAccuracy < 80) {
        items.push({
          id: "sure_blindspot",
          title: "Confidence Blindspots",
          metric: `${sureQuestions.length - sureCorrect} 'Sure' errors`,
          desc: `Accuracy on 'Sure' questions was ${sureAccuracy}%. Usually caused by misreading or overestimating recall.`,
          badge: `${sureAccuracy}% accuracy`,
          badgeStyle: "bg-amber-100 text-amber-800 border-amber-200",
          iconType: "confidence",
          actionTab: "sure",
          actionFilter: { outcome: "incorrect", confidence: "sure" },
          actionText: `Inspect ${sureQuestions.length - sureCorrect} 'Sure' errors →`,
        });
      } else {
        items.push({
          id: "accuracy_profile",
          title: "Accuracy Profile",
          metric: `${formatReviewNumber(attempt.accuracyPct)}%`,
          desc: `${attempt.correct} correct out of ${attempt.answered} attempted.`,
          badge: `${attempt.correct}/${attempt.answered} hit rate`,
          badgeStyle: "bg-indigo-100 text-indigo-800 border-indigo-200",
          iconType: "confidence",
          actionTab: "all",
          actionFilter: {},
          actionText: "View all questions →",
        });
      }

      // 4. Silly / Fast-Wrong Alert (<20s and incorrect)
      const fastWrongQs = questionList.filter(
        (q) =>
          q.selected &&
          q.isCorrect === false &&
          (q.timeSpentSeconds || 0) > 0 &&
          (q.timeSpentSeconds || 0) < 20,
      );
      if (fastWrongQs.length > 0) {
        const fastLost =
          Math.round(fastWrongQs.length * incorrectMarksPerQ * 100) / 100;
        const fastSureCount = fastWrongQs.filter(
          (q) => q.confidence === "sure",
        ).length;
        items.push({
          id: "fast_wrong_alert",
          title: "Fast-Wrong / Misread Alert",
          metric: `${fastWrongQs.length} wrong in <20s`,
          desc:
            fastSureCount > 0
              ? `${fastSureCount} marked 'Sure' — classic trap misreads ("NOT", "ONLY", "INCORRECT"). Slow down 10s to double-check.`
              : `Cost ${formatReviewNumber(fastLost)} pts in penalties. Pause for "NOT / ONLY / INCORRECT" qualifiers before locking.`,
          badge: `-${formatReviewNumber(fastLost)} pts`,
          badgeStyle: "bg-amber-100 text-amber-800 border-amber-200",
          iconType: "negative",
          actionTab: "incorrect",
          actionFilter: { outcome: "incorrect" },
          actionText: "Review incorrect questions →",
        });
      }
    }

    // 5. Overthinking Cliff / Pacing
    const answeredForTime = questionList.filter(
      (q) => q.selected && q.isCorrect !== null && q.isCorrect !== undefined,
    );
    const fastMidQs = answeredForTime.filter(
      (q) => (q.timeSpentSeconds || 0) <= 90,
    );
    const longQs = answeredForTime.filter(
      (q) => (q.timeSpentSeconds || 0) > 90,
    );
    const fastMidAcc =
      fastMidQs.length > 0
        ? Math.round(
            (fastMidQs.filter((q) => q.isCorrect === true).length /
              fastMidQs.length) *
              100,
          )
        : 0;
    const longAcc =
      longQs.length > 0
        ? Math.round(
            (longQs.filter((q) => q.isCorrect === true).length /
              longQs.length) *
              100,
          )
        : 0;

    if (!isSubjectiveAttempt && longQs.length >= 2 && fastMidQs.length >= 3 && fastMidAcc - longAcc >= 12) {
      const slowSec = slowQuestions.reduce(
        (acc, q) => acc + (q.timeSpentSeconds || 0),
        0,
      );
      items.push({
        id: "overthinking_cliff",
        title: "Overthinking Cliff (>90s)",
        metric: `${fastMidAcc}% → ${longAcc}% acc`,
        desc: `Accuracy drops ${fastMidAcc - longAcc}% past 90s (${slowQuestions.length} Qs ate ${formatTimeSeconds(slowSec)}). Flag & move on after 75s.`,
        badge: `${Math.round(slowSec / 60)} min spent`,
        badgeStyle: "bg-amber-100 text-amber-800 border-amber-200",
        iconType: "pacing",
        actionTab: "slow",
        actionFilter: { slow: true },
        actionText: `View ${slowQuestions.length} slow questions →`,
      });
    } else if (slowQuestions.length >= 2) {
      const slowSec = slowQuestions.reduce(
        (acc, q) => acc + (q.timeSpentSeconds || 0),
        0,
      );
      items.push({
        id: "pacing_traps",
        title: "Pacing & Time Traps",
        metric: `${slowQuestions.length} slow Qs (>90s)`,
        desc: `These questions consumed ${formatTimeSeconds(slowSec)} of exam time. Flag and move on after 70s.`,
        badge: `${Math.round(slowSec / 60)} min spent`,
        badgeStyle: "bg-amber-100 text-amber-800 border-amber-200",
        iconType: "pacing",
        actionTab: "slow",
        actionFilter: { slow: true },
        actionText: `View ${slowQuestions.length} slow questions →`,
      });
    } else {
      items.push({
        id: "pacing_tempo",
        title: "Pacing Tempo",
        metric: `${avgTimePerQ}s / question`,
        desc: `Steady pace across ${attempt.totalQuestions} questions in ${formatTimeSeconds(attempt.durationSeconds)}.`,
        badge: "Steady rhythm",
        badgeStyle: "bg-emerald-100 text-emerald-800 border-emerald-200",
        iconType: "pacing",
        actionTab: "all",
        actionFilter: {},
        actionText: "View all questions →",
      });
    }
    return items.slice(0, 5);
  }, [
    attempt,
    normalizedAttempt,
    effectiveMaxScore,
    isSubjectiveAttempt,
    matchedPaper,
    questionList,
    alteredQuestions,
    slowQuestions,
    sureQuestions,
    sureCorrect,
    sureAccuracy,
    fiftyFiftyQuestions,
    fiftyFiftyCorrect,
    fiftyFiftyAccuracy,
    eliminationQuestions,
    eliminationCorrect,
    eliminationAccuracy,
    guessQuestions,
    guessCorrect,
    guessAccuracy,
    correctMarksPerQ,
    incorrectMarksPerQ,
    negativePenaltyMarks,
    grossCorrectMarks,
    avgTimePerQ,
  ]);

  // AND + OR Filter function: Supports composite AND & OR filtering
  const getFilteredQuestions = (
    filters: ReviewFilterState | FilterTabType,
    sortOption: SortOptionType,
  ): QuestionAnswer[] => {
    // Normalize filter state
    const filterState: ReviewFilterState =
      typeof filters === "string"
        ? {
            outcome:
              filters === "correct" ||
              filters === "incorrect" ||
              filters === "skipped" ||
              filters === "partial"
                ? filters
                : null,
            outcomes:
              filters === "correct" ||
              filters === "incorrect" ||
              filters === "skipped" ||
              filters === "partial"
                ? [filters]
                : [],
            confidence:
              filters === "sure" ||
              filters === "50-50" ||
              filters === "guess" ||
              filters === "elimination"
                ? filters
                : null,
            confidences:
              filters === "sure" ||
              filters === "50-50" ||
              filters === "guess" ||
              filters === "elimination"
                ? [filters]
                : [],
            flagged: filters === "flagged",
            slow: filters === "slow",
            altered: filters === "altered",
            hasScratchpad: false,
            hasEvaluation: false,
            logic: "AND",
          }
        : filters;

    const selectedOutcomes: (
      "incorrect" | "correct" | "skipped" | "partial"
    )[] =
      filterState.outcomes && filterState.outcomes.length > 0
        ? filterState.outcomes
        : filterState.outcome
          ? [filterState.outcome]
          : [];

    const selectedConfidences: ("sure" | "50-50" | "guess" | "elimination")[] =
      filterState.confidences && filterState.confidences.length > 0
        ? filterState.confidences
        : filterState.confidence
          ? [filterState.confidence]
          : [];

    const isFlaggedActive = Boolean(filterState.flagged);
    const isSlowActive = Boolean(filterState.slow);
    const isAlteredActive = Boolean(filterState.altered);
    const isScratchpadActive = Boolean(filterState.hasScratchpad);
    const isEvaluatedActive = Boolean(filterState.hasEvaluation);
    const logic = filterState.logic || "AND";

    const hasAnyActiveFilter =
      selectedOutcomes.length > 0 ||
      selectedConfidences.length > 0 ||
      isFlaggedActive ||
      isSlowActive ||
      isAlteredActive ||
      isScratchpadActive ||
      isEvaluatedActive;

    let list = questionList.filter((q) => {
      if (!hasAnyActiveFilter) return true;

      const evaluable = isAssessmentQuestion(q.questionNo);

      // Outcome match check
      const matchesOutcome =
        selectedOutcomes.length > 0 &&
        selectedOutcomes.some((outcome) => {
          if (outcome === "correct") {
            return evaluable
              ? q.subjectiveAssessment === "strong"
              : Boolean(q.selected && q.isCorrect === true);
          }
          if (outcome === "incorrect") {
            return evaluable
              ? q.subjectiveAssessment === "needs-work"
              : Boolean(q.selected && q.isCorrect === false);
          }
          if (outcome === "partial") {
            return evaluable
              ? q.subjectiveAssessment === "partial"
              : Boolean(q.selected && q.subjectiveAssessment === "partial");
          }
          if (outcome === "skipped") {
            return !isQuestionAnswered(q);
          }
          return false;
        });

      // Confidence match check
      const matchesConfidence =
        selectedConfidences.length > 0 &&
        selectedConfidences.some((conf) => q.confidence === conf);

      // Flagged match check
      const matchesFlagged = isFlaggedActive && Boolean(q.flagged);

      // Slow (>90s) match check
      const matchesSlow = isSlowActive && (q.timeSpentSeconds || 0) >= 90;

      // Altered match check
      const matchesAltered =
        isAlteredActive &&
        !isClozeQuestion(q.questionNo) &&
        Boolean(q.changesCount && q.changesCount > 0);

      // Scratchpad match check (candidate wrote notes/calculations)
      const matchesScratchpad =
        isScratchpadActive && Boolean(q.note && q.note.trim().length > 0);

      // Evaluated match check (has AI/mentor evaluation comments or source)
      const matchesEvaluated =
        isEvaluatedActive &&
        Boolean(
          (q.evaluationComment && q.evaluationComment.trim().length > 0) ||
          q.evaluationSource ||
          q.evaluationUpdatedAt,
        );

      if (logic === "OR") {
        return (
          matchesOutcome ||
          matchesConfidence ||
          matchesFlagged ||
          matchesSlow ||
          matchesAltered ||
          matchesScratchpad ||
          matchesEvaluated
        );
      }

      // logic === "AND"
      if (selectedOutcomes.length > 0 && !matchesOutcome) return false;
      if (selectedConfidences.length > 0 && !matchesConfidence) return false;
      if (isFlaggedActive && !matchesFlagged) return false;
      if (isSlowActive && !matchesSlow) return false;
      if (isAlteredActive && !matchesAltered) return false;
      if (isScratchpadActive && !matchesScratchpad) return false;
      if (isEvaluatedActive && !matchesEvaluated) return false;

      return true;
    });

    list.sort((a, b) => {
      if (sortOption === "qno_desc") return b.questionNo - a.questionNo;
      if (sortOption === "time_desc") {
        const diff = (b.timeSpentSeconds || 0) - (a.timeSpentSeconds || 0);
        if (diff !== 0) return diff;
        return a.questionNo - b.questionNo;
      }
      if (sortOption === "time_asc") {
        const diff = (a.timeSpentSeconds || 0) - (b.timeSpentSeconds || 0);
        if (diff !== 0) return diff;
        return a.questionNo - b.questionNo;
      }
      return a.questionNo - b.questionNo;
    });
    return list;
  };

  return {
    // Paper
    matchedPaper,
    isMarkdownPaper,
    markdownQuestions,
    markdownHeader,
    canPreviewPaper,
    displayPaperTitle,
    effectiveMaxScore,
    normalizedAttempt,
    // Scores
    scorePct,
    grossCorrectMarks,
    negativePenaltyMarks,
    netAlterationMarks,
    // Classification
    isCsat,
    isSubjectiveAttempt,
    correctMarksPerQ,
    incorrectMarksPerQ,
    subjectiveMarksPerQ,
    subjectivePartialCount,
    // Questions
    questionList,
    alteredQuestions,
    slowQuestions,
    flaggedQuestions,
    incorrectQuestionsList,
    skippedQuestionsList,
    sureQuestions,
    sureCorrect,
    sureAccuracy,
    fiftyFiftyQuestions,
    fiftyFiftyCorrect,
    fiftyFiftyAccuracy,
    eliminationQuestions,
    eliminationCorrect,
    eliminationAccuracy,
    guessQuestions,
    guessCorrect,
    guessAccuracy,
    avgTimePerQ,
    // Insights
    cutoffVerdict,
    topTakeaways,
    // Helpers
    isClozeQuestion,
    isAssessmentQuestion,
    isQuestionAnswered,
    getFullMarks,
    getAssessmentMarks,
    formatReviewNumber,
    getFilteredQuestions,
  };
}
