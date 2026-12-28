import type { QuestionAnswer, SubjectiveAssessment } from "./types";

export interface MixedAttemptRollup {
  score: number;
  maxScore: number;
  answered: number;
  unattempted: number;
  correct: number;
  partial: number;
  incorrect: number;
  percentagePct: number;
  accuracyPct: number;
}

/**
 * Computes consistent hero totals for Cloze and mixed MCQ+Cloze attempts
 * directly from per-question grades so stale summary fields can never
 * display "0 / 40" when questions are graded.
 */
export function computeMixedAttemptRollup(params: {
  questionList: QuestionAnswer[];
  totalQuestions: number;
  maxScore: number;
  correctMarksPerQ: number;
  incorrectMarksPerQ: number;
  isClozeQuestion: (qNo: number) => boolean;
  isQuestionAnswered: (q: QuestionAnswer) => boolean;
  getAssessmentMarks: (
    qNo: number,
    assessment?: SubjectiveAssessment,
    explicitMarks?: number,
  ) => number;
}): MixedAttemptRollup | null {
  const {
    questionList,
    totalQuestions,
    maxScore,
    correctMarksPerQ,
    incorrectMarksPerQ,
    isClozeQuestion,
    isQuestionAnswered,
    getAssessmentMarks,
  } = params;

  const hasClozeGrades = questionList.some(
    (q) =>
      isClozeQuestion(q.questionNo) &&
      (q.subjectiveAssessment !== undefined || q.subjectiveMarks !== undefined),
  );
  if (!hasClozeGrades) return null;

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
  return {
    score: roundedScore,
    maxScore,
    answered,
    unattempted: Math.max(0, totalQuestions - answered),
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
}
