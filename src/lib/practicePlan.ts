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
