import type { ParsedQuestion, QuestionPaper } from "./types";
import { hydratePaperParsedQuestions } from "./markdownPaperParser";
import { isEphemeralPracticePaper } from "./retestUtils";

export type RandomTopicCategory = "all" | "mcq" | "cloze" | "subjective";

export interface MatchedTopicQuestion {
  sourcePaperId: string;
  sourcePaperLabel: string;
  sourcePaperSubject: string;
  sourceExamType: "objective" | "subjective";
  questionFormat: "mcq" | "cloze" | "subjective";
  question: ParsedQuestion;
  correctAnswer: string;
  explanation: string;
  score: number;
  matchedTerms: string[];
}

export interface MatchedExistingPaper {
  paper: QuestionPaper;
  score: number;
  matchedQuestionsCount: number;
  matchedTerms: string[];
}

export interface RandomTopicSearchResult {
  keywords: string[];
  questions: MatchedTopicQuestion[];
  papers: MatchedExistingPaper[];
}

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "being", "by", "can",
  "did", "do", "does", "done", "for", "from", "get", "got", "had", "has",
  "have", "i", "if", "in", "into", "is", "it", "its", "just", "let", "like",
  "me", "my", "need", "now", "of", "on", "one", "or", "our", "out", "please",
  "practice", "prep", "prepare", "pull", "question", "questions", "quiz",
  "random", "read", "reattempt", "revise", "revision", "some", "study",
  "studied", "test", "tests", "that", "the", "their", "them", "these", "this",
  "to", "topic", "topics", "want", "was", "we", "were", "what", "which",
  "with", "would", "you", "your", "finished", "completed", "done", "give",
  "create", "make", "build", "show", "about", "related", "based", "from",
  "mcq", "mcqs", "cloze", "subjective", "prelims", "mains", "paper", "papers",
  "all", "any", "only", "today", "yesterday", "week",
]);

function normalizeToken(token: string): string {
  const clean = token.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (clean.length <= 3) return clean;
  if (clean.endsWith("ies") && clean.length > 5) return clean.slice(0, -3) + "y";
  if (clean.endsWith("s") && !clean.endsWith("ss") && clean.length > 4) {
    return clean.slice(0, -1);
  }
  return clean;
}

export function extractTopicKeywords(prompt: string): string[] {
  const rawTokens = prompt
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));

  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const token of rawTokens) {
    const norm = normalizeToken(token);
    if (!norm || norm.length < 3 || STOP_WORDS.has(norm) || seen.has(norm)) {
      continue;
    }
    seen.add(norm);
    keywords.push(norm);
  }
  return keywords;
}

function getQuestionFormat(
  paper: QuestionPaper,
  q: ParsedQuestion,
): "mcq" | "cloze" | "subjective" {
  if (paper.examType === "subjective") return "subjective";
  const optCount = Object.keys(q.options || {}).length;
  return optCount >= 2 ? "mcq" : "cloze";
}

function scoreTextMatch(
  keywords: string[],
  fields: {
    high: string;
    medium: string;
    low: string;
  },
): { score: number; matchedTerms: string[] } {
  let score = 0;
  const matchedTerms: string[] = [];

  for (const kw of keywords) {
    let hit = false;
    if (fields.high.includes(kw)) {
      score += 6;
      hit = true;
    }
    if (fields.medium.includes(kw)) {
      score += 3;
      hit = true;
    }
    if (fields.low.includes(kw)) {
      score += 1;
      hit = true;
    }
    if (hit) matchedTerms.push(kw);
  }

  // Bonus when multiple distinct topic keywords appear together
  if (matchedTerms.length >= 2) {
    score += matchedTerms.length * 2;
  }

  return { score, matchedTerms };
}

export function matchTopicsAcrossPapers(
  papers: QuestionPaper[],
  prompt: string,
  category: RandomTopicCategory = "all",
): RandomTopicSearchResult {
  const keywords = extractTopicKeywords(prompt);
  if (keywords.length === 0) {
    return { keywords: [], questions: [], papers: [] };
  }

  const matchedQuestions: MatchedTopicQuestion[] = [];
  const matchedPapers: MatchedExistingPaper[] = [];

  for (const paper of papers) {
    if (isEphemeralPracticePaper(paper)) continue;

    if (category === "subjective" && paper.examType !== "subjective") continue;
    if (
      (category === "mcq" || category === "cloze") &&
      paper.examType === "subjective"
    ) {
      continue;
    }

    const hydrated = hydratePaperParsedQuestions(paper) || [];
    const paperMetaText = [paper.label, paper.title, paper.subject, paper.year]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    let paperMatchedQCount = 0;
    let paperBestQScore = 0;
    const paperMatchedTermsSet = new Set<string>();

    for (const q of hydrated) {
      const qFmt = getQuestionFormat(paper, q);
      if (category !== "all" && qFmt !== category) continue;

      const high = [q.subject, q.chapter, q.topic, paper.subject]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      const medium = [q.text, paper.label, paper.title]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      const low = [
        q.explanation,
        ...Object.values(q.options || {}),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      const { score, matchedTerms } = scoreTextMatch(keywords, {
        high,
        medium,
        low,
      });
      if (score > 0) {
        paperMatchedQCount++;
        paperBestQScore = Math.max(paperBestQScore, score);
        matchedTerms.forEach((t) => paperMatchedTermsSet.add(t));
        matchedQuestions.push({
          sourcePaperId: paper.id,
          sourcePaperLabel: paper.label,
          sourcePaperSubject: paper.subject,
          sourceExamType: paper.examType,
          questionFormat: qFmt,
          question: q,
          correctAnswer:
            q.answer || paper.answerKey?.[q.questionNo] || "",
          explanation:
            q.explanation || paper.explanations?.[q.questionNo] || "",
          score,
          matchedTerms,
        });
      }
    }

    // Score existing attemptable paper (works even for PDF-only papers)
    const metaMatch = scoreTextMatch(keywords, {
      high: paperMetaText,
      medium: paper.markdownContent ? "" : paper.label.toLowerCase(),
      low: "",
    });
    metaMatch.matchedTerms.forEach((t) => paperMatchedTermsSet.add(t));

    const totalPaperScore =
      metaMatch.score + paperBestQScore + Math.min(paperMatchedQCount, 12);

    if (totalPaperScore > 0 && (paperMatchedQCount > 0 || metaMatch.score > 0)) {
      matchedPapers.push({
        paper,
        score: totalPaperScore,
        matchedQuestionsCount: paperMatchedQCount,
        matchedTerms: Array.from(paperMatchedTermsSet),
      });
    }
  }

  matchedQuestions.sort((a, b) => b.score - a.score);
  matchedPapers.sort((a, b) => b.score - a.score);

  return {
    keywords,
    questions: matchedQuestions,
    papers: matchedPapers.slice(0, 8),
  };
}

/**
 * Builds an ephemeral, non-persistent QuestionPaper from matched questions.
 * Never touches original papers and never adds duplicates to the Papers repository.
 */
export function buildEphemeralRandomTopicPaper(
  selected: MatchedTopicQuestion[],
  prompt: string,
  category: RandomTopicCategory,
): QuestionPaper {
  const count = selected.length;
  const isAllSubjective = selected.every((s) => s.sourceExamType === "subjective");
  const first = selected[0];
  const answerKey: Record<number, string> = {};
  const explanations: Record<number, string> = {};
  const parsedQuestions: ParsedQuestion[] = [];

  const shortPrompt = prompt.trim().replace(/\s+/g, " ").slice(0, 48);
  const tag =
    category === "all"
      ? "Mixed"
      : category === "mcq"
        ? "MCQ"
        : category === "cloze"
          ? "Cloze"
          : "Subjective";

  selected.forEach((item, idx) => {
    const newQNo = idx + 1;
    if (item.correctAnswer) {
      answerKey[newQNo] = item.correctAnswer;
    }
    if (item.explanation) {
      explanations[newQNo] = item.explanation;
    }
    parsedQuestions.push({
      ...item.question,
      questionNo: newQNo,
      answer: item.correctAnswer || item.question.answer,
      explanation: item.explanation || item.question.explanation,
      subject: item.question.subject || item.sourcePaperSubject,
      topic: item.question.topic
        ? `${item.question.topic} (${item.sourcePaperLabel})`
        : item.sourcePaperLabel,
    });
  });

  const correctMarks = isAllSubjective ? 0 : 2;
  const incorrectMarks = isAllSubjective ? 0 : 0.667;
  const totalMarks = isAllSubjective
    ? parsedQuestions.reduce((sum, q) => sum + (Number(q.maxMarks) || 10), 0)
    : count * correctMarks;
  const timeMinutes = Math.max(
    5,
    Math.ceil(count * (isAllSubjective ? 7.5 : 1.2)),
  );
  const paperId = `topic-practice-random-${Date.now().toString(36)}`;

  return {
    id: paperId,
    year: new Date().getFullYear().toString(),
    category: isAllSubjective ? "mains" : "prelims",
    examType: isAllSubjective ? "subjective" : "objective",
    subject: first?.sourcePaperSubject || "Mixed",
    label: `[Topic] Random ${tag}: ${shortPrompt}${prompt.trim().length > 48 ? "…" : ""}`,
    title: `Random Revision (${tag}) • ${shortPrompt}`,
    totalQuestions: count,
    totalMarks: Math.round(totalMarks * 10) / 10,
    correctMarks,
    incorrectMarks,
    timeMinutes,
    qpUrl: `local://${paperId}`,
    answerKey,
    explanations,
    parsedQuestions,
    instructions: [
      `Temporary revision set pulled from ${new Set(selected.map((s) => s.sourcePaperId)).size} existing paper(s).`,
      "Original papers and history are never modified or duplicated.",
      "You can shuffle questions and options before clicking Begin.",
    ],
    isCustom: true,
  };
}
