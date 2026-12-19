import type {
  Attempt,
  ParsedQuestion,
  QuestionAnswer,
  QuestionPaper,
} from "./types";

type Tags = {
  subject?: string;
  chapter?: string;
  topic?: string;
  paperStream?: string;
  optionalName?: string;
};
const optionalLabel = /\b(?:sociology|optional(?:\s+paper)?|mains)\b/i;
const streamLabel =
  /^(?:gs\s*(?:paper\s*)?(?:i|1)|general studies(?:\s+paper\s*(?:i|1))?|combined|mixed|unknown|unclassified|csat|other|miscellaneous)$/i;

export function eligibleTags(q: Tags) {
  // Legacy inference tagged shared subjects as Optional even on objective Prelims papers.
  if (
    (q.paperStream && !["GS", "CSAT"].includes(q.paperStream)) ||
    q.optionalName?.trim()
  ) {
    const shared = /^(?:history|geography|economics)$/i;
    if (
      q.paperStream !== "Optional" ||
      !shared.test(q.optionalName || q.subject || "")
    )
      return false;
  }
  return ![q.subject, q.chapter, q.topic].some(
    (t) => t && optionalLabel.test(t),
  );
}

export function isPrelimsPaper(p: QuestionPaper) {
  return (
    p.category === "prelims" &&
    p.examType === "objective" &&
    eligibleTags(p) &&
    ![p.label, p.title].some((t) => t && optionalLabel.test(t))
  );
}

export function focusTopic(q: Tags) {
  for (const value of [q.topic, q.chapter, q.subject]) {
    const label = value?.trim();
    if (label && !streamLabel.test(label))
      return /^indian polity$/i.test(label) ? "Polity" : label;
  }
  return "Unclassified";
}

// Apply the same boundaries to legacy answer snapshots and current source metadata.
// Never rewrite the saved attempt or count excluded answers towards daily targets.
export function prelimsHistory(attempts: Attempt[], papers: QuestionPaper[]) {
  const sources = new Map(papers.map((p) => [p.id, p]));
  const indexes = new Map<string, Map<number, ParsedQuestion>>();
  const result: Attempt[] = [];
  for (const a of attempts) {
    const p = sources.get(a.paperId);
    if (
      !a.finishedAt ||
      a.category !== "prelims" ||
      a.examType !== "objective" ||
      !eligibleTags({ ...a, subject: p?.subject }) ||
      optionalLabel.test(a.paperLabel) ||
      (p && !isPrelimsPaper(p))
    )
      continue;
    if (p?.parsedQuestions?.length && !indexes.has(p.id))
      indexes.set(
        p.id,
        new Map(p.parsedQuestions.map((q) => [q.questionNo, q])),
      );
    const answers: Record<number, QuestionAnswer> = {};
    let answered = 0;
    for (const ans of Object.values(a.answers || {})) {
      const q = indexes.get(a.paperId)?.get(ans.questionNo);
      if (!eligibleTags(ans) || (q && !eligibleTags(q))) continue;
      if (q && Object.keys(q.options || {}).length === 0) continue;
      if (
        !q &&
        ans.selected &&
        !/^\(?[a-d]\)?$/i.test(ans.selected.trim()) &&
        !Object.keys(ans.options || {}).length
      )
        continue;
      answers[ans.questionNo] = {
        ...ans,
        topic: ans.topic || q?.topic,
        chapter: ans.chapter || q?.chapter,
        subject: ans.subject || q?.subject || p?.subject,
      };
      if (ans.selected) answered++;
    }
    if (Object.keys(answers).length) result.push({ ...a, answers, answered });
  }
  return result;
}
