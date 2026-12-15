import { useState, useMemo, useDeferredValue } from "react";
import type { DueSrsItem } from "../../lib/spacedRepetition";
import { formatDateTime } from "../../lib/defaults";
import { topicOf } from "../../lib/practicePlan";
function NotePhoto({ storageKey }: { storageKey: string }) {
  const [photo, setPhoto] = useState(
    () => localStorage.getItem(storageKey) || "",
  );
  const [error, setError] = useState("");
  function save(value: string) {
    try {
      if (value) localStorage.setItem(storageKey, value);
      else localStorage.removeItem(storageKey);
      setPhoto(value);
      setError("");
    } catch {
      setError("Device storage is full. Photo was not saved.");
    }
  }
  return (
    <div className="mt-2">
      {photo && (
        <>
          <img
            src={photo}
            alt="Handwritten revision note"
            className="max-h-96"
          />
          <button onClick={() => save("")}>Remove photo</button>
        </>
      )}
      <label className="block">
        Handwritten note · this device only
        <input
          className="block max-w-full"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
              const bitmap = await createImageBitmap(file);
              const canvas = document.createElement("canvas"),
                scale = Math.min(
                  1,
                  1400 / Math.max(bitmap.width, bitmap.height),
                );
              canvas.width = bitmap.width * scale;
              canvas.height = bitmap.height * scale;
              const ctx = canvas.getContext("2d")!;
              ctx.fillStyle = "white";
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
              bitmap.close();
              save(canvas.toDataURL("image/jpeg", 0.78));
            } catch {
              setError("Cannot read this image.");
            }
          }}
        />
      </label>
      {error}
    </div>
  );
}
export function RevisionIndex({
  items,
  userId,
}: {
  items: DueSrsItem[];
  userId: string;
}) {
  const [query, setQuery] = useState(""),
    [group, setGroup] = useState(""),
    [limit, setLimit] = useState(15),
    [open, setOpen] = useState("");
  const search = useDeferredValue(query.trim().toLowerCase());
  const index = useMemo(
    () =>
      items.map((item) => {
        const q = item.question;
        return {
          item,
          group:
            [q.subject, q.chapter, q.topic].filter(Boolean).join(" › ") ||
            "Unclassified",
          text: [
            item.paperLabel,
            q.text,
            q.explanation,
            item.note,
            q.citation?.title,
            q.citation?.relevance,
            ...Object.values(q.options),
          ]
            .join(" ")
            .toLowerCase(),
        };
      }),
    [items],
  );
  const matches = index.filter(
    (row) =>
      (!group || group === row.group) &&
      (!search ||
        row.text.includes(search) ||
        row.group.toLowerCase().includes(search)),
  );
  return (
    <details className="p-4 border-b text-sm">
      <summary className="cursor-pointer font-medium">
        Mistake cards · {items.length}
      </summary>
      <div className="flex flex-wrap my-3 gap-2">
        <input
          className="border rounded p-2 max-w-full"
          placeholder="Search questions, notes, sources"
          aria-label="Search revision cards"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(15);
          }}
        />
        <select
          className="max-w-full"
          aria-label="Subject and topic"
          value={group}
          onChange={(e) => {
            setGroup(e.target.value);
            setLimit(15);
          }}
        >
          <option value="">All topics</option>
          {[...new Set(index.map((r) => r.group))].sort().map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      </div>
      {!matches.length && "No matching cards."}
      {matches.slice(0, limit).map(({ item, group }) => {
        const q = item.question;
        return (
          <article key={item.key} className="border-t py-3 space-y-2">
            <a
              className="text-blue-700 text-xs"
              href={"/syllabus?q=" + encodeURIComponent(topicOf(q))}
            >
              {group}
            </a>{" "}
            · Review {formatDateTime(item.state.nextReviewAt)}
            <button
              className="block text-left w-full"
              aria-expanded={open === item.key}
              onClick={() => setOpen(open === item.key ? "" : item.key)}
            >
              {q.text}
              <span className="block text-blue-700">
                {open === item.key ? "Hide" : "Reveal answer"}
              </span>
            </button>
            {open === item.key && (
              <>
                <p>
                  {q.answer
                    ? [q.answer, q.options[q.answer]]
                        .filter(Boolean)
                        .join(" · ")
                    : "Answer unavailable"}
                </p>
                <p>{q.explanation?.replace(/<[^>]+>/g, " ")}</p>
                {item.note && <p>{item.note}</p>}
                {q.citation && /^https?:\/\//i.test(q.citation.url) && (
                  <a
                    className="text-blue-700"
                    href={q.citation.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {q.citation.title} · {q.citation.relevance}
                  </a>
                )}
                <NotePhoto
                  key={userId + item.key}
                  storageKey={"revision-note:" + userId + ":" + item.key}
                />
              </>
            )}
          </article>
        );
      })}
      {matches.length > limit && (
        <button onClick={() => setLimit(limit + 15)}>Show more</button>
      )}
    </details>
  );
}
