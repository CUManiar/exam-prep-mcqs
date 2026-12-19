import type { QuestionPaper } from "./types";

// Bound payload size and ignore late responses after a paper or account change.
export async function loadPracticePapers(
  ids: string[],
  fetchBatch: (ids: string[]) => Promise<QuestionPaper[]>,
  report: (done: number, papers: QuestionPaper[]) => void,
  cancelled: () => boolean,
) {
  const batchSize = 12;
  const full = new Map<string, QuestionPaper>();
  for (let i = 0; i < ids.length; i += batchSize) {
    if (cancelled()) return;
    const requested = ids.slice(i, i + batchSize);
    const batch = await fetchBatch(requested).catch(() => []);
    if (cancelled()) return;
    for (const paper of batch)
      if (requested.includes(paper.id)) full.set(paper.id, paper);
    const done = i + requested.length;
    // Parse only after the last response. Avoid re-indexing every prior batch.
    report(done, done === ids.length ? [...full.values()] : []);
  }
}
