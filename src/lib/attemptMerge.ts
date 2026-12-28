import type { Attempt, QuestionAnswer } from "./types";

function isNonEmpty(val?: string | null): boolean {
  return typeof val === "string" && val.trim().length > 0;
}

function parseIsoMs(val?: string | null): number {
  if (!val) return 0;
  const ms = Date.parse(val);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Prevent a stale open tab or auto-heal write from silently wiping newer
 * evaluation comments, strategy reflections, scratchpad notes, or uploaded
 * submission booklets written by MCP or another tab.
 */
export function mergeAttemptPreserveNewerNotes(
  incoming: Attempt,
  existing?: Attempt | null,
): Attempt {
  if (!existing) return incoming;

  const generalNotes =
    !isNonEmpty(incoming.generalNotes) && isNonEmpty(existing.generalNotes)
      ? existing.generalNotes
      : incoming.generalNotes;

  const userSubmissionPdfUrl =
    incoming.userSubmissionPdfUrl || existing.userSubmissionPdfUrl;
  const userSubmissionPageUrls =
    incoming.userSubmissionPageUrls &&
    incoming.userSubmissionPageUrls.length > 0
      ? incoming.userSubmissionPageUrls
      : existing.userSubmissionPageUrls;

  const mergedAnswers: Record<number, QuestionAnswer> = {
    ...(existing.answers || {}),
  };

  for (const [key, incAns] of Object.entries(incoming.answers || {})) {
    const qNo = Number(key);
    const exAns = existing.answers?.[qNo];
    if (!exAns) {
      mergedAnswers[qNo] = incAns;
      continue;
    }

    const existingHasComment = isNonEmpty(exAns.evaluationComment);
    const incomingHasComment = isNonEmpty(incAns.evaluationComment);
    const existingEvalMs = parseIsoMs(exAns.evaluationUpdatedAt);
    const incomingEvalMs = parseIsoMs(incAns.evaluationUpdatedAt);
    const existingIsNewerEval =
      existingEvalMs > incomingEvalMs &&
      (exAns.evaluationSource === "mcp" ||
        existingHasComment ||
        exAns.subjectiveMarks !== undefined ||
        exAns.subjectiveAssessment !== undefined);
    const existingIsNewerComment =
      existingHasComment &&
      (!incomingHasComment || existingEvalMs > incomingEvalMs);

    const preservedCommentFields = existingIsNewerComment
      ? {
          evaluationComment: exAns.evaluationComment,
          evaluationSource: exAns.evaluationSource,
          evaluationUpdatedAt: exAns.evaluationUpdatedAt,
        }
      : {
          evaluationComment: incAns.evaluationComment,
          evaluationSource: incAns.evaluationSource,
          evaluationUpdatedAt: incAns.evaluationUpdatedAt,
        };

    // If the existing remote row has a newer MCP/evaluator grade timestamp,
    // never let a stale tab or pending local retry overwrite its score/marks.
    const preservedGradeFields = existingIsNewerEval
      ? {
          ...(exAns.subjectiveMarks !== undefined
            ? { subjectiveMarks: exAns.subjectiveMarks }
            : {}),
          ...(exAns.subjectiveAssessment !== undefined
            ? { subjectiveAssessment: exAns.subjectiveAssessment }
            : {}),
          ...(exAns.isCorrect !== undefined
            ? { isCorrect: exAns.isCorrect }
            : {}),
          ...(exAns.maxMarks !== undefined ? { maxMarks: exAns.maxMarks } : {}),
        }
      : {};

    const note =
      !isNonEmpty(incAns.note) && isNonEmpty(exAns.note)
        ? exAns.note
        : incAns.note;

    mergedAnswers[qNo] = {
      ...exAns,
      ...incAns,
      ...preservedCommentFields,
      ...preservedGradeFields,
      note,
      submissionFileUrl: incAns.submissionFileUrl || exAns.submissionFileUrl,
      submissionFileName: incAns.submissionFileName || exAns.submissionFileName,
    };
  }

  // If any answer on `existing` had a strictly newer evaluation timestamp,
  // keep `existing`'s top-level aggregate score fields aligned so stale writes don't regress totals.
  let hasNewerExistingEval = false;
  for (const [key, exAns] of Object.entries(existing.answers || {})) {
    const incAns = incoming.answers?.[Number(key)];
    if (
      parseIsoMs(exAns?.evaluationUpdatedAt) >
      parseIsoMs(incAns?.evaluationUpdatedAt)
    ) {
      hasNewerExistingEval = true;
      break;
    }
  }

  return {
    ...incoming,
    ...(hasNewerExistingEval
      ? {
          score: existing.score,
          maxScore: existing.maxScore,
          accuracyPct: existing.accuracyPct,
          percentagePct: existing.percentagePct ?? incoming.percentagePct,
          correct: existing.correct,
          partial: existing.partial ?? incoming.partial,
          incorrect: existing.incorrect,
          unattempted: existing.unattempted,
        }
      : {}),
    generalNotes,
    userSubmissionPdfUrl,
    userSubmissionPageUrls,
    answers: mergedAnswers,
  };
}
