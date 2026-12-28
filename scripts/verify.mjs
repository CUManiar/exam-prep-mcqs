import assert from "node:assert/strict";
import { mergeAttemptPreserveNewerNotes } from "../src/lib/attemptMerge.ts";
import { computeMixedAttemptRollup } from "../src/lib/attemptRollup.ts";
import {
  extractExplicitPyqFromExplanation,
  extractInlineMatchingLists,
} from "../src/lib/markdownPaperParser.ts";

// 1. Stale tab marking Q1 reviewed must NOT wipe newer MCP score/marks/comment
const mcpRemote = {
  id: "att_1",
  paperId: "p1",
  paperLabel: "Cloze Test",
  category: "prelims",
  examType: "objective",
  mode: "practice",
  startedAt: "2026-12-28T06:00:00Z",
  totalQuestions: 2,
  totalMarks: 2,
  correctMarks: 1,
  incorrectMarks: 0,
  timeMinutes: 10,
  durationSeconds: 100,
  answered: 2,
  correct: 1,
  partial: 1,
  incorrect: 0,
  unattempted: 0,
  score: 1.5,
  maxScore: 2,
  accuracyPct: 75,
  answers: {
    1: {
      questionNo: 1,
      selected: "Constraint",
      isCorrect: null,
      subjectiveMarks: 1,
      subjectiveAssessment: "strong",
      evaluationComment: "Full marks. Exact term.",
      evaluationSource: "mcp",
      evaluationUpdatedAt: "2026-12-28T06:49:01.788Z",
    },
    2: {
      questionNo: 2,
      selected: "Partial ans",
      isCorrect: null,
      subjectiveMarks: 0.5,
      subjectiveAssessment: "partial",
      evaluationComment: "Half mark.",
      evaluationSource: "mcp",
      evaluationUpdatedAt: "2026-12-28T06:49:01.788Z",
    },
  },
};

const staleLocal = {
  ...mcpRemote,
  score: 0,
  correct: 0,
  partial: 0,
  incorrect: 0,
  accuracyPct: 0,
  answers: {
    1: {
      questionNo: 1,
      selected: "Constraint",
      isCorrect: null,
      reviewed: true,
      reviewedAt: "2026-12-28T07:20:14.791Z",
    },
    2: {
      questionNo: 2,
      selected: "Partial ans",
      isCorrect: null,
    },
  },
};

const merged = mergeAttemptPreserveNewerNotes(staleLocal, mcpRemote);
assert.equal(merged.score, 1.5, "Must preserve newer MCP total score");
assert.equal(merged.correct, 1, "Must preserve newer MCP correct count");
assert.equal(merged.partial, 1, "Must preserve newer MCP partial count");
assert.equal(merged.answers[1].subjectiveMarks, 1, "Must preserve Q1 marks");
assert.equal(
  merged.answers[1].subjectiveAssessment,
  "strong",
  "Must preserve Q1 assessment",
);
assert.equal(
  merged.answers[1].evaluationComment,
  "Full marks. Exact term.",
  "Must preserve Q1 comment",
);
assert.equal(merged.answers[1].reviewed, true, "Must keep local reviewed flag");
assert.equal(merged.answers[2].subjectiveMarks, 0.5, "Must preserve Q2 marks");

// 2. Newer local evaluation MUST win over older remote evaluation
const newerLocal = {
  ...mcpRemote,
  score: 2,
  correct: 2,
  partial: 0,
  answers: {
    ...mcpRemote.answers,
    2: {
      questionNo: 2,
      selected: "Partial ans",
      isCorrect: null,
      subjectiveMarks: 1,
      subjectiveAssessment: "strong",
      evaluationComment: "Regraded to full marks.",
      evaluationSource: "manual",
      evaluationUpdatedAt: "2026-12-28T08:00:00.000Z",
    },
  },
};
const merged2 = mergeAttemptPreserveNewerNotes(newerLocal, mcpRemote);
assert.equal(merged2.score, 2, "Newer local score must win");
assert.equal(
  merged2.answers[2].subjectiveMarks,
  1,
  "Newer local marks must win",
);
assert.equal(
  merged2.answers[2].evaluationComment,
  "Regraded to full marks.",
  "Newer local comment must win",
);

// 3. Inline List-I / List-II matching extraction (unequal 4 vs 5 rows)
const listText = `Match List-I with List-II:
List-I (Article)
A – Article 54
B – Article 75
C – Article 155
D – Article 164
List-II (Content)
1 – Election of President
2 – Appointment of PM
3 – Appointment of Governor
4 – Appointment of CM
5 – Composition of Assemblies`;
const table = extractInlineMatchingLists(listText);
assert.ok(table, "Should detect inline List-I/List-II");
assert.equal(table.items.length, 5, "Should preserve unequal row count (5)");
assert.equal(table.headers.left, "List-I (Article)");
assert.equal(table.headers.right, "List-II (Content)");
assert.equal(table.items[4].label, "", "Missing left cell label should be empty");
assert.equal(table.items[4].rightLabel, "5", "5th right cell label should be 5");

// 4. Explicit PYQ extraction (ignores 'not a PYQ' and historical dates)
assert.equal(
  extractExplicitPyqFromExplanation("<p><b>PYQ:</b> 2024, as is.</p>"),
  "2024",
);
assert.equal(
  extractExplicitPyqFromExplanation("<p><b>PYQ</b>: not a PYQ</p>"),
  "",
);
assert.equal(
  extractExplicitPyqFromExplanation("<p>SC case (1996) ruled that...</p>"),
  "",
);

// 5. Shared Cloze / mixed attempt rollup
const rollup = computeMixedAttemptRollup({
  questionList: [
    {
      questionNo: 1,
      selected: "Constraint",
      isCorrect: null,
      subjectiveMarks: 1,
      subjectiveAssessment: "strong",
    },
    {
      questionNo: 2,
      selected: "Repress",
      isCorrect: null,
      subjectiveMarks: 0.5,
      subjectiveAssessment: "partial",
    },
    {
      questionNo: 3,
      selected: "Fatalistic",
      isCorrect: null,
      subjectiveMarks: 0,
      subjectiveAssessment: "needs-work",
    },
    {
      questionNo: 4,
      selected: null,
      isCorrect: null,
    },
  ],
  totalQuestions: 4,
  maxScore: 4,
  correctMarksPerQ: 1,
  incorrectMarksPerQ: 0,
  isClozeQuestion: () => true,
  isQuestionAnswered: (q) => Boolean(q.selected && q.selected.trim()),
  getAssessmentMarks: (_qNo, _a, m) => m ?? 0,
});
assert.ok(rollup, "Rollup should compute for graded Cloze questions");
assert.equal(rollup.score, 1.5);
assert.equal(rollup.correct, 1);
assert.equal(rollup.partial, 1);
assert.equal(rollup.incorrect, 1);
assert.equal(rollup.unattempted, 1);
assert.equal(rollup.percentagePct, 37.5);
assert.equal(rollup.accuracyPct, 50);

console.log("ALL VERIFY ASSERTIONS PASSED");
