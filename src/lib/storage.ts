import {
  Attempt,
  QuestionPaper,
  ActiveSessionDraft,
  SyllabusItem,
} from "./types";
import {
  INITIAL_PAPERS,
  parseAnswerKeyDetailed,
  getStandardTimeMinutes,
} from "./defaults";
import {
  parseQuestionnaireMarkdown,
  parseMarkdownHeader,
} from "./markdownPaperParser";
import { getAuthHeaders } from "./supabase";

const STORAGE_KEYS = {
  ATTEMPTS: "exam_prep_attempts_v2",
  GUEST_REVIEW_ATTEMPT: "exam_prep_guest_review_attempt_v1",
  CUSTOM_PAPERS: "exam_prep_custom_papers_v2",
  EPHEMERAL_PAPER: "exam_prep_ephemeral_paper_v1",
  ACTIVE_PAGE: "exam_prep_active_page_v1",
  SELECTED_ATTEMPT_ID: "exam_prep_selected_attempt_id_v1",
  HIDDEN_PAPERS: "exam_prep_hidden_papers_v1",
  ONLY_CUSTOM_PAPERS: "exam_prep_only_custom_papers_v1",
  CUSTOM_SYLLABUS: "exam_prep_custom_syllabus_v1",
  CUSTOM_SYLLABUS_MARKDOWN: "exam_prep_custom_syllabus_markdown_v1",
  DELETED_ATTEMPTS: "exam_prep_deleted_attempts_v1",
};

export function getDeletedAttemptIds(userId?: string | null): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const effective = userId !== undefined ? userId : activeStorageUserId;
    const raw = localStorage.getItem(
      `${STORAGE_KEYS.DELETED_ATTEMPTS}_${effective || "guest"}`,
    );
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

export function recordDeletedAttemptId(
  attemptId: string,
  userId?: string | null,
): void {
  if (typeof window === "undefined" || !attemptId) return;
  try {
    const effective = userId !== undefined ? userId : activeStorageUserId;
    const set = getDeletedAttemptIds(effective);
    set.add(attemptId);
    localStorage.setItem(
      `${STORAGE_KEYS.DELETED_ATTEMPTS}_${effective || "guest"}`,
      JSON.stringify(Array.from(set).slice(-200)),
    );
  } catch {}
}

export function getOnlyCustomPapers(userId?: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return (
      localStorage.getItem(
        `${STORAGE_KEYS.ONLY_CUSTOM_PAPERS}_${userId || "guest"}`,
      ) === "true"
    );
  } catch {
    return false;
  }
}

export function saveOnlyCustomPapers(value: boolean, userId?: string): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(
    `${STORAGE_KEYS.ONLY_CUSTOM_PAPERS}_${userId || "guest"}`,
    String(value),
  );
}

export function getCustomSyllabus(userId?: string): SyllabusItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(
      `${STORAGE_KEYS.CUSTOM_SYLLABUS}_${userId || "guest"}`,
    );
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomSyllabus(
  items: SyllabusItem[],
  userId?: string,
): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(
    `${STORAGE_KEYS.CUSTOM_SYLLABUS}_${userId || "guest"}`,
    JSON.stringify(items),
  );
}

export function getCustomSyllabusMarkdown(userId?: string): string {
  if (typeof window === "undefined") return "";
  return (
    localStorage.getItem(
      `${STORAGE_KEYS.CUSTOM_SYLLABUS_MARKDOWN}_${userId || "guest"}`,
    ) || ""
  );
}

export function saveCustomSyllabusMarkdown(
  markdown: string,
  userId?: string,
): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(
    `${STORAGE_KEYS.CUSTOM_SYLLABUS_MARKDOWN}_${userId || "guest"}`,
    markdown,
  );
}

/** Keep the latest guest result available for immediate review without adding it to history. */
export function saveGuestReviewAttempt(attempt: Attempt): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      STORAGE_KEYS.GUEST_REVIEW_ATTEMPT,
      JSON.stringify(attempt),
    );
  } catch {
    // The result remains available in the current React state when storage is unavailable.
  }
}

export function getGuestReviewAttempt(): Attempt | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.GUEST_REVIEW_ATTEMPT);
    return raw ? (JSON.parse(raw) as Attempt) : null;
  } catch {
    return null;
  }
}

export function getLocalHiddenPaperIds(userId?: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const key = `${STORAGE_KEYS.HIDDEN_PAPERS}_${userId || "guest"}`;
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveLocalHiddenPaperIds(
  hiddenIds: string[],
  userId?: string,
): void {
  if (typeof window === "undefined") return;
  try {
    const key = `${STORAGE_KEYS.HIDDEN_PAPERS}_${userId || "guest"}`;
    localStorage.setItem(key, JSON.stringify(hiddenIds));
  } catch (err) {
    console.error("Failed saving hidden papers locally:", err);
  }
}

// Retrieve saved active page & attempt ID to retain screen across page refreshes
export function getSavedActivePage(): {
  page: string | null;
  attemptId: string | null;
} {
  if (typeof window === "undefined") return { page: null, attemptId: null };
  try {
    const page =
      sessionStorage.getItem(STORAGE_KEYS.ACTIVE_PAGE) ||
      localStorage.getItem(STORAGE_KEYS.ACTIVE_PAGE);
    const attemptId =
      sessionStorage.getItem(STORAGE_KEYS.SELECTED_ATTEMPT_ID) ||
      localStorage.getItem(STORAGE_KEYS.SELECTED_ATTEMPT_ID);
    return { page, attemptId };
  } catch {
    return { page: null, attemptId: null };
  }
}

// Persist active page & selected attempt ID
export function saveActivePageState(
  page: string,
  attemptId?: string | null,
): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(STORAGE_KEYS.ACTIVE_PAGE, page);
    localStorage.setItem(STORAGE_KEYS.ACTIVE_PAGE, page);
    if (attemptId) {
      sessionStorage.setItem(STORAGE_KEYS.SELECTED_ATTEMPT_ID, attemptId);
      localStorage.setItem(STORAGE_KEYS.SELECTED_ATTEMPT_ID, attemptId);
    } else {
      sessionStorage.removeItem(STORAGE_KEYS.SELECTED_ATTEMPT_ID);
      localStorage.removeItem(STORAGE_KEYS.SELECTED_ATTEMPT_ID);
    }
  } catch (e) {
    console.error("Failed to save active page state:", e);
  }
}

// Synchronously get cached attempts from localStorage for instant UI rendering
export function getAttempts(): Attempt[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ATTEMPTS);
    if (!raw) return [];
    const list: Attempt[] = JSON.parse(raw);
    return list.filter((a) => a.mode === "mock");
  } catch {
    return [];
  }
}

// Fetch persisted attempts from server database/file and synchronize cache
export async function loadAttemptsFromServer(): Promise<Attempt[]> {
  try {
    const res = await fetch("/api/attempts", {
      headers: await getAuthHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.ok && Array.isArray(data.attempts)) {
        if (typeof window !== "undefined") {
          localStorage.setItem(
            STORAGE_KEYS.ATTEMPTS,
            JSON.stringify(data.attempts),
          );
          if (data.environment) {
            localStorage.setItem("exam_prep_environment", data.environment);
          }
        }
        return data.attempts.filter((a: Attempt) => a.mode === "mock");
      }
    }
  } catch (err) {
    console.warn("Using offline attempt cache:", err);
  }
  return getAttempts();
}

function tryWriteAttemptsCache(mockAttempts: Attempt[]): void {
  const candidates = [
    mockAttempts,
    mockAttempts.slice(0, 10),
    mockAttempts.slice(0, 5),
    mockAttempts.slice(0, 1),
  ];
  for (const slice of candidates) {
    try {
      localStorage.setItem(STORAGE_KEYS.ATTEMPTS, JSON.stringify(slice));
      return;
    } catch {
      // Quota exceeded; try a smaller recent slice
    }
  }
  try {
    localStorage.removeItem(STORAGE_KEYS.ATTEMPTS);
  } catch {}
}

// Batch-mirror authenticated attempts to localStorage without firing server writes
export function saveAttemptsBatch(attempts: Attempt[]): void {
  if (typeof window === "undefined") return;
  const mockAttempts = attempts.filter((a) => a.mode === "mock");
  tryWriteAttemptsCache(mockAttempts);
}

// Persist attempt: writes to server immediately ("Write is done, is done") + mirrors to localStorage
export function saveAttempt(attempt: Attempt): void {
  if (typeof window === "undefined") return;
  // Practice mode is not counted in History
  if (attempt.mode === "practice") {
    return;
  }

  try {
    const list = getAttempts();
    const idx = list.findIndex((a) => a.id === attempt.id);
    if (idx >= 0) {
      list[idx] = attempt;
    } else {
      list.unshift(attempt);
    }
    tryWriteAttemptsCache(list);

    // Server-side permanent write
    getAuthHeaders()
      .then((authHeaders) =>
        fetch("/api/attempts", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders },
          body: JSON.stringify(attempt),
        }),
      )
      .catch((err) => console.error("Failed to write attempt to server:", err));
  } catch (err) {
    console.error("Failed to save attempt:", err);
  }
}

// Update attempt
export function updateAttempt(
  attemptId: string,
  updater: (prev: Attempt) => Attempt,
): Attempt | null {
  if (typeof window === "undefined") return null;
  try {
    const list = getAttempts();
    const idx = list.findIndex((a) => a.id === attemptId);
    if (idx >= 0) {
      const updated = updater(list[idx]);
      list[idx] = updated;
      tryWriteAttemptsCache(list);

      // Server-side update
      getAuthHeaders()
        .then((authHeaders) =>
          fetch(`/api/attempts/${attemptId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json", ...authHeaders },
            body: JSON.stringify(updated),
          }),
        )
        .catch((err) =>
          console.error("Failed to update attempt on server:", err),
        );

      return updated;
    }
    return null;
  } catch (err) {
    console.error("Failed to update attempt:", err);
    return null;
  }
}

// Delete attempt
export function deleteAttempt(attemptId: string, userId?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    recordDeletedAttemptId(attemptId, userId);
    const list = getAttempts().filter((a) => a.id !== attemptId);
    tryWriteAttemptsCache(list);

    const guestReview = getGuestReviewAttempt();
    if (guestReview?.id === attemptId) {
      localStorage.removeItem(STORAGE_KEYS.GUEST_REVIEW_ATTEMPT);
    }

    // Server-side delete
    getAuthHeaders()
      .then((authHeaders) =>
        fetch(`/api/attempts/${attemptId}`, {
          method: "DELETE",
          headers: authHeaders,
        }),
      )
      .catch((err) =>
        console.error("Failed to delete attempt on server:", err),
      );
  } catch (err) {
    console.error("Failed to delete attempt:", err);
  }
}

const EPHEMERAL_PAPERS_MAP_KEY = "upsc_ephemeral_papers_map";

export function recentCaQuestions(): string[] {
  try {
    const papers: Record<string, QuestionPaper> = JSON.parse(
      localStorage.getItem(EPHEMERAL_PAPERS_MAP_KEY) || "{}",
    );
    return Object.values(papers)
      .reverse()
      .filter(
        (paper) =>
          paper.id.startsWith("retest-ca-") &&
          (!paper.userId || paper.userId === activeStorageUserId),
      )
      .flatMap((paper) => paper.parsedQuestions?.map((q) => q.text) ?? [])
      .slice(0, 60);
  } catch {
    return [];
  }
}

export function saveEphemeralPracticePaper(paper: QuestionPaper): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEYS.EPHEMERAL_PAPER, JSON.stringify(paper));
    const rawMap = localStorage.getItem(EPHEMERAL_PAPERS_MAP_KEY);
    const map: Record<string, QuestionPaper> = rawMap ? JSON.parse(rawMap) : {};
    map[paper.id] = paper;
    const keys = Object.keys(map);
    if (keys.length > 20) {
      for (const oldKey of keys.slice(0, keys.length - 20)) {
        delete map[oldKey];
      }
    }
    localStorage.setItem(EPHEMERAL_PAPERS_MAP_KEY, JSON.stringify(map));
  } catch (err) {
    console.warn("Failed saving ephemeral practice paper:", err);
  }
}

export function getEphemeralPracticePaper(
  paperId?: string | null,
): QuestionPaper | null {
  if (typeof window === "undefined") return null;
  try {
    if (paperId) {
      const rawMap = localStorage.getItem(EPHEMERAL_PAPERS_MAP_KEY);
      if (rawMap) {
        const map: Record<string, QuestionPaper> = JSON.parse(rawMap);
        if (map[paperId]) return map[paperId];
      }
    }
    const raw = localStorage.getItem(STORAGE_KEYS.EPHEMERAL_PAPER);
    if (!raw) return null;
    const parsed: QuestionPaper = JSON.parse(raw);
    if (!parsed || !parsed.id) return null;
    if (paperId && parsed.id !== paperId) return null;
    return parsed;
  } catch {
    return null;
  }
}

let activeStorageUserId: string | null = null;

export function setActiveStorageUserId(userId?: string | null): void {
  const next = userId || null;
  if (activeStorageUserId !== next) {
    activeStorageUserId = next;
    clearPapersCache();
  }
}

function getCustomPapersStorageKey(userId?: string | null): string {
  const effective = userId !== undefined ? userId : activeStorageUserId;
  return `${STORAGE_KEYS.CUSTOM_PAPERS}_${effective || "guest"}`;
}

// Custom Papers cache (scoped per account)
export function getCustomPapers(userId?: string | null): QuestionPaper[] {
  if (typeof window === "undefined") return [];
  try {
    const effective = userId !== undefined ? userId : activeStorageUserId;
    const raw = localStorage.getItem(getCustomPapersStorageKey(effective));
    if (!raw) return [];
    const list: QuestionPaper[] = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter((p) => {
      if (!p || !p.id || !p.label) return false;
      if (effective) {
        return !p.userId || p.userId === effective;
      }
      return !p.userId;
    });
  } catch {
    return [];
  }
}

export function saveCustomPapersBatch(
  papers: QuestionPaper[],
  userId?: string | null,
): void {
  if (typeof window === "undefined" || papers.length === 0) return;
  try {
    const effective = userId !== undefined ? userId : activeStorageUserId;
    const key = getCustomPapersStorageKey(effective);
    const list = getCustomPapers(effective);
    const byId = new Map(list.map((p) => [p.id, p]));
    for (const paper of papers) {
      byId.set(paper.id, paper);
    }
    const merged = Array.from(byId.values());
    try {
      localStorage.setItem(key, JSON.stringify(merged));
    } catch {
      const pruned = merged.filter(
        (p, i) => i === 0 || !p.id.startsWith("retest-"),
      );
      localStorage.setItem(key, JSON.stringify(pruned));
    }
  } catch (err) {
    console.error("Failed to batch save custom papers:", err);
  }
}

export function saveCustomPaper(
  paper: QuestionPaper,
  userId?: string | null,
): void {
  if (typeof window === "undefined") return;
  try {
    const effective =
      paper.userId || (userId !== undefined ? userId : activeStorageUserId);
    const key = getCustomPapersStorageKey(effective);
    const list = getCustomPapers(effective);
    const idx = list.findIndex((p) => p.id === paper.id);
    if (idx >= 0) {
      list[idx] = paper;
    } else {
      list.unshift(paper);
    }
    try {
      localStorage.setItem(key, JSON.stringify(list));
    } catch {
      // Prune older generated re-test papers if localStorage quota is full
      const pruned = list.filter(
        (p, i) => i === 0 || !p.id.startsWith("retest-"),
      );
      localStorage.setItem(key, JSON.stringify(pruned));
    }
  } catch (err) {
    console.error("Failed to save custom paper:", err);
  }
}

// Delete paper (Server + local)
export async function deletePaperFromServer(paperId: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/papers/${paperId}`, {
      method: "DELETE",
      headers: await getAuthHeaders(),
    });
    if (res.ok) {
      removeLocalCustomPaper(paperId);
      return true;
    }
  } catch (err) {
    console.error("Failed to delete paper on server:", err);
  }
  return false;
}

export function removeLocalCustomPaper(
  paperId: string,
  userId?: string | null,
): void {
  if (typeof window === "undefined") return;
  try {
    const effective = userId !== undefined ? userId : activeStorageUserId;
    const list = getCustomPapers(effective).filter((p) => p.id !== paperId);
    localStorage.setItem(
      getCustomPapersStorageKey(effective),
      JSON.stringify(list),
    );
  } catch (err) {
    console.error("Failed removing local custom paper:", err);
  }
}

function getDeletedPapersStorageKey(userId?: string | null): string {
  const effective = userId !== undefined ? userId : activeStorageUserId;
  return effective ? `upsc_deleted_papers_${effective}` : "upsc_deleted_papers";
}

export function getDeletedPaperIds(userId?: string | null): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(getDeletedPapersStorageKey(userId));
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

export function recordDeletedPaperId(
  paperId: string,
  userId?: string | null,
): void {
  if (typeof window === "undefined") return;
  try {
    const existing = getDeletedPaperIds(userId);
    existing.add(paperId);
    localStorage.setItem(
      getDeletedPapersStorageKey(userId),
      JSON.stringify(Array.from(existing).slice(-200)),
    );
  } catch {
    // Ignore storage quota errors
  }
}

// Update paper rules (Server + local)
export async function updatePaperOnServer(
  paperId: string,
  updates: Partial<QuestionPaper>,
): Promise<boolean> {
  const res = await fetch(`/api/papers/${paperId}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...(await getAuthHeaders()),
    },
    body: JSON.stringify(updates),
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    if (res.status === 403) {
      throw new Error(
        errBody.error ||
          "You don't have permission to edit this question paper.",
      );
    }
    if (res.status === 401) {
      throw new Error("Please sign in to edit question papers.");
    }
    throw new Error(
      errBody.error || `Failed to update question paper (${res.status}).`,
    );
  }
  if (typeof window !== "undefined") {
    const list = getCustomPapers();
    const idx = list.findIndex((p) => p.id === paperId);
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...updates };
      localStorage.setItem(getCustomPapersStorageKey(), JSON.stringify(list));
    }
  }
  return true;
}

// Attach answer key and/or solution to paper on server
export async function attachToPaperOnServer(
  paperId: string,
  formData: FormData,
): Promise<QuestionPaper | null> {
  try {
    const res = await fetch(`/api/papers/${paperId}/attach`, {
      method: "POST",
      headers: await getAuthHeaders(),
      body: formData,
    });
    if (res.ok) {
      const data = await res.json();
      if (data.ok && data.paper) {
        if (typeof window !== "undefined") {
          const list = getCustomPapers();
          const idx = list.findIndex((p) => p.id === paperId);
          if (idx >= 0) {
            list[idx] = data.paper;
          } else {
            list.unshift(data.paper);
          }
          localStorage.setItem(
            getCustomPapersStorageKey(data.paper.userId),
            JSON.stringify(list),
          );
        }
        return data.paper;
      }
    }
  } catch (err) {
    console.error("Failed to attach to paper on server:", err);
  }
  return null;
}

let inMemoryPapersCache: QuestionPaper[] | null = null;
let inFlightPapersPromise: Promise<QuestionPaper[]> | null = null;

export function clearPapersCache(): void {
  inMemoryPapersCache = null;
  inFlightPapersPromise = null;
}

// Fetch all papers from server filesystem + metadata store and ensure answer keys are parsed
export async function getAllPapers(
  forceRefresh = false,
  userId?: string | null,
): Promise<QuestionPaper[]> {
  if (!forceRefresh && inMemoryPapersCache && inMemoryPapersCache.length > 0) {
    return inMemoryPapersCache;
  }
  if (!forceRefresh && inFlightPapersPromise) {
    return inFlightPapersPromise;
  }

  const effectiveUserId = userId !== undefined ? userId : activeStorageUserId;

  inFlightPapersPromise = (async () => {
    let papers: QuestionPaper[] = [];

    try {
      const res = await fetch("/api/papers", {
        headers: await getAuthHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.ok && Array.isArray(data.papers)) {
          papers = data.papers;
        }
      }
    } catch (err) {
      console.warn(
        "Network issue fetching /api/papers, falling back to local cache:",
        err,
      );
    }

    if (papers.length === 0) {
      // Offline fallback
      papers = [...INITIAL_PAPERS];
    }

    // Merge local custom papers scoped strictly to the active user/guest
    const localCustom = getCustomPapers(effectiveUserId);
    for (const cp of localCustom) {
      const existingIdx = papers.findIndex((p) => p.id === cp.id);
      if (existingIdx >= 0) {
        const serverPaper = papers[existingIdx];
        papers[existingIdx] = {
          ...cp,
          ...serverPaper,
          answerKey:
            Object.keys(serverPaper.answerKey || {}).length > 0
              ? serverPaper.answerKey
              : cp.answerKey || {},
          explanations:
            Object.keys(serverPaper.explanations || {}).length > 0
              ? serverPaper.explanations
              : cp.explanations || {},
          parsedQuestions:
            serverPaper.parsedQuestions &&
            serverPaper.parsedQuestions.length > 0
              ? serverPaper.parsedQuestions
              : cp.parsedQuestions,
          markdownContent: serverPaper.markdownContent || cp.markdownContent,
          instructions:
            serverPaper.instructions && serverPaper.instructions.length > 0
              ? serverPaper.instructions
              : cp.instructions,
          correctMarks:
            serverPaper.correctMarks !== undefined &&
            serverPaper.correctMarks !== null &&
            !isNaN(Number(serverPaper.correctMarks)) &&
            Number(serverPaper.correctMarks) > 0
              ? Number(serverPaper.correctMarks)
              : cp.correctMarks !== undefined &&
                  cp.correctMarks !== null &&
                  !isNaN(Number(cp.correctMarks)) &&
                  Number(cp.correctMarks) > 0
                ? Number(cp.correctMarks)
                : 2.0,
          incorrectMarks:
            serverPaper.incorrectMarks !== undefined &&
            serverPaper.incorrectMarks !== null &&
            !isNaN(Number(serverPaper.incorrectMarks))
              ? Number(serverPaper.incorrectMarks)
              : cp.incorrectMarks !== undefined &&
                  cp.incorrectMarks !== null &&
                  !isNaN(Number(cp.incorrectMarks))
                ? Number(cp.incorrectMarks)
                : 0.667,
        };
      } else {
        papers.unshift(cp);
      }
    }

    // Dynamic resolution of timeMinutes and default paper metadata if missing
    papers.forEach((p) => {
      if (!p.timeMinutes || p.timeMinutes <= 0) {
        p.timeMinutes = getStandardTimeMinutes(p.category, p.examType);
      }
      const matchingDefault = INITIAL_PAPERS.find((init) => init.id === p.id);
      if (matchingDefault) {
        if (!p.parsedQuestions && matchingDefault.parsedQuestions) {
          p.parsedQuestions = matchingDefault.parsedQuestions;
        }
        if (!p.instructions && matchingDefault.instructions) {
          p.instructions = matchingDefault.instructions;
        }
        if (!p.markdownContent && matchingDefault.markdownContent) {
          p.markdownContent = matchingDefault.markdownContent;
        }
        if (!p.answerKey || Object.keys(p.answerKey).length === 0) {
          p.answerKey = { ...matchingDefault.answerKey };
        }
        if (!p.explanations || Object.keys(p.explanations).length === 0) {
          p.explanations = { ...(matchingDefault.explanations || {}) };
        }
      }

      // Auto-enrich any markdown paper with parsed questions & instructions
      if (p.markdownContent) {
        if (!p.parsedQuestions || p.parsedQuestions.length === 0) {
          p.parsedQuestions = parseQuestionnaireMarkdown(p.markdownContent);
        }
        if (!p.instructions || p.instructions.length === 0) {
          p.instructions = parseMarkdownHeader(p.markdownContent).instructions;
        }
      }
    });

    // Synchronously populate any missing answer keys/explanations from built-in defaults or inline answerKeyText.
    // External akUrl files are fetched lazily when an exam/review/solution actually opens that paper.
    for (const p of papers) {
      if (p.answerKey && Object.keys(p.answerKey).length > 0) {
        if (
          (!p.explanations || Object.keys(p.explanations).length === 0) &&
          p.answerKeyText
        ) {
          const detailed = parseAnswerKeyDetailed(p.answerKeyText);
          if (Object.keys(detailed.explanations).length > 0) {
            p.explanations = detailed.explanations;
          }
        }
        continue;
      }

      const matchingDefault = INITIAL_PAPERS.find((init) => init.id === p.id);
      if (
        matchingDefault &&
        Object.keys(matchingDefault.answerKey || {}).length > 0
      ) {
        p.answerKey = { ...matchingDefault.answerKey };
        if (matchingDefault.explanations) {
          p.explanations = { ...matchingDefault.explanations };
        }
        continue;
      }

      if (p.answerKeyText) {
        const detailed = parseAnswerKeyDetailed(p.answerKeyText);
        p.answerKey = detailed.answers;
        if (Object.keys(detailed.explanations).length > 0) {
          p.explanations = {
            ...(p.explanations || {}),
            ...detailed.explanations,
          };
        }
      }
    }

    if (typeof window !== "undefined") {
      try {
        if (effectiveUserId) {
          localStorage.removeItem(STORAGE_KEYS.CUSTOM_PAPERS);
        } else {
          const customs = papers.filter((p: QuestionPaper) => p.isCustom);
          localStorage.setItem(
            STORAGE_KEYS.CUSTOM_PAPERS,
            JSON.stringify(customs),
          );
        }
      } catch {
        // Ignore QuotaExceededError; inMemoryPapersCache holds all papers
      }
    }

    inMemoryPapersCache = papers;
    return papers;
  })();

  try {
    return await inFlightPapersPromise;
  } finally {
    inFlightPapersPromise = null;
  }
}

export function exportAllData(): string {
  const data = {
    version: "2.0",
    exportedAt: new Date().toISOString(),
    attempts: getAttempts(),
    customPapers: getCustomPapers(),
  };
  return JSON.stringify(data, null, 2);
}

export function importAllData(jsonStr: string): boolean {
  try {
    const parsed = JSON.parse(jsonStr);
    if (Array.isArray(parsed.attempts)) {
      const mockOnly = parsed.attempts.filter((a: any) => a.mode === "mock");
      localStorage.setItem(STORAGE_KEYS.ATTEMPTS, JSON.stringify(mockOnly));
      // Save each to server
      for (const att of mockOnly) {
        saveAttempt(att);
      }
    }
    if (Array.isArray(parsed.customPapers)) {
      localStorage.setItem(
        STORAGE_KEYS.CUSTOM_PAPERS,
        JSON.stringify(parsed.customPapers),
      );
    }
    return true;
  } catch (err) {
    console.error("Import failed:", err);
    return false;
  }
}

const DRAFT_KEY = "exam_prep_active_draft_v2";

export function saveActiveDraft(draft: ActiveSessionDraft): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch (err) {
    console.error("Failed to save draft session to localStorage:", err);
  }
}

export function getActiveDraft(): ActiveSessionDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function clearActiveDraft(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {}
}
