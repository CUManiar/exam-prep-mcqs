import { useState, useMemo } from "react";
import {
  Layers,
  ChevronLeft,
  ChevronRight,
  Search,
  Paperclip,
  Shuffle,
  ArrowRight,
  CheckCircle2,
} from "lucide-react";
import {
  nextInterval,
  type DueSrsItem,
  type SrsQuality,
} from "../../lib/spacedRepetition";
import { formatDateTime } from "../../lib/displayDates";
import { topicOf } from "../../lib/practicePlan";
import { HtmlExplanation } from "../HtmlExplanation";
import { MatchingItemsTable } from "../MatchingItemsTable";
import { StudyPanel, Switcher, field } from "./StudyPanel";
import { NotePhoto } from "./NotePhoto";
type Props = {
  userId?: string;
  items: DueSrsItem[];
  due: DueSrsItem[];
  loading: boolean;
  unavailable: number;
  grade: (key: string, value: SrsQuality) => void;
  launch: (cards: DueSrsItem[]) => void;
};
export function RevisionDeck({
  userId,
  items,
  due,
  loading,
  unavailable,
  grade,
  launch,
}: Props) {
  const [query, setQuery] = useState(""),
    [topic, setTopic] = useState(""),
    [scope, setScope] = useState("Due"),
    [index, setIndex] = useState(0),
    [message, setMessage] = useState("");
  const topics = useMemo(
    () => [...new Set(items.map((i) => topicOf(i.question)))].sort(),
    [items],
  );
  const rows = useMemo(() => {
    const term = query.trim().toLowerCase();
    return (scope === "Due" ? due : items).filter((i) => {
      const q = i.question;
      return (
        (!topic || topicOf(q) === topic) &&
        (!term ||
          [
            i.paperLabel,
            q.subject,
            q.chapter,
            q.topic,
            q.text,
            q.explanation,
            i.note,
            q.citation?.title,
            q.citation?.relevance,
            ...Object.values(q.options),
          ]
            .join(" ")
            .toLowerCase()
            .includes(term))
      );
    });
  }, [items, due, topic, query, scope]);
  const position = Math.min(index, Math.max(0, rows.length - 1));
  const active = rows[position];
  const playable = rows.filter(
    (i) =>
      i.daysOverdue >= 0 &&
      i.correctAnswer &&
      Object.keys(i.question.options).length >= 2,
  );
  function reset() {
    setIndex(0);
    setMessage("");
  }
  function move(i: number) {
    setIndex((i + rows.length) % rows.length);
    setMessage("");
  }
  return (
    <StudyPanel
      icon={Layers}
      title="Revision cards"
      description={
        loading
          ? "Preparing your deck…"
          : due.length +
            " due · " +
            (items.length - due.length) +
            " scheduled · " +
            items.length +
            " total"
      }
      action={
        playable.length > 0 && (
          <button className="button-secondary" onClick={() => launch(playable)}>
            Practise due ({Math.min(25, playable.length)}){" "}
            <ArrowRight size={15} />
          </button>
        )
      }
    >
      <div className="p-4 sm:p-5 space-y-4 text-sm">
        {items.length > 0 && (
          <div className="grid gap-2 grid-cols-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.6fr)_auto]">
            <label className="relative col-span-2 sm:col-span-1">
              <Search
                size={16}
                className="absolute left-3 top-3 text-slate-400"
              />
              <input
                type="search"
                aria-label="Search revision cards"
                className={field + " pl-9"}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  reset();
                }}
                placeholder="Search questions, notes or sources"
              />
            </label>
            <select
              aria-label="Filter revision topic"
              className={field}
              value={topic}
              onChange={(e) => {
                setTopic(e.target.value);
                reset();
              }}
            >
              <option value="">All topics</option>
              {topics.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            <Switcher
              label="Review schedule"
              values={["Due", "All cards"]}
              value={scope}
              onChange={(v) => {
                setScope(v);
                reset();
              }}
            />
          </div>
        )}
        {message && (
          <p
            role="status"
            className="text-emerald-700 text-xs flex items-center gap-2"
          >
            <CheckCircle2 size={15} />
            {message}
          </p>
        )}
        {active ? (
          <>
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold tabular-nums">
                Card {position + 1} of {rows.length}
              </span>
              <div className="flex-1 rounded-full bg-slate-100 h-1.5 mx-1 overflow-hidden">
                <div
                  className="bg-indigo-500 h-full rounded-full"
                  style={{ width: ((position + 1) * 100) / rows.length + "%" }}
                />
              </div>
              {rows.length > 1 && (
                <>
                  {(
                    [
                      [ChevronLeft, "Previous card", -1],
                      [Shuffle, "Random card", 0],
                      [ChevronRight, "Next card", 1],
                    ] as const
                  ).map(([Icon, label, step]) => (
                    <button
                      key={label}
                      aria-label={label}
                      className="p-2 rounded-lg border border-slate-200 hover:bg-indigo-50"
                      onClick={() =>
                        move(
                          position +
                            (step ||
                              1 +
                                Math.floor(Math.random() * (rows.length - 1))),
                        )
                      }
                    >
                      <Icon size={16} />
                    </button>
                  ))}
                </>
              )}
            </div>
            <RecallCard
              key={active.key}
              item={active}
              userId={userId}
              onGrade={(quality, days) => {
                grade(active.key, quality);
                setMessage(
                  "Next review in " + days + (days === 1 ? " day" : " days"),
                );
                if (scope !== "Due") setIndex((position + 1) % rows.length);
              }}
            />
          </>
        ) : (
          !loading && (
            <div className="text-center text-slate-500 bg-slate-50 rounded-xl p-6">
              {!items.length
                ? "Missed questions will appear here after a graded test."
                : query || topic
                  ? "No matches in this selection."
                  : "You’re caught up."}
              {items.length > 0 && (
                <button
                  className="block mx-auto mt-2 font-semibold text-indigo-600"
                  onClick={() => {
                    reset();
                    setScope("All cards");
                    setTopic("");
                    setQuery("");
                  }}
                >
                  Browse all cards
                </button>
              )}
            </div>
          )
        )}
        {unavailable > 0 && (
          <p className="text-xs text-slate-500">
            {unavailable} incomplete questions excluded. Restore their source
            papers to review them.
          </p>
        )}
      </div>
    </StudyPanel>
  );
}
function RecallCard({
  item,
  userId,
  onGrade,
}: {
  item: DueSrsItem;
  userId?: string;
  onGrade: (q: SrsQuality, days: number) => void;
}) {
  const [shown, setShown] = useState(false),
    [choice, setChoice] = useState(""),
    [notes, setNotes] = useState(false);
  const q = item.question,
    answer = item.correctAnswer?.toUpperCase();
  return (
    <article className="rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <a
            className="font-semibold text-indigo-700 bg-indigo-50 rounded-md px-2 py-1 hover:underline"
            href={"/syllabus?q=" + encodeURIComponent(topicOf(q))}
          >
            {topicOf(q)}
          </a>
          <span className="text-slate-500">
            {item.daysOverdue > 0
              ? item.daysOverdue + "d overdue"
              : item.daysOverdue === 0
                ? "Due today"
                : "Review " + formatDateTime(item.state.nextReviewAt)}{" "}
            · Missed {item.wrongCount}×
          </span>
        </div>
        <p className="text-base font-medium leading-relaxed whitespace-pre-wrap break-words">
          {q.text}
        </p>
        <MatchingItemsTable
          items={q.matchingItems}
          headers={q.matchingHeaders}
        />
        <div className="grid gap-2 sm:grid-cols-2">
          {Object.entries(q.options).map(([k, v]) => {
            const correct = shown && answer === k.toUpperCase(),
              selected = choice === k;
            return (
              <button
                key={k}
                className={
                  "text-left flex gap-2 items-start border rounded-xl p-3 " +
                  (correct
                    ? "border-emerald-400 bg-emerald-50 text-emerald-900"
                    : selected
                      ? "border-rose-300 bg-rose-50 text-rose-900"
                      : "border-slate-200 enabled:hover:bg-indigo-50")
                }
                disabled={shown}
                onClick={() => {
                  setChoice(k);
                  setShown(true);
                }}
              >
                <strong>{k}.</strong>
                <span>{v}</span>
              </button>
            );
          })}
        </div>
        <p className="text-xs text-slate-500 break-words">
          {item.paperLabel} · Q{q.questionNo}
        </p>
        {!shown ? (
          <button
            className="button-primary w-full"
            onClick={() => setShown(true)}
          >
            Reveal answer
          </button>
        ) : (
          <>
            <div className="space-y-2 rounded-xl bg-slate-50 p-4">
              <p className="font-semibold">
                {answer
                  ? "Correct answer · " + item.correctAnswer
                  : "Answer unavailable"}
                {choice && " · You chose " + choice}
              </p>
              {item.explanation && <HtmlExplanation text={item.explanation} />}
              {q.citation && /^https?:\/\//i.test(q.citation.url) && (
                <a
                  className="block text-indigo-700 underline"
                  href={q.citation.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {q.citation.publisher} · {q.citation.title} ↗
                </a>
              )}
              {item.note && (
                <p className="border-l-2 border-indigo-400 pl-3 whitespace-pre-wrap">
                  {item.note}
                </p>
              )}
            </div>
            {userId && (
              <>
                <button
                  className="text-xs font-semibold text-indigo-700 flex items-center gap-2"
                  aria-expanded={notes}
                  onClick={() => setNotes(!notes)}
                >
                  <Paperclip size={15} />
                  Handwritten note
                </button>
                {notes && (
                  <NotePhoto
                    storageKey={"revision-note:" + userId + ":" + item.key}
                  />
                )}
              </>
            )}
            <p className="font-semibold text-xs">
              How well did you recall this?
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(["again", "hard", "good", "easy"] as const).map(
                (quality, i) => {
                  const days = nextInterval(item.state, quality).intervalDays;
                  return (
                    <button
                      key={quality}
                      className={
                        "border rounded-xl p-2.5 hover:shadow-sm " +
                        [
                          "bg-rose-50 border-rose-200 text-rose-800",
                          "bg-amber-50 border-amber-200 text-amber-800",
                          "bg-indigo-50 border-indigo-200 text-indigo-800",
                          "bg-emerald-50 border-emerald-200 text-emerald-800",
                        ][i]
                      }
                      onClick={() => onGrade(quality, days)}
                    >
                      <strong className="capitalize">{quality}</strong>
                      <span className="block text-xs mt-1">
                        {days} {days === 1 ? "day" : "days"}
                      </span>
                    </button>
                  );
                },
              )}
            </div>
          </>
        )}
      </div>
    </article>
  );
}
