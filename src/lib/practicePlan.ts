import type { Attempt, ParsedQuestion, QuestionPaper } from "./types";
export const topicOf = (q: {
  topic?: string;
  chapter?: string;
  subject?: string;
}) =>
  q.topic?.trim() || q.chapter?.trim() || q.subject?.trim() || "Unclassified";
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
): QuestionPaper {
  const list = [
    ...new Map(
      pool.map((q) => [q.text.trim().toLowerCase().replace(/\s+/g, " "), q]),
    ).values(),
  ];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  const parsedQuestions = list
    .slice(0, limit)
    .map((q, i) => ({ ...q, questionNo: i + 1 }));
  const n = parsedQuestions.length,
    marks = csat ? 2.5 : 2,
    id = "topic-practice-" + crypto.randomUUID();
  if (!n) throw Error("No eligible questions");
  return {
    id,
    label: "[Topic] " + (csat ? "CSAT" : "GS I") + " · " + n + " questions",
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
      if (!q.isCorrect && q.mistakeCause)
        causes.set(q.mistakeCause, (causes.get(q.mistakeCause) || 0) + 1);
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
    target: counts.length >= 3 ? counts[Math.floor(counts.length / 2)] : null,
  };
}
