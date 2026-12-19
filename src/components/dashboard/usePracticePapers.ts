import { isPrelimsPaper, eligibleTags } from "../../lib/prelimsScope";
import { loadPracticePapers } from "../../lib/loadPracticePapers";
import { useEffect, useMemo, useState } from "react";
import { fetchUserCustomPapersFromSupabase } from "../../lib/supabase";
import { getCustomPapers } from "../../lib/storage";
import { isPaperFree, isCsatPaper } from "../../lib/defaults";
import { parseQuestionnaireMarkdown } from "../../lib/markdownPaperParser";
import type { QuestionPaper, ParsedQuestion, Attempt } from "../../lib/types";
import { keyedQuestion } from "../../lib/practicePlan";

function extract(p: QuestionPaper) {
  const list = p.parsedQuestions?.length
    ? p.parsedQuestions
    : p.markdownContent
      ? parseQuestionnaireMarkdown(p.markdownContent)
      : [];
  return list.flatMap((q) => {
    const item = keyedQuestion(q, p);
    return item ? [item] : [];
  });
}
export function usePracticePapers(
  papers: QuestionPaper[],
  attempts: Attempt[],
  user: string | undefined,
  isPro: boolean,
  csat: boolean,
) {
  const [retry, setRetry] = useState(0);
  const local = useMemo(() => {
    const map = new Map(papers.map((p) => [p.id, p]));
    if (user)
      for (const p of getCustomPapers(user)) {
        if (
          (p.markdownContent || p.parsedQuestions?.length) &&
          !map.get(p.id)?.parsedQuestions?.length
        )
          map.set(p.id, p);
      }
    return [...map.values()].filter(
      (p) =>
        isPrelimsPaper(p) &&
        (isPro || isPaperFree(p)) &&
        isCsatPaper(p) === csat,
    );
  }, [papers, user, csat, isPro]);
  const [result, setResult] = useState<{
    key: string;
    papers: QuestionPaper[];
    done: number;
  }>();
  const missing = useMemo(
    () =>
      local
        .filter(
          (p) => p.isCustom && !p.parsedQuestions?.length && !p.markdownContent,
        )
        .map((p) => p.id),
    [local],
  );
  const key = JSON.stringify([user, missing, retry, csat]);
  useEffect(() => {
    if (!user || !missing.length) return;
    let cancelled = false;
    void loadPracticePapers(
      missing,
      (paperIds) =>
        fetchUserCustomPapersFromSupabase(user, {
          includeContent: true,
          paperIds,
        }),
      (done, papers) => setResult({ key, done, papers }),
      () => cancelled,
    );
    return () => {
      cancelled = true;
    };
  }, [user, key, missing]);
  const current = result?.key === key ? result : undefined;
  const remote = current?.done === missing.length ? current?.papers : undefined;
  const sources = useMemo(() => {
    const byId = new Map(local.map((p) => [p.id, p]));
    for (const p of remote ?? []) byId.set(p.id, p);
    const snapshots = new Map<string, Map<number, ParsedQuestion>>();
    for (const a of attempts) {
      const p = byId.get(a.paperId);
      if (!p) continue;
      const rows = snapshots.get(p.id) ?? new Map<number, ParsedQuestion>();
      for (const q of Object.values(a.answers)) {
        if (!q.questionText || !q.options || rows.has(q.questionNo)) continue;
        const saved = keyedQuestion(
          {
            questionNo: q.questionNo,
            text: q.questionText,
            options: q.options,
            answer: q.correctAnswer,
            subject: q.subject,
            topic: q.topic,
            chapter: q.chapter,
            citation: q.citation,
            explanation: q.explanation,
          },
          p,
        );
        if (saved) rows.set(q.questionNo, saved);
      }
      snapshots.set(p.id, rows);
    }
    return [...byId.values()].flatMap((p) => {
      if (!isPrelimsPaper(p)) return [];
      const rows = snapshots.get(p.id) ?? new Map<number, ParsedQuestion>();
      for (const q of p.parsedQuestions ?? [])
        if (!eligibleTags(q)) rows.delete(q.questionNo);
      for (const q of extract(p)) {
        const saved = rows.get(q.questionNo);
        if (saved && saved.text === q.text) {
          q.topic ||= saved.topic;
          q.chapter ||= saved.chapter;
          q.citation ||= saved.citation;
          q.explanation ||= saved.explanation;
        }
        rows.set(q.questionNo, q);
      }
      return rows.size ? [{ p, questions: [...rows.values()] }] : [];
    });
  }, [local, remote, attempts]);
  const done = current?.done ?? 0;
  return {
    sources,
    loading: !!user && done < missing.length,
    done,
    total: missing.length,
    failed: done - (current?.papers.length ?? 0),
    retry: () => setRetry((t) => t + 1),
  };
}
