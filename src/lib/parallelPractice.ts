import type { ActiveSessionDraft, QuestionPaper } from "./types";

const prefix = "topic-practice-local-";
const key = (user: string, id: string) =>
  "upsc:quick:" + encodeURIComponent(user) + ":" + id;
export function separatePractice(id: string) {
  return id.startsWith(prefix);
}
export function protectDraft(
  paper: QuestionPaper,
  current?: ActiveSessionDraft | null,
) {
  if (
    !current ||
    current.paperId === paper.id ||
    separatePractice(paper.id) ||
    !/^(topic-practice-|retest-srs-)/.test(paper.id)
  )
    return paper;
  const id = prefix + paper.id;
  return { ...paper, id, qpUrl: "local://" + id };
}
export function readPractice(
  user: string,
  id: string,
): ActiveSessionDraft | null {
  if (!separatePractice(id)) return null;
  try {
    const d = JSON.parse(localStorage.getItem(key(user, id)) || "null");
    return d?.paperId === id ? d : null;
  } catch {
    return null;
  }
}
export function savePractice(user: string, draft: ActiveSessionDraft) {
  if (!separatePractice(draft.paperId)) return false;
  try {
    localStorage.setItem(key(user, draft.paperId), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}
export function clearPractice(user: string, id: string) {
  if (separatePractice(id))
    try {
      localStorage.removeItem(key(user, id));
    } catch {}
}
export function savedPractice(user: string) {
  try {
    const k = key(user, prefix);
    return Object.keys(localStorage)
      .filter((s) => s.startsWith(k))
      .map((s) => readPractice(user, s.slice(key(user, "").length)))
      .filter((d): d is ActiveSessionDraft => !!d);
  } catch {
    return [];
  }
}
