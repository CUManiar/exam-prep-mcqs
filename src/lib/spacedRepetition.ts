import { Attempt, ParsedQuestion, QuestionPaper } from "./types";
import { parseQuestionnaireMarkdown } from "./markdownPaperParser";

export interface SrsCardState {
  key: string; // `${paperId}::${questionNo}`
  intervalDays: number;
  repetitions: number;
  easeFactor: number;
  nextReviewAt: string; // ISO date YYYY-MM-DD
  lastReviewedAt?: string;
}

export interface DueSrsItem {
  note?: string;
  key: string;
  paperId: string;
  paperLabel: string;
  wrongCount: number;
  question: ParsedQuestion;
  correctAnswer?: string;
  explanation?: string;
  previousSelected: string | null;
  state: SrsCardState;
  daysOverdue: number;
}

export type SrsQuality = "again" | "hard" | "good" | "easy";

function getStorageKey(userId?: string | null): string {
  return userId ? `upsc_srs_cards_${userId}` : "upsc_srs_cards";
}

function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

function addDays(base: Date, days: number): string {
  const next = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + days,
  );
  return toDateStr(next);
}

export function loadSrsStates(
  userId?: string | null,
): Record<string, SrsCardState> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveSrsStates(
  states: Record<string, SrsCardState>,
  userId?: string | null,
): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(getStorageKey(userId), JSON.stringify(states));
  } catch {
    // Ignore storage quota errors
  }
}

export function recordSrsGrade(
  key: string,
  quality: SrsQuality,
  userId?: string | null,
): SrsCardState {
  const states = loadSrsStates(userId);
  const existing = states[key] || {
    key,
    intervalDays: 1,
    repetitions: 0,
    easeFactor: 2.5,
    nextReviewAt: toDateStr(new Date()),
  };

  let { intervalDays, repetitions, easeFactor } = existing;
  if (quality === "again") {
    repetitions = 0;
    intervalDays = 1;
    easeFactor = Math.max(1.3, easeFactor - 0.2);
  } else if (quality === "hard") {
    repetitions += 1;
    intervalDays = Math.max(2, Math.round(intervalDays * 1.2));
    easeFactor = Math.max(1.3, easeFactor - 0.1);
  } else if (quality === "good") {
    repetitions += 1;
    intervalDays =
      repetitions === 1
        ? 3
        : repetitions === 2
          ? 7
          : Math.round(intervalDays * easeFactor);
  } else {
    repetitions += 1;
    intervalDays =
      repetitions === 1 ? 5 : Math.round(intervalDays * (easeFactor + 0.15));
    easeFactor = Math.min(3.0, easeFactor + 0.1);
  }

  const now = new Date();
  const updated: SrsCardState = {
    key,
    intervalDays,
    repetitions,
    easeFactor,
    nextReviewAt: addDays(now, intervalDays),
    lastReviewedAt: toDateStr(now),
  };

  states[key] = updated;
  saveSrsStates(states, userId);
  return updated;
}

export function getSrsQueue(
  attempts: Attempt[],
  papers: QuestionPaper[],
  userId?: string | null,
  now = new Date(),
): {
  allItems: DueSrsItem[];
  due: DueSrsItem[];
  upcomingCount: number;
  unavailableCount: number;
} {
  const paperMap = new Map(papers.map((p) => [p.id, p]));
  const storedStates = loadSrsStates(userId);
  const todayStr = toDateStr(now);
  const todayMs = new Date(`${todayStr}T00:00:00`).getTime();

  // Latest wrong answer per (paperId, questionNo)
  const unavailable = new Set<string>();
  const wrongAttempts = new Map<string, Set<string>>();
  const wrongMap = new Map<string, DueSrsItem>();
  const sortedAttempts = [...attempts]
    .filter((a) => a.examType === "objective" && a.finishedAt)
    .sort(
      (a, b) =>
        new Date(b.finishedAt || b.startedAt).getTime() -
        new Date(a.finishedAt || a.startedAt).getTime(),
    );

  for (const att of sortedAttempts) {
    const paper = paperMap.get(att.paperId);
    const parsedList =
      paper?.parsedQuestions && paper.parsedQuestions.length > 0
        ? paper.parsedQuestions
        : paper?.markdownContent
          ? parseQuestionnaireMarkdown(paper.markdownContent)
          : [];

    for (const [qNoStr, ans] of Object.entries(att.answers || {})) {
      const qNo = Number(qNoStr);
      if (!ans || ans.isCorrect !== false) continue;
      const key = `${att.paperId}::${qNo}`;
      const ids = wrongAttempts.get(key) ?? new Set<string>();
      ids.add(att.id);
      wrongAttempts.set(key, ids);
      const existing = wrongMap.get(key);
      if (existing) {
        existing.wrongCount = ids.size;
        continue;
      }

      const parsedQ = parsedList.find((q) => q.questionNo === qNo);
      const text = [parsedQ?.text, ans.questionText]
        .map((value) => value?.trim())
        .find(
          (value) =>
            value &&
            value !== att.paperLabel &&
            !/^Question \d+ · .*\(Open paper\/solution to recall\)$/i.test(
              value,
            ),
        );
      const options = Object.keys(parsedQ?.options ?? {}).length
        ? parsedQ?.options
        : ans.options;
      if (
        !text ||
        (!Object.keys(options ?? {}).length &&
          /^[A-D]$/i.test(ans.selected?.trim() ?? ""))
      ) {
        unavailable.add(key);
        continue;
      }
      unavailable.delete(key);
      const question: ParsedQuestion = {
        ...parsedQ,
        subject: parsedQ?.subject || ans.subject || paper?.subject,
        chapter: parsedQ?.chapter || ans.chapter,
        topic: parsedQ?.topic || ans.topic,
        citation: parsedQ?.citation || ans.citation,
        questionNo: qNo,
        text,
        options: options ?? {},
        answer: ans.correctAnswer || paper?.answerKey?.[qNo] || parsedQ?.answer,
        explanation:
          ans.explanation || paper?.explanations?.[qNo] || parsedQ?.explanation,
      };

      const attemptDate = new Date(att.finishedAt || att.startedAt);
      const defaultNext = addDays(attemptDate, 1);
      const state: SrsCardState = storedStates[key] || {
        key,
        intervalDays: 1,
        repetitions: 0,
        easeFactor: 2.5,
        nextReviewAt: defaultNext,
      };

      const nextMs = new Date(`${state.nextReviewAt}T00:00:00`).getTime();
      const daysOverdue = Math.round((todayMs - nextMs) / 86400000);

      wrongMap.set(key, {
        note: ans.note,
        key,
        paperId: att.paperId,
        paperLabel:
          att.paperLabel?.trim() || paper?.title || paper?.label || att.paperId,
        wrongCount: ids.size,
        question,
        correctAnswer: question.answer,
        explanation: question.explanation,
        previousSelected: ans.selected,
        state,
        daysOverdue,
      });
    }
  }

  const allItems = Array.from(wrongMap.values());
  const due = allItems
    .filter((item) => item.daysOverdue >= 0)
    .sort((a, b) => b.daysOverdue - a.daysOverdue);
  const upcomingCount = allItems.length - due.length;

  return { allItems, due, upcomingCount, unavailableCount: unavailable.size };
}
