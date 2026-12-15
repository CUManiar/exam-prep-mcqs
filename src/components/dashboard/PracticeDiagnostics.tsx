import { useMemo } from "react";
import { diagnostics, topicStats } from "../../lib/practicePlan";
import type { Attempt } from "../../lib/types";
export function PracticeDiagnostics({ attempts }: { attempts: Attempt[] }) {
  const data = useMemo(() => diagnostics(attempts), [attempts]);
  const gaps = useMemo(
    () =>
      topicStats(attempts)
        .filter(([k, v]) => k !== "Unclassified" && v.wrong >= 2)
        .slice(0, 5),
    [attempts],
  );
  if (!attempts.length) return null;
  return (
    <section className="surface-card p-5 space-y-3 text-sm">
      <h3 className="font-semibold">What to practise next</h3>
      {data.target && (
        <p>
          Suggested daily target · {data.target} MCQs (median active day over
          the past two weeks)
        </p>
      )}
      {gaps.map(([k, v]) => (
        <div key={k}>
          <a
            href={"/syllabus?q=" + encodeURIComponent(k)}
            className="text-blue-700"
          >
            {k}
          </a>{" "}
          · {v.wrong} missed in {v.seen} attempts
        </div>
      ))}
      {data.retested > 0 && (
        <p>
          Correct on retest after 7+ days · {data.retained}/{data.retested}
        </p>
      )}
      {data.methods.size > 0 && (
        <table className="w-full text-left text-xs">
          <thead>
            <tr>
              {["Confidence", "Correct", "Penalty", "Net marks"].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...data.methods].map(([k, v]) => (
              <tr key={k}>
                <td>{k}</td>
                <td>
                  {v.correct}/{v.total}
                </td>
                <td>{v.penalties.toFixed(2)}</td>
                <td>{v.net.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data.causes.size > 0 && (
        <p>
          {[...data.causes]
            .sort((a, b) => b[1] - a[1])
            .map(([k, n]) => k + " · " + n)
            .join(" / ")}
        </p>
      )}
      {!gaps.length && !data.methods.size && !data.retested && (
        <p>
          Record confidence during practice to compare guessing and elimination.
        </p>
      )}
    </section>
  );
}
