"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpenCheck,
  BookmarkPlus,
  CheckCircle2,
  Flame,
  Plus,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { Attempt } from "../../lib/types";
import {
  addReadingLog,
  computeStudyStats,
  loadReadingLogs,
  loadStudyLogs,
  matchReadingToSyllabus,
  ReadingLogEntry,
  toggleReadingPinToMistakes,
  toggleReadingRecalled,
  toLocalDateKey,
} from "../../lib/studyTracker";
import { useApp } from "../../context/AppContext";

interface StudyHoursWidgetProps {
  attempts: Attempt[];
}

export function StudyHoursWidget({ attempts }: StudyHoursWidgetProps) {
  const { currentUser, syllabusItems = [] } = useApp();
  const [readingLogs, setReadingLogs] = useState<ReadingLogEntry[]>([]);
  const [whatRead, setWhatRead] = useState("");
  const [recallNote, setRecallNote] = useState("");
  const [recallInDays, setRecallInDays] = useState<number>(1);
  const [pinToMistakes, setPinToMistakes] = useState<boolean>(false);

  useEffect(() => {
    setReadingLogs(loadReadingLogs(currentUser?.id));
  }, [currentUser?.id]);

  const stats = useMemo(
    () => computeStudyStats(loadStudyLogs(currentUser?.id), attempts),
    [attempts, currentUser?.id],
  );

  const liveSyllabusMatches = useMemo(
    () => matchReadingToSyllabus(`${whatRead} ${recallNote}`, syllabusItems),
    [whatRead, recallNote, syllabusItems],
  );

  const todayKey = toLocalDateKey(new Date());
  const dueForRecall = useMemo(
    () => readingLogs.filter((r) => !r.recalled && r.recallDueDate <= todayKey),
    [readingLogs, todayKey],
  );

  const handleSaveReading = (e: React.FormEvent) => {
    e.preventDefault();
    if (!whatRead.trim()) return;
    const updated = addReadingLog(
      {
        whatRead,
        recallNote,
        matchedTopics: liveSyllabusMatches,
        recallInDays,
        pinToMistakes,
      },
      currentUser?.id,
    );
    setReadingLogs(updated);
    setWhatRead("");
    setRecallNote("");
    setPinToMistakes(false);
  };

  return (
    <section className="surface-card overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-amber-100 text-amber-700 shrink-0">
            <BookOpenCheck className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Daily Reading, Syllabus Relevancy &amp; Recall
            </h3>
            <p className="text-xs text-slate-500">
              Log what you read to auto-map syllabus topics and schedule
              next-day recall
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800">
            <Flame className="h-3.5 w-3.5" />
            <span>{stats.currentStreak}d streak</span>
          </span>
          {dueForRecall.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700">
              <RotateCcw className="h-3 w-3" />
              <span>{dueForRecall.length} due recall</span>
            </span>
          )}
        </div>
      </div>

      <div className="p-5 space-y-4">
        <form onSubmit={handleSaveReading} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              value={whatRead}
              onChange={(e) => setWhatRead(e.target.value)}
              placeholder="What did you read today? (e.g. Parliamentary Committees, Monetary Policy)"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-hidden"
            />
            <input
              type="text"
              value={recallNote}
              onChange={(e) => setRecallNote(e.target.value)}
              placeholder="Key facts / tricky points to recall next day (optional)..."
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-hidden"
            />
          </div>

          {liveSyllabusMatches.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700">
                <Sparkles className="h-3 w-3" />
                Syllabus relevancy:
              </span>
              {liveSyllabusMatches.map((topic) => (
                <Link
                  key={topic}
                  href="/syllabus"
                  className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
                >
                  {topic}
                </Link>
              ))}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-slate-500 font-medium">Recall:</span>
                {[
                  { d: 1, label: "Tomorrow" },
                  { d: 3, label: "In 3d" },
                  { d: 7, label: "In 7d" },
                ].map((opt) => (
                  <button
                    key={opt.d}
                    type="button"
                    onClick={() => setRecallInDays(opt.d)}
                    className={`rounded-lg px-2 py-1 text-xs font-semibold border cursor-pointer ${
                      recallInDays === opt.d
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pinToMistakes}
                  onChange={(e) => setPinToMistakes(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-rose-600"
                />
                <span>Bind to Mistake Notebook</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={!whatRead.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 px-4 py-2 text-xs font-bold text-white shadow-xs cursor-pointer shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Save Reading &amp; Schedule Recall</span>
            </button>
          </div>
        </form>

        {readingLogs.length > 0 && (
          <div className="border-t border-slate-100 pt-3 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Recent &amp; Recallable Topics ({readingLogs.length})
            </p>
            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200/80">
              {readingLogs.slice(0, 10).map((entry) => {
                const isDue =
                  !entry.recalled && entry.recallDueDate <= todayKey;
                return (
                  <div
                    key={entry.id}
                    className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-xs font-semibold ${
                            entry.recalled
                              ? "line-through text-slate-400"
                              : "text-slate-900"
                          }`}
                        >
                          {entry.whatRead}
                        </span>
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold border ${
                            entry.recalled
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : isDue
                                ? "border-amber-200 bg-amber-50 text-amber-800"
                                : "border-slate-200 bg-slate-50 text-slate-600"
                          }`}
                        >
                          {entry.recalled
                            ? "Recalled"
                            : isDue
                              ? "Recall Due"
                              : `Recall ${entry.recallDueDate}`}
                        </span>
                      </div>
                      {entry.recallNote && (
                        <p className="text-[11px] text-slate-600">
                          {entry.recallNote}
                        </p>
                      )}
                      {entry.matchedTopics.length > 0 && (
                        <div className="flex items-center gap-1 flex-wrap">
                          {entry.matchedTopics.map((t) => (
                            <span
                              key={t}
                              className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setReadingLogs(
                            toggleReadingRecalled(entry.id, currentUser?.id),
                          )
                        }
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                          entry.recalled
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        <span>
                          {entry.recalled ? "Recalled" : "Mark Recalled"}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setReadingLogs(
                            toggleReadingPinToMistakes(
                              entry.id,
                              currentUser?.id,
                            ),
                          )
                        }
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                          entry.pinToMistakes
                            ? "border-rose-200 bg-rose-50 text-rose-700"
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                        title="Bind to Analytics Mistake Notebook"
                      >
                        <BookmarkPlus className="h-3 w-3" />
                        <span>
                          {entry.pinToMistakes ? "In Mistakes" : "Pin Mistake"}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
