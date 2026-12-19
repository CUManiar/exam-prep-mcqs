import { reviewMarks, signedMarks } from "../src/lib/markDisplay.ts";
import { mergeAttemptPreserveNewerNotes } from "../src/lib/attemptMerge.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPractice,
  diagnostics,
  topicStats,
} from "../src/lib/practicePlan.ts";
import {
  queueAttempt,
  pending,
  mergeAttempts,
  retryAttempts,
  recent,
  forgetAttempt,
} from "../src/lib/attemptRecovery.ts";
import { recordUsage } from "../src/lib/aiUsage.ts";
import {
  extractQuestionMaxMarks,
  extractWordLimit,
  formatQuestionMarksSchedule,
  hydratePaperParsedQuestions,
  parseMarkdownHeader,
  parseQuestionMarksSchedule,
  parseQuestionnaireMarkdown,
} from "../src/lib/markdownPaperParser.ts";
import {
  computeSubjectiveAttemptMetrics,
  getExplicitSubjectiveQuestionMaxMarks,
  getMarksScaleRubricNote,
  getSubjectiveQuestionMaxMarks,
  getSubjectiveQuestionScoredMarks,
  inferSubjectiveTestScope,
  isAttemptIncludedInSubjectiveDashboard,
  isSubjectiveQuestionAttempted,
  resolveSubjectivePaperTotalMarks,
} from "../src/lib/subjective.ts";
import { inferPaperStream } from "../src/lib/paperStream.ts";
import {
  UPSC_CATEGORY_BENCHMARKS,
  evaluateGsCutoffBand,
  computeNegativeLeakageMetrics,
  computeOverconfidenceMetrics,
  computeStreamProjectionMetrics,
} from "../src/lib/diagnosticsMath.ts";
import { validatePaperImportInput } from "../src/lib/mcpPaperSpec.ts";
const storage = {};
Object.defineProperty(globalThis, "localStorage", {
  value: Object.defineProperties(storage, {
    getItem: { value: (k) => storage[k] ?? null },
    setItem: { value: (k, v) => (storage[k] = v) },
    removeItem: { value: (k) => delete storage[k] },
  }),
  configurable: true,
});
const q = {
  text: "Which is correct?",
  options: { A: "First", B: "Second" },
  answer: "B",
  questionNo: 10,
};
const a = {
  id: "a",
  paperId: "x",
  answered: 1,
  startedAt: "2026-01-01",
  finishedAt: "2026-01-01",
  correctMarks: 2,
  incorrectMarks: 2 / 3,
  answers: {
    1: {
      questionNo: 1,
      selected: "A",
      isCorrect: false,
      topic: "Parliament",
      confidence: "guess",
    },
  },
};
test("unique keyed questions retain answer and citation after renumbering", () => {
  const p = buildPractice(
    [q, { ...q, text: " Which is correct? ", citation: { title: "Article" } }],
    10,
    false,
  );
  assert.equal(p.totalQuestions, 1);
  assert.equal(p.answerKey[1], "B");
  assert.equal(p.parsedQuestions[0].citation.title, "Article");
  assert.equal(q.questionNo, 10);
});
test("full GS and CSAT mocks last 120 minutes and carry 200 marks", () => {
  for (const csat of [true, false]) {
    const p = buildPractice(
      Array.from({ length: csat ? 80 : 100 }, (_, i) => ({
        ...q,
        text: String(i),
      })),
      100,
      csat,
    );
    assert.equal(p.timeMinutes, 120);
    assert.equal(p.totalMarks, 200);
    assert.equal(p.incorrectMarks, p.correctMarks / 3);
  }
  assert.throws(() => buildPractice([], 10, true));
});
test("retention excludes immediate retests and preserves negative marks", () => {
  const b = {
    ...a,
    finishedAt: "2026-01-08",
    answers: { 1: { ...a.answers[1], isCorrect: true } },
  };
  const d = diagnostics([b, a]);
  assert.equal(d.retained, 1);
  assert.equal(d.methods.get("guess").penalties, 2 / 3);
  assert.equal(
    diagnostics([a, { ...b, finishedAt: "2026-01-02" }]).retested,
    0,
  );
  assert.equal(topicStats([a, b])[0][1].wrong, 1);
});
test("failed saves stay isolated and restore on retry", async () => {
  assert.equal(await queueAttempt(a, "one", async () => false), false);
  assert.equal(pending("two").length, 0);
  assert.equal(mergeAttempts("one", [], new Set())[0].id, a.id);
  await retryAttempts("one", new Set(), async () => true);
  assert.equal(pending("one").length, 0);
  assert.equal(recent("one").length, 1);
  forgetAttempt("one", a.id);
  assert.equal(recent("one").length, 0);
});
test("deleted attempts never replay", async () => {
  await queueAttempt(a, "two", async () => false);
  let calls = 0;
  await retryAttempts("two", new Set(["a"]), async () => {
    calls++;
    return true;
  });
  assert.equal(calls, 0);
  assert.equal(pending("two").length, 0);
});
test("older in-flight saves cannot clear newer edits", async () => {
  let release;
  const first = queueAttempt(
    a,
    "three",
    () => new Promise((r) => (release = r)),
  );
  await Promise.resolve();
  const second = queueAttempt({ ...a, score: 12 }, "three", async () => false);
  release(true);
  await Promise.all([first, second]);
  assert.equal(pending("three")[0].score, 12);
});
test("AI usage omits prompts and only estimates configured rates", (t) => {
  const logs = [];
  t.mock.method(console, "info", (msg) => logs.push(JSON.parse(msg)));
  process.env.AI_USD_PER_MILLION = '{"sample":{"input":1,"output":2}}';
  for (const model of ["sample", "other"])
    recordUsage(model, {
      prompt: "sensitive",
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    });
  assert.equal(logs[0].estimatedUsd, 0.00002);
  assert.equal(logs[1].estimatedUsd, null);
  assert.ok(!JSON.stringify(logs).includes("sensitive"));
});
import { formatDateTime } from "../src/lib/displayDates.ts";
test("24-hour dates preserve calendar days and pad September and midnight", () => {
  assert.equal(formatDateTime("2026-09-01T00:04"), "01 Sep 2026 00:04");
  assert.equal(formatDateTime("2026-12-15T23:30"), "15 Dec 2026 23:30");
  assert.equal(formatDateTime("2026-01-02"), "02 Jan 2026");
  assert.equal(formatDateTime("invalid"), "invalid");
});
import {
  keyedQuestion,
  recallSet,
  priorityTopics,
  mistakeSignal,
} from "../src/lib/practicePlan.ts";
test("custom practice normalizes keys, rejects ungraded items and prioritizes misses", () => {
  const question = keyedQuestion(
    { ...q, answer: "(b)" },
    { subject: "Polity" },
  );
  assert.equal(question.answer, "B");
  assert.equal(keyedQuestion({ ...q, answer: "X" }, {}), null);
  const history = [
    { ...a, answers: { 1: { ...a.answers[1], questionText: q.text } } },
  ];
  const paper = recallSet(
    [{ ...q, text: "New question" }, question],
    history,
    1,
    false,
    "Polity",
  );
  assert.equal(paper.parsedQuestions[0].text, q.text);
  assert.equal(paper.answerKey[1], "B");
  assert.equal(mistakeSignal(a.answers[1]), "Guess");
  assert.equal(mistakeSignal({ ...a.answers[1], confidence: undefined }), "");
});
test("generic paper names cannot become priority topics", () => {
  const mixed = {
    ...a,
    answers: { 1: { ...a.answers[1], topic: "Combined" } },
  };
  assert.deepEqual(
    priorityTopics([a, mixed, mixed, a]).map(([k]) => k),
    ["Parliament"],
  );
});
import { nextInterval } from "../src/lib/revisionInterval.ts";
test("card intervals adapt to review history and reset after a lapse", () => {
  const first = { intervalDays: 1, repetitions: 0, easeFactor: 2.5 };
  const second = nextInterval(first, "good");
  assert.equal(second.intervalDays, 3);
  assert.equal(nextInterval(second, "good").intervalDays, 7);
  const lapse = nextInterval(second, "again");
  assert.equal(lapse.intervalDays, 1);
  assert.equal(lapse.repetitions, 0);
  assert.ok(lapse.easeFactor < first.easeFactor);
});
import { loadPracticePapers } from "../src/lib/loadPracticePapers.ts";
test("45 metadata-only papers load automatically in bounded batches", async () => {
  const ids = Array.from({ length: 45 }, (_, i) => String(i));
  const batches = [],
    updates = [];
  await loadPracticePapers(
    ids,
    async (slice) => {
      batches.push(slice.length);
      return slice.map((id) => ({ id }));
    },
    (done, papers) => updates.push({ done, papers }),
    () => false,
  );
  assert.deepEqual(batches, [12, 12, 12, 9]);
  assert.deepEqual(
    updates.map((r) => r.done),
    [12, 24, 36, 45],
  );
  assert.deepEqual(
    updates.at(-1).papers.map((p) => p.id),
    ids,
  );
});
test("late responses cannot cross accounts and failed batches preserve other results", async () => {
  let cancelled = false;
  const results = [];
  const ids = Array.from({ length: 13 }, (_, i) => String(i));
  await loadPracticePapers(
    ids,
    async (slice) => {
      cancelled = true;
      return slice.map((id) => ({ id }));
    },
    () => assert.fail("stale response"),
    () => cancelled,
  );
  await loadPracticePapers(
    ids,
    async (slice) => {
      if (slice.length === 12) throw Error("offline");
      return [{ id: "12" }, { id: "other" }];
    },
    (_, papers) => results.push(...papers),
    () => false,
  );
  assert.deepEqual(results, [{ id: "12" }]);
});
import {
  isPrelimsPaper,
  prelimsHistory,
  focusTopic,
} from "../src/lib/prelimsScope.ts";
test("Sociology cannot enter GS practice through a mislabeled paper or a mixed-paper snapshot", () => {
  const p = {
    id: "x",
    category: "prelims",
    examType: "objective",
    label: "Prelims GS I",
    subject: "Combined",
  };
  assert.equal(isPrelimsPaper({ ...p, title: "Sociology Paper I" }), false);
  assert.equal(
    isPrelimsPaper({
      ...p,
      paperStream: "Optional",
      optionalName: "Sociology",
    }),
    false,
  );
  assert.equal(isPrelimsPaper({ ...p, category: "mains" }), false);
  assert.equal(
    keyedQuestion({ ...q, subject: "Sociology", topic: "Family" }, p),
    null,
  );
  const attempt = {
    ...a,
    category: "prelims",
    examType: "objective",
    paperLabel: p.label,
    answers: {
      1: { ...a.answers[1], subject: "Sociology" },
      2: { ...a.answers[1], questionNo: 2, topic: "History" },
      3: { ...a.answers[1], questionNo: 3 },
    },
  };
  const rows = prelimsHistory(
    [attempt],
    [
      {
        ...p,
        parsedQuestions: [{ ...q, questionNo: 3, chapter: "Sociology" }],
      },
    ],
  );
  assert.deepEqual(Object.keys(rows[0].answers), ["2"]);
  assert.equal(rows[0].answered, 1);
  assert.equal(Object.keys(attempt.answers).length, 3);
  assert.equal(
    prelimsHistory([{ ...attempt, paperLabel: "Sociology – Basics" }], [])
      .length,
    0,
  );
  assert.equal(focusTopic({ subject: "Indian Polity" }), "Polity");
  assert.equal(
    focusTopic({ topic: "GS Paper I", subject: "History" }),
    "History",
  );
});
import {
  protectDraft,
  separatePractice,
  savePractice,
  readPractice,
  clearPractice,
  savedPractice,
} from "../src/lib/parallelPractice.ts";
test("a custom practice set and mock preserve the original draft across save, resume and finish", () => {
  const original = { paperId: "main", answers: { 1: { selected: "C" } } };
  localStorage.setItem("exam_prep_active_draft_v2", JSON.stringify(original));
  for (const mode of ["mock", "practice"]) {
    const paper = buildPractice([q], 1, false);
    assert.equal(protectDraft(paper, null), paper);
    const separate = protectDraft(paper, original);
    assert.equal(protectDraft(separate, original), separate);
    assert.ok(separatePractice(separate.id));
    const draft = {
      paperId: separate.id,
      mode,
      answers: { 1: { selected: "A" } },
    };
    assert.ok(savePractice("user", draft));
    assert.equal(readPractice("other", separate.id), null);
    assert.deepEqual(savedPractice("user"), [draft]);
    clearPractice("user", separate.id);
    assert.deepEqual(savedPractice("user"), []);
    assert.deepEqual(
      JSON.parse(localStorage.getItem("exam_prep_active_draft_v2")),
      original,
    );
  }
});

test("GS and CSAT show compact marks and score with unrounded penalties", () => {
  const questions = Array.from({ length: 5 }, (_, i) => ({
    questionNo: i + 1,
    text: "Q" + i,
    answer: "A",
  }));
  for (const csat of [false, true]) {
    const paper = buildPractice(questions, 5, csat);
    assert.equal(signedMarks(paper.correctMarks), csat ? "+2.5" : "+2");
    assert.equal(signedMarks(-paper.incorrectMarks), csat ? "-0.83" : "-0.67");
    assert.equal(paper.incorrectMarks * 3, paper.correctMarks);
  }
  assert.equal(signedMarks(-0), "0");
  assert.equal(signedMarks(-0.001), "0");
});

test("review preserves partial credit and aggregates penalties before rounding", () => {
  assert.deepEqual(reviewMarks(6.45, 2, 0), {
    grossCorrectMarks: 6.45,
    negativePenaltyMarks: 0,
  });
  assert.deepEqual(reviewMarks(2.33, 1, 2 / 3), {
    grossCorrectMarks: 3,
    negativePenaltyMarks: 0.67,
  });
  assert.deepEqual(reviewMarks(2, 3, 2 / 3), {
    grossCorrectMarks: 4,
    negativePenaltyMarks: 2,
  });
});

import { collectCaQuestions } from "../src/lib/caQuiz.ts";
import { matchesEvidence, quizPeriod } from "../src/lib/caSources.ts";

test("CA collector preserves valid partial batches, deduplicates, and supports unsourced fallback", async () => {
  const validMcq = {
    text: "1. Consider the following statements about monetary policy.",
    options: { A: "1 only", B: "2 only", C: "Both 1 and 2", D: "Neither" },
    answer: "A",
    explanation: "Statement 1 is correct.",
    sourceId: 0,
    relevance: "Economy — monetary policy framework.",
  };
  let calls = 0;
  const partial = await collectCaQuestions(
    3,
    ["Consider the following statements about monetary policy."],
    async () => {
      calls++;
      return [
        validMcq,
        {
          ...validMcq,
          text: "Which body publishes the Financial Stability Report?",
        },
      ];
    },
    { requireSource: true },
  );
  assert.equal(calls, 2);
  assert.equal(partial.length, 1);
  assert.equal(
    partial[0].text,
    "Which body publishes the Financial Stability Report?",
  );

  const fallback = await collectCaQuestions(
    1,
    [],
    async () => [
      {
        text: "With reference to carbon markets, consider the following.",
        options: { A: "1", B: "2", C: "3", D: "4" },
        answer: "b",
        explanation:
          "Reference: PIB (Nov 2026) — Carbon Credit Trading Scheme.",
        referenceQuery: "Carbon Credit Trading Scheme PIB",
      },
    ],
    { requireSource: false },
  );
  assert.equal(fallback.length, 1);
  assert.equal(
    matchesEvidence(
      "The committee’s “revised” guidelines — released today — cover states.",
      'committee\'s "revised" guidelines - released',
    ),
    true,
  );
  assert.equal(quizPeriod("Specific Date", "2099-01-01"), null);
  assert.deepEqual(
    quizPeriod("Specific Date", "2026-01-15", new Date("2026-01-20T00:00:00Z")),
    ["2026-01-15", "2026-01-15"],
  );
});

test("subjective variable marks parsing, mini-test scope, and dashboard inclusion flag", () => {
  const md = `EXAM: Sociology Topic Paper – Durkheim Suicide
SUBJECT: Sociology
TEST SCOPE: unit
OVERALL DASHBOARD: Exclude
TIME: 45 Minutes
---
[Subject: Sociology | Topic: Suicide | Marks: 1 | Words: 15]
Define anomie in one sentence.
---
Write Durkheim's definition of suicide. (2 marks, 20 words)
---
[Marks: 5]
Distinguish between egoistic and altruistic suicide in brief. (75 words)
---
Critically examine Durkheim's social integration thesis. (15 marks)`;

  const header = parseMarkdownHeader(md);
  assert.equal(header.subjectiveScope, "unit");
  assert.equal(header.includeInSubjectiveDashboard, false);

  const questions = parseQuestionnaireMarkdown(md);
  assert.equal(questions.length, 4);
  assert.equal(questions[0].maxMarks, 1);
  assert.equal(questions[0].wordLimit, 15);
  assert.equal(questions[1].maxMarks, 2);
  assert.equal(questions[1].wordLimit, 20);
  assert.equal(questions[2].maxMarks, 5);
  assert.equal(questions[2].wordLimit, 75);
  assert.equal(questions[3].maxMarks, 15);
  assert.equal(questions[3].wordLimit, 250);

  assert.equal(extractQuestionMaxMarks("Explain briefly [2.5 marks]"), 2.5);
  assert.equal(extractWordLimit("Answer in 10 words."), 10);

  const totalMarks = resolveSubjectivePaperTotalMarks(questions);
  assert.equal(totalMarks, 23);

  const unitPaper = {
    id: "unit_1",
    year: "2026",
    category: "mains",
    examType: "subjective",
    subject: "Sociology",
    label: "Sociology Topic Paper – Durkheim Suicide",
    totalQuestions: 4,
    totalMarks,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 45,
    qpUrl: "local://interactive_markdown",
    answerKey: {},
    parsedQuestions: questions,
    subjectiveScope: header.subjectiveScope,
    includeInSubjectiveDashboard: header.includeInSubjectiveDashboard,
  };

  assert.equal(inferSubjectiveTestScope(unitPaper), "unit");
  assert.equal(getSubjectiveQuestionMaxMarks(1, unitPaper), 1);
  assert.equal(getSubjectiveQuestionMaxMarks(2, unitPaper), 2);
  assert.equal(getSubjectiveQuestionMaxMarks(3, unitPaper), 5);
  assert.equal(getSubjectiveQuestionMaxMarks(4, unitPaper), 15);

  const partialMarkedPaper = {
    ...unitPaper,
    totalQuestions: 4,
    totalMarks: 20,
    parsedQuestions: [
      { questionNo: 1, text: "Q1", options: {}, maxMarks: 2 },
      { questionNo: 2, text: "Q2", options: {}, maxMarks: 2 },
      { questionNo: 3, text: "Q3", options: {} },
      { questionNo: 4, text: "Q4", options: {} },
    ],
  };
  assert.equal(getSubjectiveQuestionMaxMarks(3, partialMarkedPaper), 8);

  assert.match(getMarksScaleRubricNote(1, 15), /single exact term|1–2 mark/i);
  assert.equal(
    isAttemptIncludedInSubjectiveDashboard(
      { examType: "subjective" },
      unitPaper,
    ),
    false,
  );
  assert.equal(
    isAttemptIncludedInSubjectiveDashboard(
      { examType: "subjective", includeInSubjectiveDashboard: true },
      unitPaper,
    ),
    true,
  );
  assert.equal(
    isAttemptIncludedInSubjectiveDashboard({ examType: "subjective" }, null),
    true,
  );
});

test("diagnostics cards match headline to Now value and express trends in percentage terms", () => {
  const mkMock = (idx, score, incorrect, sureWrong, paperStream = "GS") => ({
    id: `m_${idx}`,
    paperId: `p_${idx}`,
    paperLabel: paperStream === "CSAT" ? "CSAT Mock" : "GS Mock",
    category: "prelims",
    examType: "objective",
    paperStream,
    mode: "mock",
    startedAt: `2026-12-0${9 - idx}T10:00:00Z`,
    finishedAt: `2026-12-0${9 - idx}T12:00:00Z`,
    totalQuestions: 100,
    totalMarks: 200,
    correctMarks: 2,
    incorrectMarks: 0.667,
    timeMinutes: 120,
    durationSeconds: 3600,
    answered: 70,
    correct: 40,
    incorrect,
    unattempted: 30,
    score,
    maxScore: 200,
    percentagePct: Math.round((score / 200) * 1000) / 10,
    accuracyPct: 60,
    answers: Object.fromEntries([
      ...Array.from({ length: sureWrong }, (_, k) => [
        k + 1,
        {
          questionNo: k + 1,
          selected: "A",
          isCorrect: false,
          confidence: "sure",
        },
      ]),
      ...Array.from({ length: Math.max(0, incorrect - sureWrong) }, (_, k) => [
        sureWrong + k + 1,
        {
          questionNo: sureWrong + k + 1,
          selected: "B",
          isCorrect: false,
          confidence: "50-50",
        },
      ]),
    ]),
  });

  // 5 GS mocks newest-first: recent 3 avg = (90+86+85.6)/3 = 87.2, prior 2 avg = (72+70.2)/2 = 71.1
  const mocksNewestFirst = [
    mkMock(1, 90, 6, 1),
    mkMock(2, 86, 6, 1),
    mkMock(3, 85.6, 6, 1),
    mkMock(4, 72, 12, 4),
    mkMock(5, 70.2, 12, 4),
  ];

  const gs = computeStreamProjectionMetrics(
    mocksNewestFirst,
    "GS",
    92.0,
    105.0,
  );
  assert.ok(gs);
  assert.equal(gs.priorAvgScore, 71.1);
  assert.equal(gs.recentAvgScore, 87.2);
  assert.ok(gs.predictedScore >= 82 && gs.predictedScore <= 95);
  assert.equal(gs.cutoffMargin, Math.round((gs.predictedScore - 92) * 10) / 10);
  assert.equal(
    gs.safetyMargin,
    Math.round((gs.predictedScore - 105) * 10) / 10,
  );
  assert.equal(gs.trendDeltaPct, 22.6);

  // Inclusive small topical quiz (20 Qs, 40 marks, 90% = 180/200) should NOT hijack full-mock baseline
  const withMiniQuiz = [
    {
      ...mkMock(0, 36, 1, 0, "GS"),
      totalQuestions: 20,
      totalMarks: 40,
      maxScore: 40,
      answered: 20,
    },
    ...mocksNewestFirst,
  ];
  const gsWithMini = computeStreamProjectionMetrics(
    withMiniQuiz,
    "GS",
    92.0,
    105.0,
  );
  assert.ok(gsWithMini);
  // Bounded dampening & 0.25 sample reliability keeps prediction realistic below 115
  assert.ok(
    gsWithMini.predictedScore > gs.predictedScore &&
      gsWithMini.predictedScore < 115,
  );

  // CSAT turnaround out of a slump (last 3: 132, 82, 50 vs prior 3: 52, -10, 54; older 2: 140, 140)
  const csatTurnaround = [
    mkMock(1, 132, 6, 1, "CSAT"),
    mkMock(2, 82, 6, 1, "CSAT"),
    mkMock(3, 50, 6, 1, "CSAT"),
    mkMock(4, 52, 12, 4, "CSAT"),
    mkMock(5, -10, 12, 4, "CSAT"),
    mkMock(6, 54, 12, 4, "CSAT"),
    mkMock(7, 140, 4, 1, "CSAT"),
    mkMock(8, 140, 4, 1, "CSAT"),
  ].map((m) => ({ ...m, totalQuestions: 80 }));
  const csat = computeStreamProjectionMetrics(
    csatTurnaround,
    "CSAT",
    66.67,
    75.0,
  );
  assert.ok(csat);
  assert.equal(csat.priorAvgScore, 32);
  assert.equal(csat.recentAvgScore, 88);
  // Size-aware EWMA + damped trend stays grounded (80..98) without overshooting past 100
  assert.ok(csat.predictedScore >= 80 && csat.predictedScore <= 98);
  assert.equal(csat.trendDeltaPct, 175);

  const over = computeOverconfidenceMetrics(mocksNewestFirst, []);
  assert.ok(over.predictedRate >= 10 && over.predictedRate <= 25);
  assert.equal(over.recentRate, 17);
  assert.equal(over.priorRate, 33);
  assert.equal(over.rateDelta, -16);

  const neg = computeNegativeLeakageMetrics(mocksNewestFirst);
  assert.ok(
    neg.predictedPenaltyPerMock >= 2 && neg.predictedPenaltyPerMock <= 6,
  );
  assert.equal(neg.recentAvgPenaltyPerMock, 4);
  assert.equal(neg.priorAvgPenaltyPerMock, 8);
  assert.equal(neg.penaltyDeltaPct, -50);
});

test("MCP paper import validator rejects ambiguous or mismatched payloads strictly", () => {
  const basePaper = {
    id: "p_subj",
    year: "2026",
    category: "mains",
    examType: "subjective",
    subject: "Sociology",
    label: "Unit Test",
    totalQuestions: 2,
    totalMarks: 12,
    correctMarks: 0,
    incorrectMarks: 0,
    timeMinutes: 30,
    qpUrl: "local://interactive_markdown",
    answerKey: {},
    markdownContent: "---\nQ1\n---\nQ2",
    parsedQuestions: [
      { questionNo: 1, text: "Define anomie", options: {}, maxMarks: 2 },
      { questionNo: 2, text: "Explain suicide", options: {}, maxMarks: 10 },
    ],
  };

  assert.equal(
    validatePaperImportInput(
      {
        examType: "subjective",
        category: "mains",
        totalQuestions: 2,
        totalMarks: 12,
      },
      basePaper,
    ).valid,
    true,
  );

  const badUnknown = validatePaperImportInput(
    { exam_type: "subjective" },
    basePaper,
  );
  assert.equal(badUnknown.valid, false);
  assert.match(badUnknown.errors[0], /Unrecognized paper field/);

  const badMarksSum = validatePaperImportInput(
    {
      examType: "subjective",
      category: "mains",
      totalQuestions: 2,
      totalMarks: 20,
    },
    basePaper,
  );
  assert.equal(badMarksSum.valid, false);
  assert.match(badMarksSum.errors[0], /Marks mismatch/);

  const badMcqInSubj = validatePaperImportInput(
    { examType: "subjective", category: "mains" },
    {
      ...basePaper,
      parsedQuestions: [
        { questionNo: 1, text: "Q1", options: { A: "1", B: "2" }, maxMarks: 2 },
        { questionNo: 2, text: "Q2", options: {}, maxMarks: 10 },
      ],
    },
  );
  assert.equal(badMcqInSubj.valid, false);
  assert.match(badMcqInSubj.errors[0], /cannot include MCQ options/);
});

test("UPSC GS cutoff benchmarks and band evaluation reflect 2025-calibrated tiers", () => {
  assert.equal(UPSC_CATEGORY_BENCHMARKS.UR.cutoff, 93);
  assert.equal(UPSC_CATEGORY_BENCHMARKS.UR.safe, 105);
  assert.equal(UPSC_CATEGORY_BENCHMARKS.EWS.cutoff, 92);
  assert.equal(UPSC_CATEGORY_BENCHMARKS.OBC.cutoff, 90);
  assert.equal(UPSC_CATEGORY_BENCHMARKS.SC.cutoff, 84);
  assert.equal(UPSC_CATEGORY_BENCHMARKS.ST.cutoff, 83);

  assert.equal(evaluateGsCutoffBand(82.3, "UR").status, "below");
  assert.equal(evaluateGsCutoffBand(87.9, "UR").status, "below");
  assert.equal(evaluateGsCutoffBand(88, "UR").status, "borderline");
  assert.equal(evaluateGsCutoffBand(93, "UR").status, "borderline");
  assert.equal(evaluateGsCutoffBand(95.9, "UR").status, "borderline");
  assert.equal(evaluateGsCutoffBand(96, "UR").status, "likely-clear");
  assert.equal(evaluateGsCutoffBand(104.9, "UR").status, "likely-clear");
  assert.equal(evaluateGsCutoffBand(105, "UR").status, "safe");

  assert.equal(evaluateGsCutoffBand(86, "OBC").status, "borderline");
  assert.equal(evaluateGsCutoffBand(93, "OBC").status, "likely-clear");
  assert.equal(evaluateGsCutoffBand(85, "SC").status, "borderline");
  assert.equal(evaluateGsCutoffBand(96, "SC").status, "safe");
});

test("Subjective evaluation preserves needs-work marks, per-question caps, attempt status, and yield", () => {
  // Exact Durkheim marks [1, 1, 0, 0.5, 0.5, 0.5, 0, 1, 0.75, 1.5, 0.5, 2.5, 1, 0.5, 3.5, 5.5] -> 20.25 / 60 (33.75%)
  const answers = {
    1: {
      questionNo: 1,
      selected: "attempted",
      subjectiveAssessment: "strong",
      subjectiveMarks: 1,
    },
    2: {
      questionNo: 2,
      selected: "attempted",
      subjectiveAssessment: "strong",
      subjectiveMarks: 1,
    },
    3: {
      questionNo: 3,
      selected: "attempted",
      subjectiveAssessment: "needs-work",
      subjectiveMarks: 0,
    },
    4: {
      questionNo: 4,
      selected: "attempted",
      subjectiveAssessment: "partial",
      subjectiveMarks: 0.5,
    },
    5: {
      questionNo: 5,
      selected: "attempted",
      subjectiveAssessment: "partial",
      subjectiveMarks: 0.5,
    },
    6: {
      questionNo: 6,
      selected: "attempted",
      subjectiveAssessment: "partial",
      subjectiveMarks: 0.5,
    },
    7: {
      questionNo: 7,
      selected: "attempted",
      subjectiveAssessment: "needs-work",
      subjectiveMarks: 0,
    },
    8: {
      questionNo: 8,
      selected: "attempted",
      subjectiveAssessment: "partial",
      subjectiveMarks: 1,
    },
    9: {
      questionNo: 9,
      selected: "attempted",
      subjectiveAssessment: "needs-work",
      subjectiveMarks: 0.75,
    },
    10: {
      questionNo: 10,
      selected: "attempted",
      subjectiveAssessment: "partial",
      subjectiveMarks: 1.5,
    },
    11: {
      questionNo: 11,
      selected: null,
      subjectiveAssessment: "needs-work",
      subjectiveMarks: 0.5,
    },
    12: {
      questionNo: 12,
      selected: "attempted",
      subjectiveAssessment: "partial",
      subjectiveMarks: 2.5,
    },
    13: {
      questionNo: 13,
      selected: null,
      subjectiveAssessment: "needs-work",
      subjectiveMarks: 1,
    },
    14: {
      questionNo: 14,
      selected: "attempted",
      subjectiveAssessment: "needs-work",
      subjectiveMarks: 0.5,
    },
    15: {
      questionNo: 15,
      selected: null,
      subjectiveAssessment: "partial",
      subjectiveMarks: 3.5,
    },
    16: {
      questionNo: 16,
      selected: null,
      subjectiveAssessment: "needs-work",
      subjectiveMarks: 5.5,
    },
  };

  // Quarter-mark precision preserved (0.75 keeps 0.75)
  assert.equal(
    getSubjectiveQuestionScoredMarks({
      maxMarks: 3.75,
      assessment: "needs-work",
      subjectiveMarks: 0.75,
      isAttempted: true,
    }),
    0.75,
  );
  // Needs-work 5.5 counts 5.5 without capping at paper.correctMarks (1) or unweighted synthetic avg (60/16 = 3.75)
  assert.equal(
    getSubjectiveQuestionScoredMarks({
      maxMarks: 3.75,
      assessment: "needs-work",
      subjectiveMarks: 5.5,
      isAttempted: true,
    }),
    5.5,
  );
  // selectedAnswer null with marks 3.5 still counts 3.5 when graded
  assert.equal(
    getSubjectiveQuestionScoredMarks({
      maxMarks: 3.75,
      assessment: "partial",
      subjectiveMarks: 3.5,
      isAttempted: true,
    }),
    3.5,
  );
  // Marks > explicit question maxMarks cap ONLY at that question's own maxMarks
  assert.equal(
    getSubjectiveQuestionScoredMarks({
      maxMarks: 5,
      explicitMaxMarks: 5,
      assessment: "partial",
      subjectiveMarks: 7,
      isAttempted: true,
    }),
    5,
  );
  // Attempt status: Q11 has selected:null but marks=0.5 -> counts as attempted
  assert.equal(isSubjectiveQuestionAttempted(answers[11], false), true);
  // Explicit no-attempt or empty ungraded response does not count as attempted
  assert.equal(
    isSubjectiveQuestionAttempted(
      { questionNo: 17, selected: null, subjectiveAssessment: "no-attempt" },
      false,
    ),
    false,
  );

  // Case A: Unweighted subjective paper (no per-question maxMarks, correctMarks: 1) — reproduces Durkheim paper bug
  const unweightedPaper = {
    id: "custom_durkheim_unweighted",
    examType: "subjective",
    category: "mains",
    subject: "Sociology",
    label: "Sociology Topic Paper - Durkheim Suicide",
    totalQuestions: 16,
    totalMarks: 60,
    correctMarks: 1,
    incorrectMarks: 0,
  };
  assert.equal(
    getExplicitSubjectiveQuestionMaxMarks(16, unweightedPaper),
    undefined,
  );

  const unweightedMetrics = computeSubjectiveAttemptMetrics(
    {
      answers,
      totalQuestions: 16,
      totalMarks: 60,
      maxScore: 60,
    },
    unweightedPaper,
  );
  assert.equal(unweightedMetrics.score, 20.25);
  assert.equal(unweightedMetrics.maxScore, 60);
  assert.equal(unweightedMetrics.percentagePct, 33.75);
  assert.equal(unweightedMetrics.attemptYieldPct, 33.75);
  assert.equal(unweightedMetrics.answered, 16);
  assert.equal(unweightedMetrics.unattempted, 0);
  assert.equal(unweightedMetrics.strongCount, 2);
  assert.equal(unweightedMetrics.partialCount, 7);
  assert.equal(unweightedMetrics.needsWorkCount, 7);

  // Case B: Variable per-question maxMarks summing to 60 -> exact same 20.25 / 60 (33.75%)
  const marksList = [1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 5, 5, 5, 5, 10, 14];
  const weightedPaper = {
    ...unweightedPaper,
    id: "subj_durkheim_weighted",
    parsedQuestions: marksList.map((m, idx) => ({
      questionNo: idx + 1,
      text: `Q${idx + 1}`,
      options: {},
      maxMarks: m,
    })),
  };
  assert.equal(getExplicitSubjectiveQuestionMaxMarks(16, weightedPaper), 14);

  const weightedMetrics = computeSubjectiveAttemptMetrics(
    {
      answers,
      totalQuestions: 16,
      totalMarks: 60,
      maxScore: 60,
    },
    weightedPaper,
  );
  assert.equal(weightedMetrics.score, 20.25);
  assert.equal(weightedMetrics.maxScore, 60);
  assert.equal(weightedMetrics.percentagePct, 33.75);
  assert.equal(weightedMetrics.attemptYieldPct, 33.75);
  assert.equal(weightedMetrics.answered, 16);
  assert.equal(weightedMetrics.unattempted, 0);
  assert.equal(weightedMetrics.strongCount, 2);
  assert.equal(weightedMetrics.needsWorkCount, 7);
});

test("Subjective stream classifier separates GS1..GS4, Essay, and Optional", () => {
  assert.equal(
    inferPaperStream({
      examType: "subjective",
      category: "mains",
      title: "Mains GS I Test",
    }).paperStream,
    "GS1",
  );
  assert.equal(
    inferPaperStream({
      examType: "subjective",
      category: "mains",
      title: "GS II Polity & Governance",
    }).paperStream,
    "GS2",
  );
  assert.equal(
    inferPaperStream({
      examType: "subjective",
      category: "mains",
      title: "GS3 Economy Full Mock",
    }).paperStream,
    "GS3",
  );
  assert.equal(
    inferPaperStream({
      examType: "subjective",
      category: "mains",
      title: "Ethics GS4 Case Studies",
    }).paperStream,
    "GS4",
  );
  assert.equal(
    inferPaperStream({
      examType: "subjective",
      category: "mains",
      title: "Philosophical Essay Mock 1",
    }).paperStream,
    "Essay",
  );
  assert.equal(
    inferPaperStream({
      examType: "subjective",
      category: "mains",
      subject: "Sociology",
      title: "Durkheim Suicide",
    }).paperStream,
    "Optional",
  );
});

test("Prior paper per-question marks schedules, section headings, and legacy hydration", () => {
  // 1. Parse Durkheim range marks schedule from import markdown header & format back cleanly
  const schedule = parseQuestionMarksSchedule(
    "Q1–7: 1, Q8–11: 2, Q12–14: 5, Q15: 10, Q16: 20",
  );
  assert.equal(schedule[1], 1);
  assert.equal(schedule[3], 1);
  assert.equal(schedule[7], 1);
  assert.equal(schedule[8], 2);
  assert.equal(schedule[11], 2);
  assert.equal(schedule[12], 5);
  assert.equal(schedule[14], 5);
  assert.equal(schedule[15], 10);
  assert.equal(schedule[16], 20);

  const md = [
    "EXAM: Sociology Topic Paper - Durkheim Suicide",
    "SUBJECT: Sociology",
    "MARKS: Q1-7: 1, Q8-11: 2, Q12-14: 5, Q15: 10, Q16: 20",
    ...Array.from({ length: 16 }, (_, i) => `Q${i + 1}. Question ${i + 1}`),
  ].join("\n");
  const parsed = parseQuestionnaireMarkdown(md, "Sociology");
  assert.equal(parsed.length, 16);
  assert.equal(parsed[2].maxMarks, 1);
  assert.equal(parsed[15].maxMarks, 20);
  assert.equal(resolveSubjectivePaperTotalMarks(parsed), 60);
  assert.equal(
    formatQuestionMarksSchedule(parsed),
    "Q1-7: 1, Q8-11: 2, Q12-14: 5, Q15: 10, Q16: 20",
  );

  // 2. Section headings and Q(marks): markers in markdown propagate to questions automatically
  const sectionedMd = [
    "## Section A (1 Mark each)",
    "Q1. Define anomic suicide.",
    "Q2. Define egoistic suicide.",
    "## Section B (5 Marks each)",
    "Q3 (10 marks): Special override question.",
    "Q4. Standard Section B question.",
  ].join("\n");
  const sectionedParsed = parseQuestionnaireMarkdown(sectionedMd, "Sociology");
  assert.equal(sectionedParsed[0].maxMarks, 1);
  assert.equal(sectionedParsed[1].maxMarks, 1);
  assert.equal(sectionedParsed[2].maxMarks, 10);
  assert.equal(sectionedParsed[3].maxMarks, 5);

  // 3. Hydrate legacy cached parsedQuestions that lacked maxMarks from markdownContent / instructions
  const legacyPaper = {
    id: "custom_durkheim_legacy",
    examType: "subjective",
    category: "mains",
    subject: "Sociology",
    totalQuestions: 16,
    totalMarks: 60,
    parsedQuestions: Array.from({ length: 16 }, (_, i) => ({
      questionNo: i + 1,
      text: `Question ${i + 1}`,
      options: {},
      wordLimit: 20,
    })),
    markdownContent: md,
  };
  const hydrated = hydratePaperParsedQuestions(legacyPaper);
  assert.ok(hydrated);
  assert.equal(hydrated[0].maxMarks, 1);
  assert.equal(hydrated[2].maxMarks, 1);
  assert.equal(hydrated[15].maxMarks, 20);

  const hydratedPaper = { ...legacyPaper, parsedQuestions: hydrated };
  assert.equal(getExplicitSubjectiveQuestionMaxMarks(3, hydratedPaper), 1);
  assert.equal(getExplicitSubjectiveQuestionMaxMarks(16, hydratedPaper), 20);

  // 4. "Strong" button awards that question's own prior paper max (1 for Q3, 20 for Q16), not 3.75
  assert.equal(
    getSubjectiveQuestionScoredMarks({
      maxMarks: getSubjectiveQuestionMaxMarks(3, hydratedPaper),
      explicitMaxMarks: getExplicitSubjectiveQuestionMaxMarks(3, hydratedPaper),
      assessment: "strong",
      isAttempted: true,
    }),
    1,
  );
  assert.equal(
    getSubjectiveQuestionScoredMarks({
      maxMarks: getSubjectiveQuestionMaxMarks(16, hydratedPaper),
      explicitMaxMarks: getExplicitSubjectiveQuestionMaxMarks(
        16,
        hydratedPaper,
      ),
      assessment: "strong",
      isAttempted: true,
    }),
    20,
  );

  // 5. Trailing "5M", mixed "(20 words, 1 mark)", and "[Topic: ... | 1 Mark | Words: 20]" syntaxes
  assert.equal(extractQuestionMaxMarks("Discuss sacred vs profane — 5M"), 5);
  assert.equal(
    extractQuestionMaxMarks(
      "Write Durkheim's definition of suicide. (20 words, 1 mark)",
    ),
    1,
  );
  const tagParsed = parseQuestionnaireMarkdown(
    "[Subject: Sociology | Topic: Suicide | 1 Mark | Words: 20]\nWrite Durkheim's definition of suicide.",
    "Sociology",
  );
  assert.equal(tagParsed[0].maxMarks, 1);
  assert.equal(tagParsed[0].wordLimit, 20);
});

test("Stale tab save merges without wiping newer LLM comments or strategy notes", () => {
  const existing = {
    id: "att_1",
    generalNotes: "Overall test comment from LLM",
    userSubmissionPdfUrl: "https://example.com/booklet.pdf",
    answers: {
      1: {
        questionNo: 1,
        selected: "attempted",
        evaluationComment: "Great definition",
        evaluationSource: "mcp",
        evaluationUpdatedAt: "2026-12-19T12:00:00.000Z",
        note: "Student scratchpad",
      },
      2: {
        questionNo: 2,
        selected: "attempted",
        evaluationComment: "Old comment",
        evaluationSource: "mcp",
        evaluationUpdatedAt: "2026-12-19T10:00:00.000Z",
      },
    },
  };
  const staleIncoming = {
    id: "att_1",
    generalNotes: "",
    answers: {
      1: {
        questionNo: 1,
        selected: "attempted",
        reviewed: true,
      },
      2: {
        questionNo: 2,
        selected: "attempted",
        evaluationComment: "Newer manual comment",
        evaluationSource: "manual",
        evaluationUpdatedAt: "2026-12-19T13:00:00.000Z",
      },
    },
  };

  const merged = mergeAttemptPreserveNewerNotes(staleIncoming, existing);
  assert.equal(merged.generalNotes, "Overall test comment from LLM");
  assert.equal(merged.userSubmissionPdfUrl, "https://example.com/booklet.pdf");
  assert.equal(merged.answers[1].reviewed, true);
  assert.equal(merged.answers[1].evaluationComment, "Great definition");
  assert.equal(merged.answers[1].note, "Student scratchpad");
  assert.equal(merged.answers[2].evaluationComment, "Newer manual comment");
});
