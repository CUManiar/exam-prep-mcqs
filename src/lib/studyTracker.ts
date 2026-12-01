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

function getReadingStorageKey(userId?: string | null): string {
  return userId ? `upsc_reading_logs_${userId}` : "upsc_reading_logs";
}

export function loadReadingLogs(userId?: string | null): ReadingLogEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(getReadingStorageKey(userId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveReadingLogs(
  logs: ReadingLogEntry[],
  userId?: string | null,
): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      getReadingStorageKey(userId),
      JSON.stringify(logs.slice(0, 300)),
    );
  } catch {
    // Ignore storage quota errors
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
  "notes",
  "indian",
  "india",
]);

export function matchReadingToSyllabus(
  text: string,
  syllabusItems: SyllabusItem[],
): string[] {
  const clean = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  if (clean.length === 0) return [];

  const scored: Array<{ title: string; score: number }> = [];
  const seen = new Set<string>();

  for (const item of syllabusItems) {
    const title = item.title?.trim();
    if (!title || seen.has(title.toLowerCase())) continue;
    const titleLower = title.toLowerCase();
    let score = 0;
    for (const token of clean) {
      if (titleLower.includes(token)) score += 1;
    }
    if (score > 0) {
      seen.add(titleLower);
      scored.push({ title, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 5).map((s) => s.title);
}

export function addReadingLog(
  params: {
    whatRead: string;
    recallNote?: string;
    matchedTopics: string[];
    recallInDays: number;
    pinToMistakes: boolean;
  },
  userId?: string | null,
): ReadingLogEntry[] {
  const existing = loadReadingLogs(userId);
  const now = new Date();
  const due = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + Math.max(1, params.recallInDays),
  );
  const entry: ReadingLogEntry = {
    id: `read_${Date.now()}`,
    date: toLocalDateKey(now),
    whatRead: params.whatRead.trim(),
    recallNote: params.recallNote?.trim() || undefined,
    matchedTopics: params.matchedTopics,
    recallDueDate: toLocalDateKey(due),
    recalled: false,
    pinToMistakes: params.pinToMistakes,
    createdAt: now.toISOString(),
  };
  const updated = [entry, ...existing];
  saveReadingLogs(updated, userId);
  return updated;
}

export function toggleReadingRecalled(
  id: string,
  userId?: string | null,
): ReadingLogEntry[] {
  const updated = loadReadingLogs(userId).map((item) =>
    item.id === id ? { ...item, recalled: !item.recalled } : item,
  );
  saveReadingLogs(updated, userId);
  return updated;
}

export function toggleReadingPinToMistakes(
  id: string,
  userId?: string | null,
): ReadingLogEntry[] {
  const updated = loadReadingLogs(userId).map((item) =>
    item.id === id ? { ...item, pinToMistakes: !item.pinToMistakes } : item,
  );
  saveReadingLogs(updated, userId);
  return updated;
}

export interface RevisionBucket {
  label: string;
  items: ReadingLogEntry[];
}

/**
 * Generates a calm 1, 3, 7, 30 day revision list from reading logs.
 * If 1-day-ago has no entries, falls back to the most recent prior day's entries.
 */
export function getRevisionBuckets(
  logs: ReadingLogEntry[],
  now = new Date(),
): RevisionBucket[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dateDaysAgo = (days: number) =>
    toLocalDateKey(
      new Date(today.getFullYear(), today.getMonth(), today.getDate() - days),
    );

  const buckets: RevisionBucket[] = [];
  const usedIds = new Set<string>();

  // 1 day ago (with graceful fallback to most recent prior day if empty)
  const d1Key = dateDaysAgo(1);
  let d1Items = logs.filter((l) => l.date === d1Key);
  let d1Label = "From 1 day ago";
  if (d1Items.length === 0) {
    const todayKey = toLocalDateKey(today);
    const priorDates = Array.from(
      new Set(logs.map((l) => l.date).filter((d) => d < todayKey)),
    ).sort((a, b) => (a < b ? 1 : -1));
    if (priorDates.length > 0) {
      const latestPrior = priorDates[0];
      d1Items = logs.filter((l) => l.date === latestPrior);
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

function getStorageKey(userId?: string | null): string {
  return userId ? `upsc_study_logs_${userId}` : "upsc_study_logs";
}

export function toLocalDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

export function loadStudyLogs(userId?: string | null): StudyLogEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function addStudyLog(
  minutes: number,
  note?: string,
  userId?: string | null,
): StudyLogEntry[] {
  const existing = loadStudyLogs(userId);
  const now = new Date();
  const entry: StudyLogEntry = {
    id: `study_${Date.now()}`,
    date: toLocalDateKey(now),
    minutes: Math.max(1, Math.round(minutes)),
    note: note?.trim() || undefined,
    createdAt: now.toISOString(),
  };
  const updated = [entry, ...existing].slice(0, 500);
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(getStorageKey(userId), JSON.stringify(updated));
    } catch {
      // Ignore quota errors
    }
  }
  return updated;
}

export function computeStudyStats(
  logs: StudyLogEntry[],
  attempts: Attempt[],
  now = new Date(),
): StudyStatsSummary {
  const minutesByDate = new Map<string, number>();

  for (const log of logs) {
    minutesByDate.set(
      log.date,
      (minutesByDate.get(log.date) || 0) + (log.minutes || 0),
    );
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
