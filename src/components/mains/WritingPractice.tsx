import { useState } from "react";
import type { MainsEvaluationResult } from "../../lib/mainsEvaluation";
export function WritingPractice({
  userId,
  previous,
  elapsed,
  words,
}: {
  userId: string;
  previous?: MainsEvaluationResult;
  elapsed: number;
  words: number;
}) {
  const key = "mains-evidence:" + userId;
  const [entries, setEntries] = useState<string[]>(() => {
    try {
      const list = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(list)
        ? list.filter((x) => typeof x === "string")
        : [];
    } catch {
      return [];
    }
  });
  const [kind, setKind] = useState("Example"),
    [text, setText] = useState(""),
    [filter, setFilter] = useState(""),
    [message, setMessage] = useState("");
  function save(next: string[]) {
    const trimmed = next.slice(0, 200);
    const payload = JSON.stringify(trimmed);
    if (payload.length > 250_000) {
      setMessage("Evidence bank limit reached on this device.");
      return;
    }
    try {
      localStorage.setItem(key, payload);
      setEntries(trimmed);
      setText("");
      setMessage("");
    } catch {
      setMessage("Could not save on this device.");
    }
  }
  const scores = previous?.dimensions;
  const weakest =
    scores &&
    Object.entries(scores)
      .filter(([, d]) => d?.max > 0)
      .sort(([, a], [, b]) => a.score / a.max - b.score / b.max)[0];
  return (
    <div className="text-sm space-y-2">
      {elapsed > 0 && words > 0 && (
        <p>Current pace · {Math.round((words * 60) / elapsed)} words/min</p>
      )}
      {previous && (
        <p>
          Previous answer · {previous.marksAwarded}/{previous.maxMarks} marks
          {previous.measuredWritingSpeedWpm
            ? " · " + previous.measuredWritingSpeedWpm + " words/min"
            : ""}
        </p>
      )}
      {weakest && (
        <p>
          <strong>Rewrite focus · {weakest[0]}</strong> —{" "}
          {previous?.actionableRoadmap?.[0] || weakest[1].comment}
        </p>
      )}
      <details className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3">
        <summary className="cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-200 select-none">
          Answer checklist &amp; evidence bank
        </summary>
        <ol className="list-decimal pl-5 my-3 space-y-1 text-xs text-slate-600 dark:text-slate-300">
          <li>Address the directive and every part of the question.</li>
          <li>Support each main argument with relevant evidence.</li>
          <li>Group related points and conclude with a judgement.</li>
          <li>Check legibility, time and word limit.</li>
        </ol>
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Evidence type"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:border-indigo-500 focus:outline-none cursor-pointer"
          >
            {["Example", "Quotation", "Statistic"].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <input
            className="min-w-0 flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
            aria-label="Evidence and source"
            placeholder="Evidence, source and year"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button
            type="button"
            disabled={!text.trim()}
            onClick={() =>
              save([...new Set([kind + " · " + text.trim(), ...entries])])
            }
            className="inline-flex items-center justify-center rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 px-3 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            Save locally
          </button>
        </div>
        {entries.length > 0 && (
          <input
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 my-2 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
            aria-label="Search evidence"
            placeholder="Search evidence"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        )}
        <div className="max-h-48 overflow-auto divide-y divide-slate-200/70 dark:divide-slate-800">
          {entries
            .filter((t) => t.toLowerCase().includes(filter.toLowerCase()))
            .map((t) => (
              <div
                key={t}
                className="py-2 flex items-start justify-between gap-2 text-xs text-slate-700 dark:text-slate-200"
              >
                <span className="min-w-0 break-words flex-1">{t}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(t);
                        setMessage("Copied");
                      } catch {
                        setMessage("Select the text to copy it.");
                      }
                    }}
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    className="font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                    onClick={() => save(entries.filter((x) => x !== t))}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
        </div>
        {message && (
          <span
            role="status"
            className="block mt-1 text-[11px] font-medium text-slate-500"
          >
            {message}
          </span>
        )}
      </details>
    </div>
  );
}
