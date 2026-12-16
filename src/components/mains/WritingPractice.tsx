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
      <details>
        <summary className="cursor-pointer font-semibold">
          Answer checklist & evidence bank
        </summary>
        <ol className="list-decimal pl-5 my-3">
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
          >
            {["Example", "Quotation", "Statistic"].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <input
            className="border rounded p-2 min-w-0 flex-1"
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
          >
            Save locally
          </button>
        </div>
        {entries.length > 0 && (
          <input
            className="border rounded p-2 my-2"
            aria-label="Search evidence"
            placeholder="Search evidence"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        )}
        <div className="max-h-48 overflow-auto">
          {entries
            .filter((t) => t.toLowerCase().includes(filter.toLowerCase()))
            .map((t) => (
              <div key={t} className="py-2 border-t">
                {t}{" "}
                <button
                  type="button"
                  className="text-blue-700"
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
                </button>{" "}
                <button
                  type="button"
                  onClick={() => save(entries.filter((x) => x !== t))}
                >
                  Remove
                </button>
              </div>
            ))}
        </div>
        <span role="status">{message}</span>
      </details>
    </div>
  );
}
