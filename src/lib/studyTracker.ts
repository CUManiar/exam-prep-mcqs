import { Attempt } from "./types";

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
