import { useMemo, useState } from "react";
import { useApp } from "../../context/AppContext";
import { isCsatPaper, isPaperFree } from "../../lib/defaults";
import { parseQuestionnaireMarkdown } from "../../lib/markdownPaperParser";
import { getCustomPapers } from "../../lib/storage";
import { buildPractice, topicOf, topicStats } from "../../lib/practicePlan";
export function PracticeBuilder() {
  const { papers, currentUser, attempts, isPro, handleStartExam, activeDraft } =
    useApp();
  const [csat, setCsat] = useState(false),
    [ids, setIds] = useState<string[]>([]),
    [topic, setTopic] = useState(""),
    [limit, setLimit] = useState(10),
    [mock, setMock] = useState(false);
  const sources = useMemo(() => {
    const byId = new Map(papers.map((p) => [p.id, p]));
    for (const p of getCustomPapers(currentUser?.id))
      if (!byId.get(p.id)?.parsedQuestions?.length) byId.set(p.id, p);
    return [...byId.values()]
      .filter(
        (p) =>
          p.category === "prelims" &&
          p.examType === "objective" &&
          (isPro || isPaperFree(p)) &&
          isCsatPaper(p) === csat,
      )
      .map((p) => ({
        p,
        questions: (p.parsedQuestions?.length
          ? p.parsedQuestions
          : parseQuestionnaireMarkdown(p.markdownContent || "")
        ).flatMap((q) => {
          const answer = (p.answerKey?.[q.questionNo] || q.answer || "")
            .trim()
            .toUpperCase();
          return q.text.trim() &&
            Object.keys(q.options || {}).length >= 2 &&
            q.options[answer]
            ? [
                {
                  ...q,
                  answer,
                  subject: q.subject || p.subject,
                  explanation: q.explanation || p.explanations?.[q.questionNo],
                },
              ]
            : [];
        }),
      }))
      .filter((s) => s.questions.length);
  }, [papers, currentUser?.id, isPro, csat]);
  const pool = useMemo(
    () =>
      sources
        .filter((s) => !ids.length || ids.includes(s.p.id))
        .flatMap((s) => s.questions),
    [sources, ids],
  );
  const topics = [...new Set(pool.map(topicOf))].sort();
  const weak = topicStats(
    attempts.filter(
      (a) => a.category === "prelims" && isCsatPaper(null, a) === csat,
    ),
  )
    .filter(([k, v]) => v.wrong && topics.includes(k))
    .slice(0, 3);
  const eligible = pool.filter((q) => !topic || topicOf(q) === topic);
  return (
    <div className="space-y-3 pt-3 text-sm">
      <div className="flex flex-wrap gap-2">
        <select
          aria-label="Paper stream"
          value={Number(csat)}
          onChange={(e) => {
            setCsat(!!Number(e.target.value));
            setIds([]);
            setTopic("");
          }}
        >
          <option value="0">GS I</option>
          <option value="1">CSAT</option>
        </select>
        <select
          className="max-w-full"
          aria-label="Topic"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
        >
          <option value="">All topics</option>
          {topics.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select
          aria-label="Question limit"
          value={limit}
          onChange={(e) => setLimit(+e.target.value)}
        >
          {[5, 10, 25, 50, csat ? 80 : 100].map((n) => (
            <option key={n} value={n}>
              Up to {n}
            </option>
          ))}
        </select>
      </div>
      <details>
        <summary>Source papers · {ids.length || "All"} selected</summary>
        <div className="max-h-48 overflow-auto">
          {sources.map(({ p }) => (
            <label key={p.id} className="block">
              <input
                type="checkbox"
                checked={ids.includes(p.id)}
                onChange={() => {
                  setTopic("");
                  setIds(
                    ids.includes(p.id)
                      ? ids.filter((i) => i !== p.id)
                      : [...ids, p.id],
                  );
                }}
              />{" "}
              {p.label}
            </label>
          ))}
        </div>
      </details>
      {weak.map(([k, v]) => (
        <button
          className="mr-2 text-blue-700"
          key={k}
          onClick={() => setTopic(k)}
        >
          {k} · {v.wrong}/{v.seen} missed
        </button>
      ))}
      <label className="block">
        <input
          type="checkbox"
          checked={mock}
          onChange={(e) => setMock(e.target.checked)}
        />{" "}
        Timed mock · {csat ? 90 : 72}s per question
      </label>
      {activeDraft ? (
        <p>Resume or discard your current exam first.</p>
      ) : eligible.length ? (
        <button
          className="rounded-lg bg-blue-700 px-3 py-2 text-white"
          onClick={() =>
            handleStartExam(
              buildPractice(eligible, Math.min(limit, csat ? 80 : 100), csat),
              mock ? "mock" : "practice",
            )
          }
        >
          Start {mock ? "mock" : "practice"}
        </button>
      ) : (
        <p>No loaded MCQs with answer keys for this selection.</p>
      )}
    </div>
  );
}
