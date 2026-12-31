"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, Brain } from "lucide-react";
import type { VocabCard } from "../../lib/vocabTypes";
import { getStoredVocabCards, isCardDue } from "../../lib/vocabStorage";
import { useApp } from "../../context/AppContext";

/**
 * Surfaces due Wordbook revision words inside Daily prep with a 1-click
 * launch directly into the consolidated Vocab Studio.
 */
export function DailyRevisionWordsWidget() {
  const { currentUser } = useApp();
  const [dueCards, setDueCards] = useState<VocabCard[]>([]);
  const [totalCards, setTotalCards] = useState(0);

  useEffect(() => {
    const all = getStoredVocabCards(currentUser?.id);
    setTotalCards(all.length);
    setDueCards(all.filter((c) => isCardDue(c)).slice(0, 4));
  }, [currentUser?.id]);

  if (totalCards === 0) return null;

  return (
    <section className="surface-card p-4 sm:p-5 space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-200/70">
            <Brain className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900">
              Daily Vocab Revision
            </h3>
            <p className="text-xs text-slate-500">
              {dueCards.length > 0
                ? `${dueCards.length} word${dueCards.length === 1 ? "" : "s"} due from your Wordbook`
                : "All caught up for today"}
            </p>
          </div>
        </div>
        <Link
          href="/misc?tab=studio&mode=review"
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors shrink-0"
        >
          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{dueCards.length > 0 ? "Revise in Studio" : "Open Studio"}</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {dueCards.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {dueCards.map((card) => (
            <Link
              key={card.id}
              href={`/misc?tab=studio&mode=practice&word=${encodeURIComponent(card.word)}`}
              className="rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-indigo-50/60 hover:border-indigo-200 p-2.5 transition-colors min-w-0"
            >
              <span className="block text-xs font-bold text-slate-900 capitalize truncate">
                {card.word}
              </span>
              <span className="block text-[11px] text-slate-600 line-clamp-2 mt-0.5 leading-snug">
                {card.meaning}
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
