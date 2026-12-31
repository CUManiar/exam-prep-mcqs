"use client";

import { useState } from "react";
import { Loader2, Search, Volume2, X } from "lucide-react";
import type { VocabCard } from "../../lib/vocabTypes";
import { speakVocabWord, useSpeakingWord } from "../../lib/vocabSpeech";
import { getRevisionConfig } from "../../lib/revisionAi";

interface LookupResult {
  word: string;
  oneWord?: string;
  meaning: string;
  partOfSpeech?: string;
  phonetic?: string;
  example?: string;
  synonyms?: string[];
  antonyms?: string[];
  fromLocal?: boolean;
}

interface QuickMeaningLookupProps {
  existingCards: VocabCard[];
}

/**
 * Search-only instant word lookup.
 * Checks saved Wordbook first (0ms), then free Dictionary API via /api/vocab
 * without adding or polluting the user's Wordbook.
 */
export function QuickMeaningLookup({ existingCards }: QuickMeaningLookupProps) {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<LookupResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const speakingWord = useSpeakingWord();
  const isSpeakingResult = Boolean(
    result && speakingWord === result.word.toLowerCase(),
  );

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = query.trim();
    if (!cleaned) return;

    setError(null);
    const localMatch = existingCards.find(
      (c) => c.word.toLowerCase() === cleaned.toLowerCase(),
    );
    if (localMatch) {
      setResult({
        word: localMatch.word,
        oneWord: localMatch.synonyms?.[0] || localMatch.partOfSpeech || "",
        meaning: localMatch.meaning,
        partOfSpeech: localMatch.partOfSpeech,
        phonetic: localMatch.phonetic,
        example: localMatch.example,
        synonyms: localMatch.synonyms?.slice(0, 2) || [],
        antonyms: localMatch.antonyms?.slice(0, 2) || [],
        fromLocal: true,
      });
      return;
    }

    setLoading(true);
    try {
      const providerConfig = getRevisionConfig();
      const res = await fetch("/api/vocab", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "quick_meaning",
          word: cleaned,
          providerConfig,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.data?.meaning) {
        setResult(null);
        setError(json?.error || `No instant meaning found for "${cleaned}".`);
        return;
      }
      setResult(json.data);
    } catch {
      setResult(null);
      setError("Lookup failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const clear = () => {
    setQuery("");
    setResult(null);
    setError(null);
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3 shadow-xs">
      <form onSubmit={handleLookup} className="flex items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search
            className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Quick meaning lookup (search only, won’t save)…"
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/70 pl-10 pr-9 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition-colors"
          />
          {(query || result || error) && (
            <button
              type="button"
              onClick={clear}
              aria-label="Clear lookup"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <button
          type="submit"
          disabled={loading || !query.trim()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer disabled:opacity-50 shrink-0"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <span>Meaning</span>
          )}
        </button>
      </form>

      {error && (
        <p className="text-xs text-rose-600 dark:text-rose-400 px-1">
          {error}
        </p>
      )}

      {result && (
        <div className="flex items-start justify-between gap-4 rounded-xl border border-indigo-100 dark:border-indigo-900/60 bg-indigo-50/50 dark:bg-indigo-950/30 p-4 sm:p-5">
          <div className="min-w-0 space-y-2 flex-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white capitalize tracking-tight">
                {result.word}
              </span>
              {result.oneWord && (
                <span className="rounded-lg bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                  = {result.oneWord}
                </span>
              )}
              {result.partOfSpeech && (
                <span className="text-xs text-slate-500 font-medium">
                  {result.partOfSpeech}
                </span>
              )}
              {result.fromLocal && (
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  In wordbook
                </span>
              )}
            </div>
            <p className="text-sm sm:text-[15px] text-slate-800 dark:text-slate-100 leading-relaxed">
              {result.meaning}
            </p>
            {result.example && (
              <p className="text-xs sm:text-sm italic text-slate-600 dark:text-slate-300 leading-relaxed border-l-2 border-indigo-300 dark:border-indigo-700 pl-3">
                &ldquo;{result.example}&rdquo;
              </p>
            )}
            {(result.synonyms?.length || result.antonyms?.length) ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {result.synonyms?.slice(0, 2).map((syn) => (
                  <span
                    key={syn}
                    className="rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800/60 px-2.5 py-0.5 text-xs font-medium text-emerald-800 dark:text-emerald-300"
                  >
                    ≈ {syn}
                  </span>
                ))}
                {result.antonyms?.slice(0, 2).map((ant) => (
                  <span
                    key={ant}
                    className="rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200/80 dark:border-rose-800/60 px-2.5 py-0.5 text-xs font-medium text-rose-800 dark:text-rose-300"
                  >
                    ≠ {ant}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => speakVocabWord(result.word)}
            aria-label={`Pronounce ${result.word}`}
            aria-pressed={isSpeakingResult}
            className={`p-2.5 rounded-xl cursor-pointer shrink-0 transition-all ${
              isSpeakingResult
                ? "bg-indigo-600 text-white shadow-sm animate-pulse ring-2 ring-indigo-300"
                : "bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-indigo-600 hover:border-indigo-200"
            }`}
          >
            <Volume2 className="h-4.5 w-4.5" />
          </button>
        </div>
      )}
    </div>
  );
}
