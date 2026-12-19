export const prelimsSyllabus =
  "https://www.upsc.gov.in/uploads/2026/05/Civil-Services-Preliminary-Examination-2026-Notice-E.pdf#page=32";

export interface CaQuestion {
  text: string;
  options: Record<string, string>;
  answer: string;
  explanation: string;
  sourceId?: number;
  evidence?: string;
  relevance?: string;
  referenceQuery?: string;
}

function fingerprint(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/^\s*(?:q(?:uestion)?\s*)?\d+[.):\s-]+/u, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function validQuestion(
  value: unknown,
  requireSource = true,
): value is CaQuestion {
  if (!value || typeof value !== "object") return false;
  const q = value as Partial<CaQuestion>;
  return (
    typeof q.text === "string" &&
    !!q.text.trim() &&
    (!requireSource ||
      (Number.isInteger(q.sourceId) &&
        typeof q.relevance === "string" &&
        !!q.relevance.trim())) &&
    typeof q.answer === "string" &&
    /^[A-D]$/i.test(q.answer.trim()) &&
    typeof q.explanation === "string" &&
    !!q.explanation.trim() &&
    !!q.options &&
    Object.keys(q.options).length === 4 &&
    ["A", "B", "C", "D"].every(
      (k) => typeof q.options?.[k] === "string" && q.options[k].trim(),
    )
  );
}

export async function collectCaQuestions(
  count: number,
  recent: string[],
  generate: (needed: number, excluded: string[]) => Promise<unknown>,
  options?: { requireSource?: boolean },
) {
  const requireSource = options?.requireSource ?? true;
  const accepted: CaQuestion[] = [];
  const seen = new Set(recent.map(fingerprint));
  for (let pass = 0; pass < 2; pass++) {
    if (accepted.length >= count) break;
    const batch = await generate(count - accepted.length, [
      ...accepted.map((q) => q.text),
      ...recent,
    ]);
    if (!Array.isArray(batch)) continue;
    for (const q of batch) {
      if (!validQuestion(q, requireSource)) continue;
      const key = fingerprint(q.text);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      accepted.push(q);
      if (accepted.length === count) return accepted;
    }
  }
  return accepted;
}
