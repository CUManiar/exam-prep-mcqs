import { prelimsHistory } from "../../lib/prelimsScope";
import { clearPractice, savedPractice } from "../../lib/parallelPractice";
import { getEphemeralPracticePaper } from "../../lib/storage";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  Layers3,
  Target,
  Timer,
  Check,
} from "lucide-react";
import { useApp } from "../../context/AppContext";
import { isCsatPaper } from "../../lib/defaults";
import {
  topicOf,
  priorityTopics,
  questionKey,
  recallSet,
} from "../../lib/practicePlan";
import { StudyPanel, Switcher, field } from "./StudyPanel";
import { usePracticePapers } from "./usePracticePapers";

export type Focus = { topic: string; csat: boolean };
export function PracticeBuilder({
  focus,
  back,
}: {
  focus?: Focus;
  back?: () => void;
}) {
  const {
    papers,
    currentUser,
    attempts: rawAttempts,
    isPro,
    handleStartExam,
    activeDraft,
  } = useApp();
  const attempts = useMemo(
    () => prelimsHistory(rawAttempts, papers),
    [rawAttempts, papers],
  );
  const owner = currentUser?.id || "guest";
  const [practiceTick, setPracticeTick] = useState(0);
  useEffect(() => {
    for (const d of savedPractice(owner)) {
      if (!getEphemeralPracticePaper(d.paperId)) {
        clearPractice(owner, d.paperId);
      }
    }
  }, [owner]);
  const paused = useMemo(
    () =>
      savedPractice(owner).flatMap((d) => {
        const p = getEphemeralPracticePaper(d.paperId);
        return p ? [{ p, mode: d.mode }] : [];
      }),
    [owner, practiceTick],
  );
  const [csat, setCsat] = useState(focus?.csat ?? false),
    [ids, setIds] = useState<string[] | null>(null),
    [topic, setTopic] = useState(focus?.topic ?? ""),
    [limit, setLimit] = useState(10),
    [mock, setMock] = useState(false),
    [expanded, setExpanded] = useState(false);
  const { sources, loading, failed, retry, done, total } = usePracticePapers(
    papers,
    attempts,
    currentUser?.id,
    isPro,
    csat,
  );
  const history = useMemo(() => {
    const map = new Map(papers.map((p) => [p.id, p]));
    return attempts.filter(
      (a) =>
        a.finishedAt &&
        a.category === "prelims" &&
        a.examType === "objective" &&
        isCsatPaper(map.get(a.paperId), a) === csat,
    );
  }, [attempts, papers, csat]);
  const pool = useMemo(
    () =>
      sources
        .filter((s) => !ids || ids.includes(s.p.id))
        .flatMap((s) => s.questions),
    [sources, ids],
  );
  const topics = useMemo(() => [...new Set(pool.map(topicOf))].sort(), [pool]);
  const weak = useMemo(
    () =>
      priorityTopics(history)
        .filter(([k]) => topics.includes(k))
        .slice(0, 3),
    [history, topics],
  );
  const eligible = useMemo(
    () => pool.filter((q) => !topic || topicOf(q) === topic),
    [pool, topic],
  );
  const available = useMemo(
    () => new Set(eligible.map(questionKey)).size,
    [eligible],
  );
  const size = Math.min(limit, available);
  const minutes = Math.ceil(size * (csat ? 1.5 : 1.2));
  const selectedCount = ids?.length ?? sources.length;
  return (
    <StudyPanel
      icon={Target}
      title="Custom Prelims practice"
      description="Missed questions first, then fresh questions."
      action={
        <Switcher
          label="Paper"
          value={csat ? "CSAT" : "GS I"}
          values={["GS I", "CSAT"]}
          onChange={(v) => {
            setCsat(v === "CSAT");
            setTopic("");
            setLimit(10);
            setIds(null);
            setExpanded(false);
          }}
        />
      }
    >
      <div className="space-y-4 p-4 sm:p-5 text-sm">
        {back && (
          <button
            className="font-semibold text-indigo-700 text-xs"
            onClick={back}
          >
            ← Back to insights
          </button>
        )}
        {loading && (
          <div role="status" className="space-y-2 text-xs text-slate-500">
            Checking saved papers · {done} of {total}
            <div className="h-1 rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-indigo-500"
                style={{ width: (100 * done) / total + "%" }}
              />
            </div>
          </div>
        )}
        {!loading && failed > 0 && (
          <p role="status" className="text-xs text-amber-700">
            {failed} saved papers couldn’t be retrieved.{" "}
            <button className="font-bold underline" onClick={retry}>
              Retry
            </button>
          </p>
        )}
        {weak.length > 0 && (
          <div className="flex flex-wrap gap-2 items-center">
            <span className="text-xs font-medium text-slate-500">Focus on</span>
            {weak.map(([k, v]) => (
              <button
                key={k}
                aria-pressed={topic === k}
                className={
                  "rounded-full border px-3 py-1.5 text-xs font-semibold " +
                  (topic === k
                    ? "bg-indigo-600 border-indigo-600 text-white"
                    : "bg-indigo-50 text-indigo-700 border-indigo-100 hover:border-indigo-300")
                }
                onClick={() => setTopic(topic === k ? "" : k)}
              >
                {k} · {v.wrong} missed
              </button>
            ))}
          </div>
        )}
        <div className="grid gap-3 grid-cols-[minmax(0,1fr)_7rem] sm:grid-cols-[minmax(0,1fr)_8rem_auto] items-end">
          <label className="text-xs font-semibold text-slate-600">
            Topic
            <select
              className={field + " mt-1.5"}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            >
              <option value="">All topics</option>
              {topic && !topics.includes(topic) && <option>{topic}</option>}
              {topics.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600">
            Questions
            <select
              className={field + " mt-1.5"}
              value={limit}
              onChange={(e) => setLimit(+e.target.value)}
            >
              {[1, 5, 10, 25, 50, csat ? 80 : 100].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <div className="col-span-2 sm:col-span-1">
            <Switcher
              label="Mode"
              values={["Practice", "Timed mock"]}
              value={mock ? "Timed mock" : "Practice"}
              onChange={(v) => setMock(v === "Timed mock")}
            />
          </div>
        </div>
        {sources.length > 0 && (
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <button
              className="flex w-full items-center text-left px-3 py-3 gap-2 text-xs font-medium hover:bg-slate-50"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              <Layers3 size={16} className="text-indigo-600" />
              Source papers{" "}
              <span className="ml-auto text-slate-500">
                {selectedCount} of {sources.length} selected
              </span>
              <ChevronDown size={15} className={expanded ? "rotate-180" : ""} />
            </button>
            {expanded && (
              <div className="max-h-56 overflow-auto border-t text-sm divide-y divide-slate-100">
                <div className="sticky top-0 flex justify-between bg-slate-50 px-4 py-2 text-xs font-semibold text-indigo-700">
                  <button
                    onClick={() => {
                      setIds(null);
                      setTopic("");
                    }}
                  >
                    Select all
                  </button>
                  <button
                    onClick={() => {
                      setIds([]);
                      setTopic("");
                    }}
                  >
                    Clear selection
                  </button>
                </div>
                {sources.map(({ p, questions }) => (
                  <label
                    key={p.id}
                    className="flex gap-3 items-center px-4 py-2.5 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-indigo-600"
                      checked={!ids || ids.includes(p.id)}
                      onChange={(e) => {
                        const next = ids ?? sources.map((s) => s.p.id);
                        setIds(
                          e.target.checked
                            ? [...next, p.id]
                            : next.filter((id) => id !== p.id),
                        );
                        setTopic("");
                      }}
                    />
                    <span className="min-w-0 break-words">{p.label}</span>
                    <span className="ml-auto text-xs text-slate-500">
                      {questions.length}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div aria-live="polite">
            {size ? (
              <>
                <div className="flex items-center gap-1.5 font-semibold">
                  <Check size={16} className="text-emerald-600" />
                  {size} of {available} unique MCQs
                </div>
                <div className="flex items-center gap-1.5 mt-1 text-xs text-slate-500">
                  <Timer size={14} />
                  {minutes} min {mock ? "limit" : "suggested"} ·{" "}
                  {size * (csat ? 2.5 : 2)} marks
                </div>
              </>
            ) : (
              !loading && (
                <p className="text-slate-500">
                  {!sources.length
                    ? "No eligible MCQs. Add a paper with questions, options and an answer key."
                    : !selectedCount
                      ? "Select at least one paper."
                      : "No matching questions in these papers."}
                </p>
              )
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {activeDraft && (
              <span className="text-xs text-slate-500">
                Your current exam stays saved.
              </span>
            )}
            <button
              className="button-primary disabled:opacity-50"
              disabled={!size || loading}
              onClick={() =>
                handleStartExam(
                  recallSet(eligible, history, limit, csat, topic),
                  mock ? "mock" : "practice",
                )
              }
            >
              {loading ? "Preparing…" : mock ? "Start mock" : "Start practice"}
              <ArrowRight size={16} />
            </button>
          </div>
        </div>
        {paused.map(({ p, mode }) => (
          <div key={p.id} className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="button-secondary"
              onClick={() => handleStartExam(p, mode)}
            >
              Resume on this device · {p.label}
            </button>
            <button
              type="button"
              className="text-xs font-semibold text-slate-500 hover:text-rose-700 px-2 py-2"
              aria-label={`Discard ${p.label}`}
              onClick={() => {
                clearPractice(owner, p.id);
                setPracticeTick((t) => t + 1);
              }}
            >
              Discard
            </button>
          </div>
        ))}
      </div>
    </StudyPanel>
  );
}
