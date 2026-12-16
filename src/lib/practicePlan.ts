import type { Attempt, ParsedQuestion, QuestionPaper } from "./types";
import { focusTopic as topicOf, eligibleTags } from "./prelimsScope.ts";
export { topicOf };
export function topicStats(attempts: Attempt[]) {
  const stats = new Map<string, { seen: number; wrong: number }>();
  for (const a of attempts)
    for (const q of Object.values(a.answers)) {
      if (!q.selected || q.isCorrect == null) continue;
      const key = topicOf(q),
        row = stats.get(key) ?? { seen: 0, wrong: 0 };
      row.seen++;
      if (!q.isCorrect) row.wrong++;
      stats.set(key, row);
    }
  return [...stats].sort(
    (a, b) => b[1].wrong / (b[1].seen + 2) - a[1].wrong / (a[1].seen + 2),
  );
}
export function buildPractice(
  pool: ParsedQuestion[],
  limit: number,
  csat: boolean,
  priority?: (q: ParsedQuestion) => number,
): QuestionPaper {
  const list = [...new Map(pool.map((q) => [questionKey(q), q])).values()];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  if (priority) list.sort((a, b) => priority(a) - priority(b));
  const parsedQuestions = list
    .slice(0, limit)
    .map((q, i) => ({ ...q, questionNo: i + 1 }));
  const n = parsedQuestions.length,
    marks = csat ? 2.5 : 2,
    id = "topic-practice-" + crypto.randomUUID();
  if (!n) throw Error("No eligible questions");
  return {
    id,
    label:
      "[Topic] " +
      (csat ? "CSAT" : "GS I") +
      " · " +
      n +
      (n === 1 ? " question" : " questions"),
    year: String(new Date().getFullYear()),
    category: "prelims",
    examType: "objective",
    subject: csat ? "CSAT" : "GS I",
    totalQuestions: n,
    totalMarks: n * marks,
    correctMarks: marks,
    incorrectMarks: marks / 3,
    timeMinutes: Math.ceil(n * (csat ? 1.5 : 1.2)),
    qpUrl: "local://" + id,
    isCustom: true,
    parsedQuestions,
    answerKey: Object.fromEntries(
      parsedQuestions.map((q) => [q.questionNo, q.answer!]),
    ),
  };
}

export function diagnostics(attempts: Attempt[], now = Date.now()) {
  const methods = new Map<
    string,
    { correct: number; total: number; net: number; penalties: number }
  >();
  const causes = new Map<string, number>(),
    days = new Map<string, number>(),
    missed = new Map<string, number>();
  let retained = 0,
    retested = 0;
  for (const a of [...attempts].sort(
    (a, b) => Date.parse(a.finishedAt!) - Date.parse(b.finishedAt!),
  )) {
    const time = Date.parse(a.finishedAt || a.startedAt);
    const day = new Date(time).toDateString();
    if (
      time >= now - 14 * 86400000 &&
      time < now &&
      day !== new Date(now).toDateString() &&
      a.answered
    )
      days.set(day, (days.get(day) || 0) + a.answered);
    for (const q of Object.values(a.answers)) {
      if (!q.selected || q.isCorrect == null) continue;
      const key =
        q.questionText?.trim().toLowerCase() || a.paperId + "::" + q.questionNo;
      const first = missed.get(key);
      if (first !== undefined && time - first >= 7 * 86400000) {
        retested++;
        if (q.isCorrect) retained++;
        missed.delete(key);
      }
      if (!q.isCorrect && !missed.has(key)) missed.set(key, time);
      const cause = q.mistakeCause ?? mistakeSignal(q);
      if (!q.isCorrect && cause)
        causes.set(cause, (causes.get(cause) || 0) + 1);
      if (!q.confidence) continue;
      const row = methods.get(q.confidence) || {
        correct: 0,
        total: 0,
        net: 0,
        penalties: 0,
      };
      row.total++;
      if (q.isCorrect) {
        row.correct++;
        row.net += a.correctMarks;
      } else {
        row.penalties += Math.abs(a.incorrectMarks);
        row.net -= Math.abs(a.incorrectMarks);
      }
      methods.set(q.confidence, row);
    }
  }
  const counts = [...days.values()].sort((a, b) => a - b);
  return {
    methods,
    causes,
    retained,
    retested,
    target:
      counts.length >= 3
        ? Math.round(
            (counts[Math.floor(counts.length / 2)] +
              counts[Math.floor((counts.length - 1) / 2)]) /
              2,
          )
        : null,
  };
}

export const questionKey = (q: { text: string }) =>
  q.text.trim().toLowerCase().replace(/\s+/g, " ");
export function keyedQuestion(q: ParsedQuestion, paper: QuestionPaper) {
  if (!eligibleTags(q)) return null;
  const answer = String(paper.answerKey?.[q.questionNo] || q.answer || "")
    .trim()
    .replace(/^\(([a-d])\)$/i, "$1")
    .toUpperCase();
  const options = Object.fromEntries(
    Object.entries(q.options || {}).map(([k, v]) => [k.toUpperCase(), v]),
  );
  if (!q.text?.trim() || Object.keys(options).length < 2 || !options[answer])
    return null;
  return {
    ...q,
    answer,
    options,
    subject: q.subject || paper.subject,
    explanation: q.explanation || paper.explanations?.[q.questionNo],
  };
}

export function priorityTopics(attempts: Attempt[]) {
  return topicStats(attempts).filter(
    ([name, s]) =>
      s.wrong >= 2 &&
      !/^(unclassified|combined|mixed|general studies|gs i+|csat|unknown|other|miscellaneous)$/i.test(
        name,
      ),
  );
}

export function mistakeSignal(q: import("./types").QuestionAnswer) {
  if (!q.selected || q.isCorrect !== false) return "";
  if (q.confidence === "guess") return "Guess";
  if (q.confidence === "elimination") return "Elimination";
  if (q.answerHistory?.some((a) => a === q.correctAnswer))
    return "Changed correct answer";
  if (q.confidence === "sure") return "Confident error";
  if (q.confidence === "50-50") return "50/50";
  return "";
}

export function recallSet(
  pool: ParsedQuestion[],
  attempts: Attempt[],
  limit: number,
  csat: boolean,
  focus: string,
) {
  const latest = new Map<string, boolean>();
  for (const a of [...attempts].sort(
    (a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt),
  )) {
    for (const q of Object.values(a.answers)) {
      if (q.questionText && q.selected && q.isCorrect != null)
        latest.set(questionKey({ text: q.questionText }), q.isCorrect);
    }
  }
  const result = buildPractice(pool, limit, csat, (q) =>
    Number(latest.get(questionKey(q)) ?? 0.5),
  );
  result.label = result.label.replace(
    " · ",
    focus ? " · " + focus + " · " : " · ",
  );
  return result;
}
