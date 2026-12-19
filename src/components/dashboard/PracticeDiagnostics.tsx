import { prelimsHistory } from "../../lib/prelimsScope";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  ChartNoAxesCombined,
  ChevronDown,
  CalendarCheck2,
  RefreshCcw,
} from "lucide-react";
import { diagnostics, priorityTopics } from "../../lib/practicePlan";
import { isCsatPaper } from "../../lib/defaults";
import { useApp } from "../../context/AppContext";
import type { Attempt } from "../../lib/types";
import { StudyPanel, Switcher } from "./StudyPanel";
import type { Focus } from "./PracticeBuilder";

const labels: Record<string, string> = {
  sure: "Sure",
  "50-50": "50/50",
  guess: "Guess",
  elimination: "Elimination",
};
const pct = (n: number, total: number) => Math.round((100 * n) / total);
export function PracticeDiagnostics({
  attempts,
  onPractise,
  initialCsat = false,
}: {
  attempts: Attempt[];
  onPractise: (focus: Focus) => void;
  initialCsat?: boolean;
}) {
  const { papers, syllabusItems } = useApp();
  const [csat, setCsat] = useState(initialCsat),
    [expanded, setExpanded] = useState(false);
  const { data, gaps } = useMemo(() => {
    const map = new Map(papers.map((p) => [p.id, p]));
    const filtered = prelimsHistory(attempts, papers).filter(
      (a) => isCsatPaper(map.get(a.paperId), a) === csat,
    );
    return {
      data: diagnostics(filtered),
      gaps: priorityTopics(filtered).slice(0, 5),
    };
  }, [attempts, papers, csat]);
  const guess = data.methods.get("guess"),
    elim = data.methods.get("elimination");
  const top = gaps[0];
  const compare =
    guess && elim && Math.min(guess.total, elim.total) >= 5
      ? Math.round(
          100 * (elim.correct / elim.total - guess.correct / guess.total),
        )
      : null;
  return (
    <StudyPanel
      title="What to practise next"
      description="Based on graded answers in completed tests"
      icon={ChartNoAxesCombined}
      action={
        <Switcher
          label="Insights paper"
          values={["GS I", "CSAT"]}
          value={csat ? "CSAT" : "GS I"}
          onChange={(v) => {
            setCsat(v === "CSAT");
            setExpanded(false);
          }}
        />
      }
    >
      <div className="grid gap-5 p-4 sm:p-5 lg:grid-cols-2 lg:gap-8 text-sm">
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50 p-4">
            <div>
              <div className="text-[11px] uppercase tracking-wider font-bold text-indigo-700">
                {top ? "Priority topic" : "Build a baseline"}
              </div>
              <h4 className="mt-1 text-lg font-bold text-slate-900">
                {top?.[0] ?? (csat ? "CSAT" : "General Studies")}
              </h4>
              <p className="text-xs text-slate-600">
                {top
                  ? top[1].wrong + " missed out of " + top[1].seen + " answered"
                  : "No recurring topic errors yet."}
              </p>
            </div>
            <button
              className="button-primary"
              onClick={() => onPractise({ topic: top?.[0] ?? "", csat })}
            >
              Practise now <ArrowRight size={15} />
            </button>
          </div>
          {gaps.length > 0 && (
            <div>
              <div className="flex justify-between text-xs text-slate-500 mb-1">
                <span>Topic</span>
                <span>Accuracy</span>
              </div>
              {gaps.map(([topic, v]) => {
                const accuracy = pct(v.seen - v.wrong, v.seen);
                const match = syllabusItems?.find(
                  (s) => s.title.trim().toLowerCase() === topic.toLowerCase(),
                );
                return (
                  <div
                    key={topic}
                    className="flex items-center gap-3 border-b border-slate-100 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <a
                        className="text-sm font-semibold hover:underline"
                        href={"/syllabus?q=" + encodeURIComponent(topic)}
                      >
                        {topic}
                      </a>
                      <p className="text-xs text-slate-500">
                        {v.wrong} missed · {v.seen} answered
                        {match &&
                          (match.completed
                            ? " · Syllabus complete"
                            : " · Syllabus pending")}
                      </p>
                    </div>
                    <div className="w-16 sm:w-24 h-1.5 rounded-full overflow-hidden bg-slate-100">
                      <div
                        className="bg-indigo-500 rounded-full h-full"
                        style={{ width: accuracy + "%" }}
                      />
                    </div>
                    <span className="text-right w-10 font-semibold tabular-nums">
                      {accuracy}%
                    </span>
                    <button
                      className="rounded-lg p-2 bg-slate-50 text-indigo-700 hover:bg-indigo-100"
                      aria-label={"Practise " + topic}
                      onClick={() => onPractise({ topic, csat })}
                    >
                      <ArrowRight size={15} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 text-xs text-slate-500">
            <div title="Median questions answered per active day over the last two weeks">
              <CalendarCheck2 size={16} className="text-indigo-600 mb-2" />
              Daily suggestion
              <strong className="block text-sm text-slate-800">
                {data.target ? data.target + " MCQs" : "Needs 3 active days"}
              </strong>
            </div>
            <div>
              <RefreshCcw size={16} className="text-indigo-600 mb-2" />
              Recall after 7+ days
              <strong className="block text-sm text-slate-800">
                {data.retested
                  ? data.retained + " of " + data.retested + " correct"
                  : "No delayed retests"}
              </strong>
            </div>
          </div>
        </div>
        <div className="min-w-0">
          <h4 className="font-bold">Confidence & marks</h4>
          {data.methods.size ? (
            <>
              <div className="mt-2 divide-y divide-slate-100">
                {Object.entries(labels).map(([k, label]) => {
                  const m = data.methods.get(k);
                  if (!m) return null;
                  return (
                    <div key={k} className="py-3">
                      <div className="flex items-center justify-between gap-2 font-semibold">
                        <span>{label}</span>
                        <span className="tabular-nums">
                          {pct(m.correct, m.total)}% correct
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap justify-between gap-1 text-xs text-slate-500">
                        <span>
                          {m.correct} / {m.total} correct ·{" "}
                          {m.penalties.toFixed(2)} lost
                        </span>
                        <strong
                          className={
                            m.net < 0 ? "text-rose-700" : "text-emerald-700"
                          }
                        >
                          {m.net > 0 ? "+" : ""}
                          {m.net.toFixed(2)} net
                        </strong>
                      </div>
                    </div>
                  );
                })}
              </div>
              {compare !== null && (
                <p className="text-xs leading-5 bg-slate-50 rounded-lg p-3 text-slate-600">
                  {compare === 0
                    ? "Guessing and elimination had equal rounded accuracy."
                    : (compare > 0 ? "Elimination" : "Guessing") +
                      " was " +
                      Math.abs(compare) +
                      " percentage points more accurate than " +
                      (compare > 0 ? "guessing" : "elimination") +
                      "."}{" "}
                  {guess && guess.net < 0
                    ? "Review low-confidence guesses before your next mock."
                    : "Penalties include only wrong answers."}
                </p>
              )}
            </>
          ) : (
            <p className="text-sm mt-2 text-slate-500">
              Mark your confidence above the options during a test to see
              accuracy and marks here.
            </p>
          )}
          {data.causes.size > 0 && (
            <>
              <button
                className="flex items-center justify-between w-full mt-4 text-xs font-semibold text-indigo-700"
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                Mistake patterns
                <ChevronDown
                  size={16}
                  className={expanded ? "rotate-180" : ""}
                />
              </button>
              {expanded &&
                [...data.causes]
                  .sort((a, b) => b[1] - a[1])
                  .map(([k, n]) => (
                    <div
                      key={k}
                      className="flex justify-between py-1.5 text-xs"
                    >
                      <span>{k}</span>
                      <strong>{n}</strong>
                    </div>
                  ))}
            </>
          )}
        </div>
      </div>
    </StudyPanel>
  );
}
