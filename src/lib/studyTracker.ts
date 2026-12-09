import { Attempt, SyllabusItem } from "./types";

export interface ReadingLogEntry {
  id: string;
  date: string; // YYYY-MM-DD
  whatRead: string;
  recallNote?: string;
  matchedTopics: string[];
  recallDueDate: string; // YYYY-MM-DD
  recalled: boolean;
  pinToMistakes: boolean;
  createdAt: string;
}

export function clearLegacyReadingLogsStorage(userId?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(
      userId ? `upsc_reading_logs_${userId}` : "upsc_reading_logs",
    );
    localStorage.removeItem("upsc_reading_logs");
    localStorage.removeItem(
      userId ? `upsc_study_logs_${userId}` : "upsc_study_logs",
    );
    localStorage.removeItem("upsc_study_logs");
  } catch {
    // Ignore storage access errors
  }
}

const STOP_WORDS = new Set([
  "and",
  "the",
  "for",
  "with",
  "from",
  "into",
  "that",
  "this",
  "read",
  "about",
  "today",
  "chapter",
  "chap",
  "notes",
  "note",
  "indian",
  "india",
  "only",
  "review",
  "reviews",
  "test",
  "tests",
  "mock",
  "mocks",
  "pyq",
  "pyqs",
  "mcq",
  "mcqs",
  "revision",
  "revise",
  "revised",
  "practice",
  "practiced",
  "reading",
  "laxmikanth",
  "laxmikant",
  "spectrum",
  "ncert",
  "oxford",
  "atlas",
  "book",
  "part",
  "unit",
  "topic",
  "topics",
  "subject",
  "page",
  "pages",
  "done",
  "completed",
  "daily",
  "summary",
  "themes",
]);

function tokenizeMeaningful(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

/**
 * Matches a daily reading entry to at most ONE clear syllabus topic.
 * Returns [] when nothing clearly matches.
 */
export function matchReadingToSyllabus(
  text: string,
  syllabusItems: SyllabusItem[],
): string[] {
  const inputTokens = Array.from(new Set(tokenizeMeaningful(text)));
  if (inputTokens.length === 0) return [];

  const inputLower = text.toLowerCase();
  const chapterNums = Array.from(
    inputLower.matchAll(/\b(?:ch(?:apter)?\s*)(\d{1,3})\b/g),
  ).map((m) => m[1]);

  const scored: Array<{ title: string; score: number }> = [];
  const seen = new Set<string>();

  for (const item of syllabusItems) {
    const title = item.title?.trim();
    if (!title || seen.has(title.toLowerCase())) continue;

    const titleLower = title.toLowerCase();
    const titleTokens = tokenizeMeaningful(title);
    if (titleTokens.length === 0) continue;

    const titleTokenSet = new Set(titleTokens);
    const matchedTokens = inputTokens.filter((t) => titleTokenSet.has(t));
    if (matchedTokens.length === 0) continue;

    const coverage = matchedTokens.length / titleTokenSet.size;
    const isStrongSingle =
      matchedTokens.length === 1 &&
      matchedTokens[0].length >= 5 &&
      (titleLower.includes(inputLower.trim()) || coverage >= 0.34);

    if (matchedTokens.length < 2 && !isStrongSingle) continue;

    let score = matchedTokens.length * 10 + coverage * 5;
    for (const num of chapterNums) {
      if (new RegExp(`\\b(?:ch(?:apter)?\\s*)?${num}\\b`, "i").test(title)) {
        score += 12;
      }
    }

    seen.add(titleLower);
    scored.push({ title, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.length > 0 ? [scored[0].title] : [];
}

export function createReadingLogEntry(params: {
  whatRead: string;
  recallNote?: string;
  matchedTopics: string[];
  recallInDays: number;
  pinToMistakes: boolean;
}): ReadingLogEntry {
  const now = new Date();
  const due = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + Math.max(1, params.recallInDays),
  );
  return {
    id: `read_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    date: toLocalDateKey(now),
    whatRead: params.whatRead.trim(),
    recallNote: params.recallNote?.trim() || undefined,
    matchedTopics: params.matchedTopics,
    recallDueDate: toLocalDateKey(due),
    recalled: false,
    pinToMistakes: params.pinToMistakes,
    createdAt: now.toISOString(),
  };
}

export interface RevisionBucket {
  label: string;
  isOverdue?: boolean;
  items: ReadingLogEntry[];
}

/**
 * Computes consecutive daily reading log streak (independent of mock attempts).
 */
export function computeReadingStreak(
  logs: ReadingLogEntry[],
  now = new Date(),
): number {
  const activeDates = new Set(logs.map((l) => l.date).filter(Boolean));
  if (activeDates.size === 0) return 0;

  let streak = 0;
  let cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!activeDates.has(toLocalDateKey(cursor))) {
    cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  }
  while (activeDates.has(toLocalDateKey(cursor))) {
    streak += 1;
    cursor = new Date(
      cursor.getFullYear(),
      cursor.getMonth(),
      cursor.getDate() - 1,
    );
  }
  return streak;
}

/**
 * Generates overdue, due-today, and 1, 3, 7, 30 day spaced revision buckets.
 */
export function getRevisionBuckets(
  logs: ReadingLogEntry[],
  now = new Date(),
): RevisionBucket[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = toLocalDateKey(today);
  const dateDaysAgo = (days: number) =>
    toLocalDateKey(
      new Date(today.getFullYear(), today.getMonth(), today.getDate() - days),
    );

  const buckets: RevisionBucket[] = [];
  const usedIds = new Set<string>();

  // 0. Overdue revisions (recallDueDate < today and not yet revised)
  const overdueItems = logs
    .filter(
      (l) =>
        !l.recalled && Boolean(l.recallDueDate) && l.recallDueDate < todayKey,
    )
    .sort((a, b) => (a.recallDueDate < b.recallDueDate ? -1 : 1));
  if (overdueItems.length > 0) {
    overdueItems.forEach((i) => usedIds.add(i.id));
    buckets.push({
      label: `Overdue (${overdueItems.length})`,
      isOverdue: true,
      items: overdueItems,
    });
  }

  // Due today (recallDueDate === today and not yet revised)
  const dueTodayItems = logs.filter(
    (l) => !l.recalled && l.recallDueDate === todayKey && !usedIds.has(l.id),
  );
  if (dueTodayItems.length > 0) {
    dueTodayItems.forEach((i) => usedIds.add(i.id));
    buckets.push({ label: "Due today", items: dueTodayItems });
  }

  // 1 day ago (with graceful fallback to most recent prior day if empty)
  const d1Key = dateDaysAgo(1);
  let d1Items = logs.filter((l) => l.date === d1Key && !usedIds.has(l.id));
  let d1Label = "From 1 day ago";
  if (d1Items.length === 0) {
    const priorDates = Array.from(
      new Set(logs.map((l) => l.date).filter((d) => d < todayKey)),
    ).sort((a, b) => (a < b ? 1 : -1));
    if (priorDates.length > 0) {
      const latestPrior = priorDates[0];
      d1Items = logs.filter(
        (l) => l.date === latestPrior && !usedIds.has(l.id),
      );
      d1Label = `Latest prior (${latestPrior})`;
    }
  }
  if (d1Items.length > 0) {
    d1Items.forEach((i) => usedIds.add(i.id));
    buckets.push({ label: d1Label, items: d1Items });
  }

  for (const days of [3, 7, 30]) {
    const key = dateDaysAgo(days);
    const items = logs.filter((l) => l.date === key && !usedIds.has(l.id));
    if (items.length > 0) {
      items.forEach((i) => usedIds.add(i.id));
      buckets.push({ label: `From ${days} days ago`, items });
    }
  }

  return buckets;
}

export interface StudyLogEntry {
  id: string;
  date: string; // YYYY-MM-DD
  minutes: number;
  note?: string;
  createdAt: string;
}

export interface StudyStatsSummary {
  todayMinutes: number;
  weekMinutes: number;
  currentStreak: number;
  longestStreak: number;
  last7Days: Array<{ date: string; label: string; minutes: number }>;
}

export function toLocalDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

export function computeStudyStats(
  logs: StudyLogEntry[],
  attempts: Attempt[],
  now = new Date(),
  readingLogs: ReadingLogEntry[] = [],
): StudyStatsSummary {
  const minutesByDate = new Map<string, number>();

  for (const log of logs) {
    minutesByDate.set(
      log.date,
      (minutesByDate.get(log.date) || 0) + (log.minutes || 0),
    );
  }

  for (const r of readingLogs) {
    if (!r.date) continue;
    minutesByDate.set(r.date, (minutesByDate.get(r.date) || 0) + 15);
  }

  for (const att of attempts) {
    const dt = att.finishedAt || att.startedAt;
    if (!dt) continue;
    const d = new Date(dt);
    if (Number.isNaN(d.getTime())) continue;
    const key = toLocalDateKey(d);
    const mins = Math.max(1, Math.round((att.durationSeconds || 0) / 60));
    minutesByDate.set(key, (minutesByDate.get(key) || 0) + mins);
  }

  const todayKey = toLocalDateKey(now);
  const todayMinutes = minutesByDate.get(todayKey) || 0;

  const last7Days: Array<{ date: string; label: string; minutes: number }> = [];
  let weekMinutes = 0;
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - offset,
    );
    const key = toLocalDateKey(d);
    const mins = minutesByDate.get(key) || 0;
    weekMinutes += mins;
    last7Days.push({
      date: key,
      label: d.toLocaleDateString("en-US", { weekday: "short" }),
      minutes: mins,
    });
  }

  // Current streak: count backwards from today (or yesterday if today is 0)
  let currentStreak = 0;
  let cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if ((minutesByDate.get(toLocalDateKey(cursor)) || 0) === 0) {
    cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  }
  while ((minutesByDate.get(toLocalDateKey(cursor)) || 0) > 0) {
    currentStreak += 1;
    cursor = new Date(
      cursor.getFullYear(),
      cursor.getMonth(),
      cursor.getDate() - 1,
    );
  }

  // Longest streak across all recorded dates
  const activeDates = Array.from(minutesByDate.entries())
    .filter(([, mins]) => mins > 0)
    .map(([date]) => date)
    .sort();
  let longestStreak = 0;
  let run = 0;
  let prevMs: number | null = null;
  for (const dateStr of activeDates) {
    const ms = new Date(`${dateStr}T00:00:00`).getTime();
    if (prevMs !== null && Math.round((ms - prevMs) / 86400000) === 1) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prevMs = ms;
  }

  return {
    todayMinutes,
    weekMinutes,
    currentStreak,
    longestStreak: Math.max(longestStreak, currentStreak),
    last7Days,
  };
}
