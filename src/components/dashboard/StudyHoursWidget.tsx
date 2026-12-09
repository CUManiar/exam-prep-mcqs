"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpenCheck,
  BookmarkPlus,
  CheckCircle2,
  Flame,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { Attempt } from "../../lib/types";
import {
  clearLegacyReadingLogsStorage,
  computeReadingStreak,
  createReadingLogEntry,
  getRevisionBuckets,
  matchReadingToSyllabus,
  ReadingLogEntry,
  toLocalDateKey,
} from "../../lib/studyTracker";
import {
  deleteUserReadingLogFromSupabase,
  fetchUserReadingLogsFromSupabase,
  upsertUserReadingLogToSupabase,
} from "../../lib/supabase";
import { useApp } from "../../context/AppContext";

interface StudyHoursWidgetProps {
  attempts: Attempt[];
}

export function StudyHoursWidget({
  attempts: _attempts,
}: StudyHoursWidgetProps) {
  const { currentUser, syllabusItems = [] } = useApp();
  const [readingLogs, setReadingLogs] = useState<ReadingLogEntry[]>([]);
  const [whatRead, setWhatRead] = useState("");
  const [recallNote, setRecallNote] = useState("");
  const [pinToMistakes, setPinToMistakes] = useState<boolean>(false);
  // undefined = auto-match; null = explicitly unbound; string = chosen single topic
  const [topicOverride, setTopicOverride] = useState<string | null | undefined>(
    undefined,
  );
  const [isEditingFormTopic, setIsEditingFormTopic] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);

  useEffect(() => {
    clearLegacyReadingLogsStorage(currentUser?.id);
    if (!currentUser?.id) {
      setReadingLogs([]);
      return;
    }
    let cancelled = false;
    fetchUserReadingLogsFromSupabase(currentUser.id).then((remote) => {
      if (cancelled) return;
      const sorted = [...remote].sort((a, b) =>
        a.createdAt < b.createdAt ? 1 : -1,
      );
      setReadingLogs(sorted);
    });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);

  const readingStreak = useMemo(
    () => computeReadingStreak(readingLogs),
    [readingLogs],
  );

  const syllabusTopicOptions = useMemo(() => {
    const seen = new Set<string>();
    const opts: string[] = [];
    for (const item of syllabusItems) {
      const t = item.title?.trim();
      if (t && !seen.has(t.toLowerCase())) {
        seen.add(t.toLowerCase());
        opts.push(t);
      }
    }
    return opts;
  }, [syllabusItems]);

  const autoMatchedTopic = useMemo(
    () =>
      matchReadingToSyllabus(`${whatRead} ${recallNote}`, syllabusItems)[0] ||
      null,
    [whatRead, recallNote, syllabusItems],
  );

  const selectedFormTopic =
    topicOverride !== undefined ? topicOverride : autoMatchedTopic;

  const todayKey = toLocalDateKey(new Date());
  const todayLogs = useMemo(
    () => readingLogs.filter((r) => r.date === todayKey),
    [readingLogs, todayKey],
  );
  const revisionBuckets = useMemo(
    () => getRevisionBuckets(readingLogs),
    [readingLogs],
  );

  const handleSaveReading = (e: React.FormEvent) => {
    e.preventDefault();
    if (!whatRead.trim()) return;
    const entry = createReadingLogEntry({
      whatRead,
      recallNote,
      matchedTopics: selectedFormTopic ? [selectedFormTopic] : [],
      recallInDays: 1,
      pinToMistakes,
    });
    setReadingLogs((prev) => [entry, ...prev]);
    if (currentUser?.id) {
      void upsertUserReadingLogToSupabase(currentUser.id, entry);
    }
    setWhatRead("");
    setRecallNote("");
    setPinToMistakes(false);
    setTopicOverride(undefined);
    setIsEditingFormTopic(false);
  };

  const handleUpdateEntryTopic = (id: string, topic: string | null) => {
    let updatedEntry: ReadingLogEntry | undefined;
    setReadingLogs((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        updatedEntry = { ...item, matchedTopics: topic ? [topic] : [] };
        return updatedEntry;
      }),
    );
    if (currentUser?.id && updatedEntry) {
      void upsertUserReadingLogToSupabase(currentUser.id, updatedEntry);
    }
    setEditingEntryId(null);
  };

  const handleToggleRecalled = (id: string) => {
    let updatedEntry: ReadingLogEntry | undefined;
    setReadingLogs((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        updatedEntry = { ...item, recalled: !item.recalled };
        return updatedEntry;
      }),
    );
    if (currentUser?.id && updatedEntry) {
      void upsertUserReadingLogToSupabase(currentUser.id, updatedEntry);
    }
  };

  const handleTogglePinToMistakes = (id: string) => {
    let updatedEntry: ReadingLogEntry | undefined;
    setReadingLogs((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        updatedEntry = { ...item, pinToMistakes: !item.pinToMistakes };
        return updatedEntry;
      }),
    );
    if (currentUser?.id && updatedEntry) {
      void upsertUserReadingLogToSupabase(currentUser.id, updatedEntry);
    }
  };

  const handleDeleteReading = (id: string) => {
    setReadingLogs((prev) => prev.filter((item) => item.id !== id));
    if (currentUser?.id) {
      void deleteUserReadingLogFromSupabase(currentUser.id, id);
    }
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
              Daily Log &amp; Spaced Revision (1 · 3 · 7 · 30d)
            </h3>
            <p className="text-xs text-slate-500">
              Log what you read or practiced today; the right panel surfaces
              suggested revisions
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800 shrink-0 self-start sm:self-auto">
          <Flame className="h-3.5 w-3.5" />
          <span>{readingStreak}d streak</span>
        </span>
      </div>

      <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Today's Reading / Activity */}
        <div className="lg:col-span-6 space-y-3">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
            What did you read or do today?
          </p>

          <form onSubmit={handleSaveReading} className="space-y-2.5">
            <input
              type="text"
              value={whatRead}
              onChange={(e) => setWhatRead(e.target.value)}
              placeholder="e.g. Parliamentary Committees, RBI MPC, Sociology Weber..."
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-hidden"
            />
            <input
              type="text"
              value={recallNote}
              onChange={(e) => setRecallNote(e.target.value)}
              placeholder="Optional key points or tricky facts to remember..."
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-hidden"
            />

            {(whatRead.trim() || selectedFormTopic) && (
              <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700">
                  <Sparkles className="h-3 w-3" />
                  Topic:
                </span>
                {isEditingFormTopic ? (
                  <select
                    value={selectedFormTopic || ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTopicOverride(val ? val : null);
                      setIsEditingFormTopic(false);
                    }}
                    onBlur={() => setIsEditingFormTopic(false)}
                    autoFocus
                    className="rounded-lg border border-indigo-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-800 max-w-[260px] focus:outline-hidden"
                  >
                    <option value="">No syllabus topic</option>
                    {syllabusTopicOptions.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                ) : selectedFormTopic ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 max-w-full">
                    <Link href="/syllabus" className="truncate hover:underline">
                      {selectedFormTopic}
                    </Link>
                    {syllabusTopicOptions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setIsEditingFormTopic(true)}
                        className="text-indigo-500 hover:text-indigo-800 cursor-pointer"
                        title="Change bound topic"
                      >
                        <Pencil className="h-2.5 w-2.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setTopicOverride(null)}
                      className="text-indigo-500 hover:text-rose-600 cursor-pointer"
                      title="Unbind topic"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsEditingFormTopic(true)}
                    className="inline-flex items-center gap-1 rounded-md border border-dashed border-slate-300 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-500 hover:border-indigo-300 hover:text-indigo-700 cursor-pointer"
                  >
                    <span>No clear match · Pick topic</span>
                    <Pencil className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pinToMistakes}
                  onChange={(e) => setPinToMistakes(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-rose-600"
                />
                <span>Bind to Mistake Notebook</span>
              </label>

              <button
                type="submit"
                disabled={!whatRead.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 px-4 py-2 text-xs font-bold text-white shadow-xs cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Log Today</span>
              </button>
            </div>
          </form>

          {todayLogs.length > 0 && (
            <div className="pt-2 space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Logged Today ({todayLogs.length})
              </p>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {todayLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-800 truncate">
                        {entry.whatRead}
                      </p>
                      {entry.matchedTopics.length > 0 && (
                        <p className="text-[10px] text-indigo-600 truncate">
                          {entry.matchedTopics[0]}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleTogglePinToMistakes(entry.id)}
                        className={`shrink-0 inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                          entry.pinToMistakes
                            ? "border-rose-200 bg-rose-50 text-rose-700"
                            : "border-slate-200 bg-white text-slate-500 hover:text-slate-800"
                        }`}
                      >
                        <BookmarkPlus className="h-3 w-3" />
                        <span>
                          {entry.pinToMistakes ? "In Mistakes" : "Pin"}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteReading(entry.id)}
                        className="rounded-lg border border-slate-200 bg-white p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Delete log"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Calm Revision Suggestions (1, 3, 7, 30 days) */}
        <div className="lg:col-span-6 lg:border-l lg:border-slate-100 lg:pl-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <RotateCcw className="h-3.5 w-3.5 text-indigo-600" />
              <span>Suggested Revision (1 · 3 · 7 · 30 Days)</span>
            </p>
          </div>

          {revisionBuckets.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-6 text-center text-xs text-slate-500">
              Once you log topics across days, your 1, 3, 7, and 30-day revision
              list will appear here automatically.
            </div>
          ) : (
            <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
              {revisionBuckets.map((bucket) => (
                <div key={bucket.label} className="space-y-1.5">
                  <span
                    className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                      bucket.isOverdue
                        ? "bg-rose-50 border-rose-200 text-rose-700"
                        : "bg-indigo-50 border-indigo-200/80 text-indigo-700"
                    }`}
                  >
                    {bucket.label}
                  </span>
                  <div className="space-y-1.5">
                    {bucket.items.map((item) => (
                      <div
                        key={item.id}
                        className={`rounded-xl border px-3 py-2 flex items-start justify-between gap-2 ${
                          bucket.isOverdue
                            ? "border-rose-200/80 bg-rose-50/30"
                            : "border-slate-200 bg-white"
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p
                              className={`text-xs font-semibold ${
                                item.recalled
                                  ? "line-through text-slate-400"
                                  : "text-slate-800"
                              }`}
                            >
                              {item.whatRead}
                            </p>
                            {bucket.isOverdue && item.recallDueDate && (
                              <span className="text-[10px] font-mono font-semibold text-rose-600">
                                Due {item.recallDueDate}
                              </span>
                            )}
                          </div>
                          {item.recallNote && (
                            <p className="text-[11px] text-slate-500">
                              {item.recallNote}
                            </p>
                          )}
                          {editingEntryId === item.id ? (
                            <select
                              value={item.matchedTopics[0] || ""}
                              onChange={(e) =>
                                handleUpdateEntryTopic(
                                  item.id,
                                  e.target.value || null,
                                )
                              }
                              onBlur={() => setEditingEntryId(null)}
                              autoFocus
                              className="mt-1 rounded-lg border border-indigo-300 bg-white px-2 py-0.5 text-[11px] text-slate-800 max-w-full focus:outline-hidden"
                            >
                              <option value="">No syllabus topic</option>
                              {syllabusTopicOptions.map((t) => (
                                <option key={t} value={t}>
                                  {t}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {item.matchedTopics.length > 0 ? (
                                <span className="text-[10px] text-indigo-600">
                                  {item.matchedTopics[0]}
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-400">
                                  No topic bound
                                </span>
                              )}
                              {syllabusTopicOptions.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setEditingEntryId(item.id)}
                                  className="text-slate-400 hover:text-indigo-600 cursor-pointer"
                                  title="Edit bound topic"
                                >
                                  <Pencil className="h-2.5 w-2.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleRecalled(item.id)}
                            className={`rounded-lg border p-1 cursor-pointer ${
                              item.recalled
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border-slate-200 bg-white text-slate-400 hover:text-emerald-600"
                            }`}
                            title={
                              item.recalled
                                ? "Revised"
                                : "Mark as revised (optional)"
                            }
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTogglePinToMistakes(item.id)}
                            className={`rounded-lg border p-1 cursor-pointer ${
                              item.pinToMistakes
                                ? "border-rose-200 bg-rose-50 text-rose-700"
                                : "border-slate-200 bg-white text-slate-400 hover:text-rose-600"
                            }`}
                            title="Bind to Mistake Notebook"
                          >
                            <BookmarkPlus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
