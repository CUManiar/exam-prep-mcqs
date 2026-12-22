import type { MatchingItem, ParsedQuestion } from "./types";

/**
 * Parsed header from the optional exam info block.
 */
export interface ParsedMarkdownHeader {
  exam?: string;
  subject?: string;
  totalQuestions?: number;
  totalMarks?: number;
  positiveMarks?: number;
  time?: string;
  negativeMarking?: string;
  instructions?: string[];
  rawLines?: string[];
  cutoffEnabled?: boolean;
  cutoffType?: "percentage" | "marks";
  cutoffValue?: number;
  subjectiveScope?: "full" | "sectional" | "unit";
  includeInSubjectiveDashboard?: boolean;
  questionMarksSchedule?: Record<number, number>;
}

const OPTION_REGEX =
  /^\s*(?:(?:\*\*|__)\s*)?(?:\(([a-dA-D])\)|([a-dA-D])[\.\)])(?:(?:\*\*|__)\s*)?\s+(.*)$/;
const MATCHING_HEADER_REGEX =
  /^\s*List-I\s*(?:\(([^)]+)\))?\s*:\s*List-II\s*(?:\(([^)]+)\))?\s*$/i;
const MATCHING_ROW_REGEX =
  /^\s*([A-D])\s*[\.\)]\s*(.*?)\s*:\s*(\d+)\s*[\.\)]\s*(.*?)\s*$/i;
const SEPARATOR_REGEX = /^\s*-{3,}\s*$/;

/** Remove the small subset of Markdown syntax supported by the paper preview. */
export function stripMarkdownFormatting(value: string): string {
  return value
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(`+)(.*?)\1/g, "$2")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(^|\s)(\*|_)([^\n]+?)\2(?=\s|$)/g, "$1$3")
    .trim();
}

interface QuestionMarker {
  questionNo: number;
  text: string;
  explicit: boolean;
  inlineMarks?: number;
}

/**
 * Recognises Markdown question headings such as `**1.**`, `Question 1:`,
 * `Q1.`, `Q1 (1 mark):` and plain `1.` markers. Plain numbered lines are only used as
 * boundaries after a question's options have started, so numbered statements
 * inside a question remain part of the prompt.
 */
function parseQuestionMarker(line: string): QuestionMarker | null {
  const withoutHeading = line.replace(/^\s*#{1,6}\s*/, "");
  const match = withoutHeading.match(
    /^\s*(?:(?:\*\*|__)\s*)?(?:(?:question|q)\s*)?(\d+)(?:\s*([\(\[][^\]\)]*(?:marks?|m|pts?|points?)[^\]\)]*[\)\]]))?\s*[\.\):](?:(?:\*\*|__)\s*)?(.*)$/i,
  );
  if (!match) return null;

  const questionNo = parseInt(match[1], 10);
  if (!Number.isInteger(questionNo) || questionNo <= 0 || questionNo > 500) {
    return null;
  }

  const inlineMarks = match[2] ? extractQuestionMaxMarks(match[2]) : undefined;

  const explicit =
    /^\s*(?:#{1,6}\s*)?(?:(?:\*\*|__)\s*)?(?:(?:question|q)\s*)?\d+(?:\s*[\(\[][^\]\)]*(?:marks?|m|pts?|points?)[^\]\)]*[\)\]])?\s*[\.\):]/i.test(
      line,
    ) &&
    (/^\s*(?:#{1,6}\s*)?(?:\*\*|__)/.test(line) ||
      /^\s*(?:#{1,6}\s*)?(?:question|q)\s*/i.test(line));

  return {
    questionNo,
    text: match[3].trim(),
    explicit,
    ...(inlineMarks !== undefined ? { inlineMarks } : {}),
  };
}

function firstSeparatorIndex(markdown: string): number {
  let offset = 0;
  for (const line of markdown.split("\n")) {
    if (SEPARATOR_REGEX.test(line)) return offset;
    offset += line.length + 1;
  }
  return -1;
}

function firstExplicitQuestionIndex(markdown: string): number {
  let offset = 0;
  for (const line of markdown.split("\n")) {
    const marker = parseQuestionMarker(line);
    if (marker?.explicit) return offset;
    offset += line.length + 1;
  }
  return -1;
}

export function cleanHeaderValue(value: string): string {
  return stripMarkdownFormatting(value)
    .replace(/[\u2212]/g, "-")
    .trim();
}

/**
 * Normalizes comma-separated previously asked years (e.g. "2017, 2021, 2024").
 */
export function cleanPreviousYears(val: string): string {
  if (!val) return "";
  const cleaned = stripMarkdownFormatting(val.replace(/<[^>]+>/g, " "))
    .replace(/[\u2212]/g, "-")
    .trim();
  const currentYear = new Date().getFullYear();
  // Real PYQs span from 1979 up through the current exam year
  const maxPYQYear = currentYear;
  const matches = cleaned.match(/\b(19[789]\d|20[0-2]\d)\b/g) || [];
  const validYears = Array.from(
    new Set(
      matches.filter((y) => {
        const num = parseInt(y, 10);
        return num >= 1979 && num <= maxPYQYear;
      }),
    ),
  );
  return validYears.join(", ");
}

/**
 * Extracts explicit PYQ year(s) from an explanation HTML/markdown string without
 * misclassifying historical dates or court-case years (e.g. "(1996)") as PYQs.
 */
export function extractExplicitPyqFromExplanation(explanation: string): string {
  if (!explanation) return "";
  const plain = explanation.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const pyqFieldMatch = plain.match(
    /\b(?:UPSC\s+)?(?:PYQ|Previously\s*Asked|Previous\s*Years?)\s*[:\-–]\s*([^.|;]{1,80})/i,
  );
  if (pyqFieldMatch?.[1]) {
    if (/\b(?:not\s+a\s+pyq|none|n\/a|no)\b/i.test(pyqFieldMatch[1])) {
      return "";
    }
    const cleaned = cleanPreviousYears(pyqFieldMatch[1]);
    if (cleaned) return cleaned;
  }
  return "";
}

/**
 * Extracts UPSC/CSE/Prelims PYQ years from question text, tags, or explanations.
 * Supports: [PYQ: 2020], [Year: 2017, 2021], (UPSC 2021), (UPSC CSE 2019),
 * (2021 UPSC), Asked in 2020, HTML `<b>PYQ:</b> 2001`, or trailing (2021) / [2019].
 */
export function extractPyqYearsFromText(text: string): string {
  if (!text) return "";
  const normalized = text.replace(/<[^>]+>/g, " ");

  // 0. Explicit labeled field (e.g. "<b>PYQ:</b> 2001, as is" or "PYQ: UPSC 2012")
  const explicit = extractExplicitPyqFromExplanation(text);
  if (explicit) return explicit;

  // 1. Explicit bracket tags: [Year: 2017, 2021], [PYQ: 2020], [Previously Asked: 2019]
  const bracketTagMatch = normalized.match(
    /\[\s*(?:(?:UPSC\s+)?PYQ|Previously\s*Asked|Previous\s*Years?|Years?|Repeated)\s*[:\-–]?\s*([^\]]+)\]/i,
  );
  if (bracketTagMatch?.[1]) {
    const cleaned = cleanPreviousYears(bracketTagMatch[1]);
    if (cleaned) return cleaned;
  }

  // 2. Explicit paren tags: (UPSC 2021), (UPSC CSE 2019, 2020), (PYQ: 2018), (CSE 2022)
  const parenTagMatch = normalized.match(
    /\(\s*(?:UPSC(?:\s*CSE)?|CSE|Prelims|PYQ|Previously\s*Asked|Asked\s*in)\s*[:\-–]?\s*([^)]+)\)/i,
  );
  if (parenTagMatch?.[1]) {
    const cleaned = cleanPreviousYears(parenTagMatch[1]);
    if (cleaned) return cleaned;
  }

  // 3. Inline keyword before years: UPSC CSE 2018, PYQ 2019, Asked in 2021
  const inlineBeforeMatch = normalized.match(
    /(?:\b(?:UPSC(?:\s*CSE)?|CSE|PYQ|Asked\s+in)\s*[:\-–]?\s*)((?:19[789]\d|20[0-2]\d)(?:\s*(?:,|\/|&|\band\b)\s*(?:19[789]\d|20[0-2]\d))*)/i,
  );
  if (inlineBeforeMatch?.[1]) {
    const cleaned = cleanPreviousYears(inlineBeforeMatch[1]);
    if (cleaned) return cleaned;
  }

  // 4. Year before keyword: 2021 UPSC, 2020 Prelims, 2019 CSE, 2018 PYQ
  const inlineAfterMatch = normalized.match(
    /((?:19[789]\d|20[0-2]\d)(?:\s*(?:,|\/|&|\band\b)\s*(?:19[789]\d|20[0-2]\d))*)\s*(?:UPSC(?:\s*CSE)?|CSE|Prelims|PYQ)\b/i,
  );
  if (inlineAfterMatch?.[1]) {
    const cleaned = cleanPreviousYears(inlineAfterMatch[1]);
    if (cleaned) return cleaned;
  }

  // 5. Trailing standalone parenthesized/bracketed year(s) at the end of the text: e.g. "...correct? (2021)" or "[2019, 2021]"
  const trailingYearMatch = normalized
    .trim()
    .match(
      /[\[(]\s*((?:19[789]\d|20[0-2]\d)(?:\s*(?:,|\/|&|\band\b)\s*(?:19[789]\d|20[0-2]\d))*)\s*[\])]\s*[.?!]?\s*$/,
    );
  if (trailingYearMatch?.[1]) {
    const cleaned = cleanPreviousYears(trailingYearMatch[1]);
    if (cleaned) return cleaned;
  }

  return "";
}

/**
 * Parses a hierarchical topic string like "History > Modern India > 1857 Revolt"
 * or "Modern India / 1857 Revolt".
 */
export function parseTopicHierarchy(rawTopic: string): {
  subject?: string;
  chapter?: string;
  topic?: string;
} {
  const parts = rawTopic
    .split(/\s*(?:>|\/)\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 3) {
    return {
      subject: parts[0],
      chapter: parts[1],
      topic: parts.slice(2).join(" > "),
    };
  } else if (parts.length === 2) {
    return {
      chapter: parts[0],
      topic: parts[1],
    };
  } else if (parts.length === 1) {
    return {
      topic: parts[0],
    };
  }
  return {};
}

/**
 * Extracts a target word limit from a question prompt or instructions block.
 * Recognizes explicit limits (e.g. "150 words", "word limit: 250") as well as
 * standard UPSC Mains marks conventions (10 Marks -> 150 words, 15/20 Marks -> 250 words).
 */
export function extractWordLimit(prompt: string): number | undefined {
  if (!prompt) return undefined;
  const explicitWordMatch =
    prompt.match(/\b(\d{1,4})\s*words?\b/i) ||
    prompt.match(/\bword\s*limit\s*[:=]?\s*(\d{1,4})\b/i);
  if (explicitWordMatch) {
    const limit = parseInt(explicitWordMatch[1], 10);
    if (limit >= 1 && limit <= 5000) return limit;
  }

  const marksMatch = prompt.match(/\b(10|15|20)\s*marks?\b/i);
  if (marksMatch) {
    const marks = parseInt(marksMatch[1], 10);
    if (marks === 10) return 150;
    if (marks === 15 || marks === 20) return 250;
  }

  return undefined;
}

/**
 * Extracts per-question maximum marks declared by a paper setter in tags,
 * parenthetical markers, or trailing marks annotations (e.g. "[2 marks]", "(1m)",
 * "Marks: 5", "(10 Marks, 150 Words)", "— 2.5 marks").
 */
export function extractQuestionMaxMarks(prompt: string): number | undefined {
  if (!prompt) return undefined;

  const parseNum = (raw?: string): number | undefined => {
    if (!raw) return undefined;
    const val = parseFloat(raw);
    if (!Number.isFinite(val) || val <= 0 || val > 250) return undefined;
    return Math.round(val * 100) / 100;
  };

  const explicitKv = prompt.match(
    /\b(?:max(?:imum)?\s*marks?|marks?)\s*[:=]\s*(\d+(?:\.\d+)?)\b/i,
  );
  if (explicitKv) return parseNum(explicitKv[1]);

  const bracketed = prompt.match(
    /[\[(][^\]\)]*?\b(\d+(?:\.\d+)?)\s*(?:marks?|pts?|points?|m)\b[^\]\)]*[\])]/i,
  );
  if (bracketed) return parseNum(bracketed[1]);

  const trailingMarks = prompt.match(
    /(?:^|[—\-|:]|\s)(\d+(?:\.\d+)?)\s*(?:marks?|pts?|points?|M)\b\.?\s*$/im,
  );
  if (trailingMarks) return parseNum(trailingMarks[1]);

  return undefined;
}

function extractSectionHeadingMarks(rawBlock: string): number | undefined {
  const trimmed = stripMarkdownFormatting(rawBlock).trim();
  if (!trimmed) return undefined;
  if (
    !/^(?:#{1,6}\s*)?(?:section|part|group|module|unit|category|type)\b/i.test(
      trimmed,
    ) &&
    !/^#{1,6}\s*/.test(rawBlock.trim())
  ) {
    return undefined;
  }
  const match = trimmed.match(
    /\b(\d+(?:\.\d+)?)\s*(?:marks?|pts?|points?|m)\b(?:\s*(?:each|per\s*question|questions?|apiece))?/i,
  );
  if (!match) return undefined;
  const val = parseFloat(match[1]);
  if (!Number.isFinite(val) || val <= 0 || val > 250) return undefined;
  return Math.round(val * 100) / 100;
}

/**
 * Parses question-range marks schedules such as:
 * "Q1-7: 1, Q8-11: 2, Q12-14: 5, Q15: 10, Q16: 20"
 * or "1–7 (1 mark), 8–11 (2 marks), 15: 10M".
 */
export function parseQuestionMarksSchedule(
  raw: string,
): Record<number, number> {
  const schedule: Record<number, number> = {};
  if (!raw) return schedule;

  const normalized = stripMarkdownFormatting(raw).replace(
    /[\u2013\u2014\u2212]/g,
    "-",
  );
  const entryRegex =
    /(?:Q(?:uestion)?s?\.?\s*)?(\d{1,3})(?:\s*(?:-|to)\s*(?:Q(?:uestion)?\.?\s*)?(\d{1,3}))?\s*(?:carry|carries|are|=|:|\()\s*(\d+(?:\.\d+)?)\s*(?:marks?|m|pts?)?\)?/gi;

  for (const match of normalized.matchAll(entryRegex)) {
    const start = parseInt(match[1], 10);
    const end = match[2] ? parseInt(match[2], 10) : start;
    const val = parseFloat(match[3]);
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start <= 0 ||
      end < start ||
      end - start > 250 ||
      !Number.isFinite(val) ||
      val <= 0 ||
      val > 250
    ) {
      continue;
    }
    const cleanMarks = Math.round(val * 100) / 100;
    for (let q = start; q <= end; q++) {
      schedule[q] = cleanMarks;
    }
  }

  return schedule;
}

/**
 * Determines whether a paper's subject designates a dedicated single subject
 * (e.g., "Polity", "Economy", "Geography", "History", "Environment & Ecology")
 * rather than a mixed test, revision quiz, or generic paper.
 * If true, mix-up of questions is not allowed: all questions inherit this subject.
 */
export function isSpecificSingleSubject(subject?: string): boolean {
  if (!subject) return false;
  const s = subject.trim().toLowerCase();

  // Mixed or revision quiz indicators
  if (
    s === "mixed" ||
    s === "revision" ||
    s.startsWith("revision") ||
    s.startsWith("daily") ||
    s.includes("daily quiz") ||
    s.includes("revision quiz") ||
    s.includes("mixed revision") ||
    s.includes("mixed mock") ||
    s === "general" ||
    s === "general studies" ||
    s === "gs" ||
    s === "gs i" ||
    s === "gs-i" ||
    s === "gs 1" ||
    s === "gs ii" ||
    s === "gs-ii" ||
    s === "gs 2" ||
    s === "mock" ||
    s.includes(",") ||
    s.includes(";")
  ) {
    return false;
  }

  return true;
}

function parseHeaderKeyValue(
  key: string,
  rawValue: string,
  result: ParsedMarkdownHeader,
) {
  const normalizedKey = key.trim().toUpperCase().replace(/\s+/g, "_");
  const value = cleanHeaderValue(rawValue);
  if (!value) return;

  switch (normalizedKey) {
    case "EXAM":
    case "TITLE":
      result.exam = value;
      break;
    case "SUBJECT":
      result.subject = value;
      break;
    case "TOTAL_QUESTIONS":
    case "QUESTIONS":
      result.totalQuestions = parseInt(value, 10) || undefined;
      break;
    case "TOTAL_MARKS":
      result.totalMarks = parseFloat(value) || undefined;
      break;
    case "MARKS": {
      const parsedSchedule = parseQuestionMarksSchedule(value);
      if (Object.keys(parsedSchedule).length > 0) {
        result.questionMarksSchedule = {
          ...(result.questionMarksSchedule || {}),
          ...parsedSchedule,
        };
      } else {
        result.totalMarks = parseFloat(value) || undefined;
      }
      break;
    }
    case "QUESTION_MARKS":
    case "MARKS_DISTRIBUTION":
    case "MARKS_BREAKDOWN": {
      const parsedSchedule = parseQuestionMarksSchedule(value);
      if (Object.keys(parsedSchedule).length > 0) {
        result.questionMarksSchedule = {
          ...(result.questionMarksSchedule || {}),
          ...parsedSchedule,
        };
      }
      break;
    }
    case "TIME":
    case "DURATION":
    case "TIME_LIMIT":
      result.time = value;
      break;
    case "NEGATIVE_MARKING":
    case "NEGATIVE":
    case "PENALTY":
      result.negativeMarking = value;
      break;
    case "POSITIVE_MARKS":
    case "POSITIVE":
    case "CORRECT_MARKS":
    case "CORRECT":
    case "MARKS_PER_QUESTION":
      result.positiveMarks = parseFloat(value) || undefined;
      break;
    case "CUTOFF":
    case "CUT_OFF":
    case "QUALIFYING_MARKS":
    case "QUALIFYING_SCORE":
    case "QUALIFYING":
    case "PASSING_MARKS": {
      const isPercent = value.includes("%");
      const numMatch = value.match(/[\d.]+/);
      if (numMatch) {
        const val = parseFloat(numMatch[0]);
        if (!isNaN(val) && val > 0) {
          result.cutoffEnabled = true;
          result.cutoffType = isPercent ? "percentage" : "marks";
          result.cutoffValue = val;
        }
      }
      break;
    }
    case "TEST_SCOPE":
    case "SUBJECTIVE_SCOPE":
    case "TEST_TYPE":
    case "PAPER_SCOPE": {
      const lower = value.toLowerCase();
      if (/\b(unit|mini|topic|drill|clarification)\b/.test(lower)) {
        result.subjectiveScope = "unit";
      } else if (/\b(sectional|slt|half)\b/.test(lower)) {
        result.subjectiveScope = "sectional";
      } else if (/\b(full|flt)\b/.test(lower)) {
        result.subjectiveScope = "full";
      }
      break;
    }
    case "OVERALL_DASHBOARD":
    case "INCLUDE_IN_DASHBOARD":
    case "INCLUDE_IN_SUBJECTIVE_DASHBOARD":
    case "SUBJECTIVE_DASHBOARD":
    case "COUNT_IN_OVERALL": {
      const lower = value.toLowerCase();
      if (/\b(false|no|exclude|excluded|off|0)\b/.test(lower)) {
        result.includeInSubjectiveDashboard = false;
      } else if (/\b(true|yes|include|included|on|1)\b/.test(lower)) {
        result.includeInSubjectiveDashboard = true;
      }
      break;
    }
  }
}

const INLINE_METADATA_KEYS =
  "total questions|total marks|question marks|marks distribution|marks breakdown|positive marks|negative marking|time limit|time|duration|questions|marks|penalty|correct marks|correct answer|correct|positive|cutoff|cut off|qualifying marks|qualifying score|qualifying|passing marks|test scope|subjective scope|test type|paper scope|overall dashboard|include in dashboard|include in subjective dashboard|subjective dashboard|count in overall";

function parseHeaderLine(line: string, result: ParsedMarkdownHeader): boolean {
  let matchedMetadata = false;
  const normalizedLine = line.replace(/(?:\*\*|__)/g, "");
  const inlineMetadataRegex = new RegExp(
    `(?:\\*\\*|__)?\\s*(${INLINE_METADATA_KEYS})\\s*(?:\\*\\*|__)?\\s*:\\s*(.*?)(?=\\s+(?:\\*\\*|__)?\\s*(?:${INLINE_METADATA_KEYS})\\s*(?:\\*\\*|__)?\\s*:|$)`,
    "gi",
  );

  for (const match of normalizedLine.matchAll(inlineMetadataRegex)) {
    matchedMetadata = true;
    parseHeaderKeyValue(match[1], match[2], result);
  }

  if (!matchedMetadata) {
    const keyValueMatch = normalizedLine.match(
      /^\s*(?:\*\*|__)?\s*([A-Z][A-Z\s_]+)\s*(?:\*\*|__)?\s*:\s*(.*?)\s*$/i,
    );
    if (keyValueMatch) {
      matchedMetadata = true;
      parseHeaderKeyValue(keyValueMatch[1], keyValueMatch[2], result);
    }
  }

  return matchedMetadata;
}

/**
 * Parses the optional header in either the app's key/value format or normal
 * Markdown format (for example `# Title`, bold inline metadata and `### Rules`).
 */
export function parseMarkdownHeader(
  markdownText: string,
): ParsedMarkdownHeader {
  const result: ParsedMarkdownHeader = {};
  if (!markdownText) return result;

  const raw = markdownText.replace(/\r\n?/g, "\n").trim();
  if (!raw) return result;

  const separatorIndex = firstSeparatorIndex(raw);
  const explicitQuestionIndex = firstExplicitQuestionIndex(raw);
  const boundaryCandidates = [separatorIndex, explicitQuestionIndex].filter(
    (index) => index >= 0,
  );
  const headerEnd =
    boundaryCandidates.length > 0
      ? Math.min(...boundaryCandidates)
      : raw.length;
  const headerText = raw.substring(0, headerEnd).trim();
  if (!headerText) return result;

  const lines = headerText.split("\n");
  result.rawLines = lines;
  const instructions: string[] = [];
  let inInstructions = false;
  let hasHeaderContent = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
    if (headingMatch) {
      const heading = stripMarkdownFormatting(headingMatch[1]);
      if (/^rules?$/i.test(heading) || /^instructions?$/i.test(heading)) {
        inInstructions = true;
        hasHeaderContent = true;
      } else if (!result.exam && heading) {
        result.exam = heading;
        hasHeaderContent = true;
      }
      continue;
    }

    if (/^\s*(?:\*\*|__)?\s*INSTRUCTIONS?\s*(?:\*\*|__)?\s*:/i.test(trimmed)) {
      inInstructions = true;
      hasHeaderContent = true;
    }

    if (parseHeaderLine(trimmed, result)) {
      hasHeaderContent = true;
    } else if (/^\s*(?:Q(?:uestion)?s?\.?\s*\d)/i.test(trimmed)) {
      const lineSchedule = parseQuestionMarksSchedule(trimmed);
      if (Object.keys(lineSchedule).length > 0) {
        result.questionMarksSchedule = {
          ...(result.questionMarksSchedule || {}),
          ...lineSchedule,
        };
        hasHeaderContent = true;
      }
    }

    const bulletMatch = trimmed.match(/^[-•*+]\s+(.+)$/);
    if (bulletMatch && inInstructions) {
      const instruction = stripMarkdownFormatting(bulletMatch[1]);
      if (instruction) instructions.push(instruction);

      const positiveMatch =
        instruction.match(/correct(?:\s+answer)?\s*:\s*\+?\s*([\d.]+)/i) ||
        instruction.match(
          /(?:each|every)\s+question\s+(?:carries|is\s+of)\s+([\d.]+)\s*marks?/i,
        ) ||
        instruction.match(/carries\s+([\d.]+)\s*marks?/i) ||
        instruction.match(
          /\+([\d.]+)\s*marks?\s*(?:per|for\s+each)\s+(?:correct\s+answer|question)/i,
        );
      const negativeMatch =
        instruction.match(/wrong\s+answer\s*:\s*[-−]?\s*([\d.]+)/i) ||
        instruction.match(
          /(?:negative\s+marking|penalty)\s*:\s*[-−]?\s*([\d.]+)/i,
        ) ||
        instruction.match(
          /[-−]([\d.]+)\s*marks?\s*(?:per|for\s+each)\s+wrong/i,
        );
      if (!result.positiveMarks && positiveMatch) {
        result.positiveMarks = parseFloat(positiveMatch[1]) || undefined;
      }
      if (!result.negativeMarking && negativeMatch) {
        result.negativeMarking = `${negativeMatch[1]} marks deducted per wrong answer`;
      }
      const bulletSchedule = parseQuestionMarksSchedule(instruction);
      if (Object.keys(bulletSchedule).length > 0) {
        result.questionMarksSchedule = {
          ...(result.questionMarksSchedule || {}),
          ...bulletSchedule,
        };
      }
      hasHeaderContent = true;
    }
  }

  // Fallback: derive positiveMarks from totalMarks and totalQuestions if not explicitly declared
  if (
    !result.positiveMarks &&
    result.totalMarks &&
    result.totalQuestions &&
    result.totalQuestions > 0
  ) {
    result.positiveMarks =
      Math.round((result.totalMarks / result.totalQuestions) * 1000) / 1000;
  }

  if (instructions.length > 0) result.instructions = instructions;
  return hasHeaderContent ? result : {};
}

function parseQuestionBlock(
  block: string,
  fallbackQuestionNo: number,
  marker?: QuestionMarker | null,
): ParsedQuestion | null {
  const lines = block.split("\n");
  const promptLines: string[] = [];
  const options: Record<string, string> = {};
  const matchingItems: NonNullable<ParsedQuestion["matchingItems"]> = [];
  let matchingHeaders: ParsedQuestion["matchingHeaders"];
  let matchingHeaderLine: string | null = null;
  let inMatchingSection = false;
  let foundOption = false;
  let currentOptKey: string | null = null;
  let questionSubject: string | undefined;
  let questionChapter: string | undefined;
  let questionTopic: string | undefined;
  let questionPreviousYears: string | undefined;
  let questionMaxMarks: number | undefined = marker?.inlineMarks;
  let questionWordLimit: number | undefined;

  for (const line of lines) {
    const normalizedLine = stripMarkdownFormatting(line).trim();
    const matchingHeader = normalizedLine.match(MATCHING_HEADER_REGEX);
    if (matchingHeader) {
      matchingHeaderLine = normalizedLine;
      matchingHeaders = {
        left: matchingHeader[1]
          ? `List-I (${matchingHeader[1].trim()})`
          : "List-I",
        right: matchingHeader[2]
          ? `List-II (${matchingHeader[2].trim()})`
          : "List-II",
      };
      inMatchingSection = true;
      continue;
    }

    if (inMatchingSection) {
      const matchingRow = normalizedLine.match(MATCHING_ROW_REGEX);
      if (matchingRow) {
        matchingItems.push({
          label: matchingRow[1].toUpperCase(),
          left: matchingRow[2].trim(),
          rightLabel: matchingRow[3],
          right: matchingRow[4].trim(),
        });
        continue;
      }

      if (!normalizedLine) continue;
      inMatchingSection = false;
    }

    const match = line.match(OPTION_REGEX);
    if (match) {
      foundOption = true;
      const letter = (match[1] || match[2]).toUpperCase();
      options[letter] = match[3].trim();
      currentOptKey = letter;
    } else if (foundOption && currentOptKey && line.trim()) {
      options[currentOptKey] += `\n${line.trim()}`;
    } else if (!foundOption) {
      const inlineSubjectMatch = line.match(
        /^\s*(?:\*\*|__)?Subject(?:\*\*|__)?\s*:\s*([^\n]+)$/i,
      );
      if (inlineSubjectMatch) {
        questionSubject = cleanHeaderValue(inlineSubjectMatch[1]);
        continue;
      }

      const inlineChapterMatch = line.match(
        /^\s*(?:\*\*|__)?Chapter(?:\*\*|__)?\s*:\s*([^\n]+)$/i,
      );
      if (inlineChapterMatch) {
        questionChapter = cleanHeaderValue(inlineChapterMatch[1]);
        continue;
      }

      const inlineTopicMatch = line.match(
        /^\s*(?:\*\*|__)?Topic(?:\*\*|__)?\s*:\s*([^\n]+)$/i,
      );
      if (inlineTopicMatch) {
        questionTopic = cleanHeaderValue(inlineTopicMatch[1]);
        continue;
      }

      const inlineYearMatch = line.match(
        /^\s*(?:\*\*|__)?(?:Previous\s*Years?|Previously\s*Asked|Years?|PYQ|Repeated)(?:\*\*|__)?\s*:\s*([^\n]+)$/i,
      );
      if (inlineYearMatch) {
        questionPreviousYears = cleanPreviousYears(inlineYearMatch[1]);
        continue;
      }

      const inlineMarksMatch = line.match(
        /^\s*(?:\*\*|__)?(?:Max(?:imum)?\s*Marks?|Marks?)(?:\*\*|__)?\s*:\s*(\d+(?:\.\d+)?)\s*(?:marks?)?\s*$/i,
      );
      if (inlineMarksMatch) {
        const val = parseFloat(inlineMarksMatch[1]);
        if (Number.isFinite(val) && val > 0) questionMaxMarks = val;
        continue;
      }

      const inlineWordsMatch = line.match(
        /^\s*(?:\*\*|__)?(?:Word\s*Limit|Words?)(?:\*\*|__)?\s*:\s*(\d{1,4})\s*(?:words?)?\s*$/i,
      );
      if (inlineWordsMatch) {
        const val = parseInt(inlineWordsMatch[1], 10);
        if (val >= 1 && val <= 5000) questionWordLimit = val;
        continue;
      }

      let lineText = line;
      // Multi-part bracket tags:
      // [Subject: History | Chapter: Modern India | Topic: 1857 Revolt | Marks: 10 | Words: 150 | Year: 2017, 2021]
      const fullTagMatch = lineText.match(
        /\[\s*([^\]]*(?:Subject|Chapter|Topic|Year|PYQ|Previously|Repeated|Marks?|Max\s*Marks?|Words?|Word\s*Limit)\s*:[^\]]*)\]/i,
      );
      if (fullTagMatch) {
        const inside = fullTagMatch[1];
        const parts = inside.split(
          /\s*\|\s*|\s*;\s*|,\s*(?=(?:Subject|Chapter|Topic|Previous|Years?|PYQ|Repeated|Marks?|Max\s*Marks?|Words?|Word\s*Limit)\s*:)/i,
        );
        for (const part of parts) {
          const kv = part.match(
            /^\s*(Subject|Chapter|Topic|Previous\s*Years?|Previously\s*Asked|Years?|PYQ|Repeated|Max(?:imum)?\s*Marks?|Marks?|Word\s*Limit|Words?)\s*:\s*(.+)$/i,
          );
          if (kv) {
            const k = kv[1].toLowerCase().replace(/\s+/g, "");
            const v = cleanHeaderValue(kv[2]);
            if (k === "subject" && !questionSubject) questionSubject = v;
            if (k === "chapter" && !questionChapter) questionChapter = v;
            if (k === "topic" && !questionTopic) questionTopic = v;
            if (
              (k === "marks" ||
                k === "mark" ||
                k === "maxmarks" ||
                k === "maximummarks") &&
              !questionMaxMarks
            ) {
              const numMatch = v.match(/(\d+(?:\.\d+)?)/);
              const val = numMatch ? parseFloat(numMatch[1]) : NaN;
              if (Number.isFinite(val) && val > 0) questionMaxMarks = val;
            }
            if (
              (k === "words" || k === "word" || k === "wordlimit") &&
              !questionWordLimit
            ) {
              const numMatch = v.match(/(\d{1,4})/);
              const val = numMatch ? parseInt(numMatch[1], 10) : NaN;
              if (Number.isFinite(val) && val >= 1 && val <= 5000) {
                questionWordLimit = val;
              }
            }
            if (
              (k === "year" ||
                k === "years" ||
                k === "previousyear" ||
                k === "previousyears" ||
                k === "previouslyasked" ||
                k === "pyq" ||
                k === "repeated") &&
              !questionPreviousYears
            ) {
              questionPreviousYears = cleanPreviousYears(kv[2]);
            }
          } else if (!questionMaxMarks) {
            const partMarks = extractQuestionMaxMarks(part);
            if (partMarks !== undefined) questionMaxMarks = partMarks;
          }
        }
        lineText = lineText.replace(fullTagMatch[0], "").trim();
      }

      const legacyTagMatch = lineText.match(
        /\[\s*Subject\s*:\s*([^\]\|,]+)(?:[\|,]\s*Topic\s*:\s*([^\]]+))?\s*\]/i,
      );
      if (legacyTagMatch) {
        if (!questionSubject)
          questionSubject = cleanHeaderValue(legacyTagMatch[1]);
        if (legacyTagMatch[2] && !questionTopic) {
          questionTopic = cleanHeaderValue(legacyTagMatch[2]);
        }
        lineText = lineText.replace(legacyTagMatch[0], "").trim();
      }

      const topicTagMatch = lineText.match(/\[\s*Topic\s*:\s*([^\]]+)\s*\]/i);
      if (topicTagMatch) {
        if (!questionTopic) questionTopic = cleanHeaderValue(topicTagMatch[1]);
        lineText = lineText.replace(topicTagMatch[0], "").trim();
      }

      // Standalone tag [Year: 2017, 2021] or [PYQ: 2017, 2021] or [Previously Asked: 2014, 2019]
      const standaloneYearTag = lineText.match(
        /\[\s*(?:(?:UPSC\s+)?PYQ|Previously\s*Asked|Previous\s*Years?|Years?|Repeated)\s*:\s*([^\]]+)\s*\]/i,
      );
      if (standaloneYearTag) {
        if (!questionPreviousYears) {
          questionPreviousYears = cleanPreviousYears(standaloneYearTag[1]);
        }
        lineText = lineText.replace(standaloneYearTag[0], "").trim();
      }

      // Standalone [UPSC 2017, 2021] or [CSE 2018] or [PYQ 2017, 2021] without colon
      // Requires explicit UPSC / CSE / PYQ prefix to prevent matching historical years or citations like [1944]
      const directYearTag = lineText.match(
        /\[\s*(?:UPSC\s*(?:CSE\s*)?|CSE\s+|PYQ\s+)((?:19[89]\d|20[0-2]\d)(?:\s*,\s*(?:19[89]\d|20[0-2]\d))*)\s*\]/i,
      );
      if (directYearTag) {
        if (!questionPreviousYears) {
          questionPreviousYears = cleanPreviousYears(directYearTag[1]);
        }
        lineText = lineText.replace(directYearTag[0], "").trim();
      }

      // Optional trailing annotation like "(UPSC 2017, 2021)" or "[UPSC 2017, 2021]"
      // Requires explicit UPSC / CSE / PYQ prefix to prevent matching historical dates like (1975) or (1944)
      const trailingYearMatch = lineText.match(
        /(?:\[|\()\s*(?:UPSC\s*(?:CSE\s*)?|CSE\s+|PYQ\s+)((?:19[89]\d|20[0-2]\d)(?:\s*,\s*(?:19[89]\d|20[0-2]\d))*)\s*(?:\]|\))\s*$/i,
      );
      if (trailingYearMatch && !questionPreviousYears) {
        questionPreviousYears = cleanPreviousYears(trailingYearMatch[1]);
        lineText = lineText.replace(trailingYearMatch[0], "").trim();
      }

      if (lineText.trim()) {
        promptLines.push(lineText);
      }
    }
  }

  const questionNo = marker?.questionNo || fallbackQuestionNo;
  if (matchingItems.length === 0 && matchingHeaderLine) {
    promptLines.push(matchingHeaderLine);
  }

  const fullPrompt = promptLines.join("\n").trim();
  if (!fullPrompt && matchingItems.length === 0) return null;

  // If topic has hierarchy markers like "History > Modern India > 1857 Revolt"
  if (
    questionTopic &&
    (questionTopic.includes(">") || questionTopic.includes("/"))
  ) {
    const hierarchy = parseTopicHierarchy(questionTopic);
    if (hierarchy.subject && !questionSubject)
      questionSubject = hierarchy.subject;
    if (hierarchy.chapter && !questionChapter)
      questionChapter = hierarchy.chapter;
    if (hierarchy.topic) questionTopic = hierarchy.topic;
  }

  const wordLimit = questionWordLimit ?? extractWordLimit(fullPrompt);
  const maxMarks = questionMaxMarks ?? extractQuestionMaxMarks(fullPrompt);

  return {
    questionNo,
    text: fullPrompt || `Question ${questionNo}`,
    options,
    ...(matchingItems.length > 0 ? { matchingItems } : {}),
    ...(matchingItems.length > 0 && matchingHeaders ? { matchingHeaders } : {}),
    ...(questionSubject ? { subject: questionSubject } : {}),
    ...(questionChapter ? { chapter: questionChapter } : {}),
    ...(questionTopic ? { topic: questionTopic } : {}),
    ...(wordLimit ? { wordLimit } : {}),
    ...(maxMarks ? { maxMarks } : {}),
    ...(questionPreviousYears ? { previousYears: questionPreviousYears } : {}),
  };
}

function hasOptionLine(lines: string[]): boolean {
  return lines.some((line) => OPTION_REGEX.test(line));
}

/**
 * Parses a questionnaire into individual questions.
 *
 * Supported layouts:
 * - The original app format, with `---` separators between question blocks.
 * - Normal Markdown papers, where questions begin with `**1.**`, `Question 1:`
 *   or `Q1.` and options follow below the prompt.
 */
export function parseQuestionnaireMarkdown(
  markdownText: string,
  paperSubject?: string,
): ParsedQuestion[] {
  const raw = (markdownText || "").replace(/\r\n?/g, "\n").trim();
  if (!raw) return [];

  const parsedHeader = parseMarkdownHeader(raw);
  const resolvedPaperSubject = (
    paperSubject ||
    parsedHeader.subject ||
    ""
  ).trim();
  const enforceSingleSubject = isSpecificSingleSubject(resolvedPaperSubject);

  const lines = raw.split("\n");
  const hasExplicitQuestionMarker = lines.some(
    (line) => parseQuestionMarker(line)?.explicit,
  );
  const hasSeparator = lines.some((line) => SEPARATOR_REGEX.test(line));
  const parsedQuestions: ParsedQuestion[] = [];

  const bodySectionSchedule: Record<number, number> = {};

  if (!hasExplicitQuestionMarker && hasSeparator) {
    const blocks = raw.split(/^\s*-{3,}\s*$/m);
    const firstBlockIsHeader = Boolean(
      parseMarkdownHeader(blocks[0] || "").rawLines,
    );
    let fallbackQuestionNo = 1;
    let activeSectionMarks: number | undefined;
    for (const [index, block] of blocks.entries()) {
      if (index === 0 && firstBlockIsHeader) continue;
      const trimmedBlock = block.trim();
      const nonEmptyLines = trimmedBlock
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      const secMarks =
        nonEmptyLines.length === 1
          ? extractSectionHeadingMarks(nonEmptyLines[0])
          : undefined;
      if (secMarks !== undefined) {
        activeSectionMarks = secMarks;
        const secSched = parseQuestionMarksSchedule(nonEmptyLines[0]);
        Object.assign(bodySectionSchedule, secSched);
        continue;
      }
      const leadingHeadingMarks =
        nonEmptyLines.length > 1
          ? extractSectionHeadingMarks(nonEmptyLines[0])
          : undefined;
      if (leadingHeadingMarks !== undefined) {
        activeSectionMarks = leadingHeadingMarks;
        Object.assign(
          bodySectionSchedule,
          parseQuestionMarksSchedule(nonEmptyLines[0]),
        );
      }
      const parsed = parseQuestionBlock(trimmedBlock, fallbackQuestionNo);
      if (!parsed) continue;
      if (!parsed.maxMarks && activeSectionMarks !== undefined) {
        parsed.maxMarks = activeSectionMarks;
      }
      parsedQuestions.push(parsed);
      fallbackQuestionNo += 1;
    }
  } else {
    const blocks: Array<{
      text: string;
      marker: QuestionMarker | null;
      sectionMarks?: number;
    }> = [];
    let currentLines: string[] = [];
    let currentMarker: QuestionMarker | null = null;
    let questionStarted = false;
    let activeSectionMarks: number | undefined;
    let currentBlockSectionMarks: number | undefined;

    const flush = () => {
      if (currentLines.some((line) => line.trim())) {
        blocks.push({
          text: currentLines.join("\n"),
          marker: currentMarker,
          sectionMarks: currentBlockSectionMarks,
        });
      }
      currentLines = [];
      currentMarker = null;
      currentBlockSectionMarks = activeSectionMarks;
    };

    for (const line of lines) {
      if (SEPARATOR_REGEX.test(line)) {
        flush();
        questionStarted = false;
        continue;
      }

      const marker = parseQuestionMarker(line);
      if (!marker) {
        const headingMarks = extractSectionHeadingMarks(line);
        if (headingMarks !== undefined) {
          flush();
          questionStarted = false;
          activeSectionMarks = headingMarks;
          currentBlockSectionMarks = headingMarks;
          Object.assign(bodySectionSchedule, parseQuestionMarksSchedule(line));
          continue;
        }
      }
      const isSequential =
        Boolean(marker) &&
        Boolean(currentMarker) &&
        marker!.questionNo === currentMarker!.questionNo + 1;
      const hasInternalList =
        currentLines.length > 1 &&
        currentLines.slice(1).some((l) => /^\s*1[\.\)]\s+/.test(l));

      const isPlainBoundary =
        Boolean(marker) &&
        !marker?.explicit &&
        questionStarted &&
        (hasOptionLine(currentLines) ||
          (isSequential && !hasInternalList) ||
          (marker!.questionNo > (currentMarker?.questionNo || 0) &&
            currentLines[currentLines.length - 1]?.trim() === "" &&
            !hasInternalList));

      const startsQuestion =
        Boolean(marker) &&
        (marker!.explicit || !questionStarted || isPlainBoundary);

      if (startsQuestion) {
        flush();
        currentMarker = marker;
        currentBlockSectionMarks = activeSectionMarks;
        currentLines = marker?.text ? [marker.text] : [];
        questionStarted = true;
      } else {
        currentLines.push(line);
      }
    }
    flush();

    let fallbackQuestionNo = 1;
    for (const block of blocks) {
      if (!block.marker && parseMarkdownHeader(block.text.trim()).rawLines) {
        continue;
      }
      const parsed = parseQuestionBlock(
        block.text.trim(),
        block.marker?.questionNo || fallbackQuestionNo,
        block.marker,
      );
      if (!parsed) continue;
      if (!parsed.maxMarks && block.sectionMarks !== undefined) {
        parsed.maxMarks = block.sectionMarks;
      }
      parsedQuestions.push(parsed);
      fallbackQuestionNo = Math.max(
        fallbackQuestionNo + 1,
        parsed.questionNo + 1,
      );
    }
  }

  parsedQuestions.sort((a, b) => a.questionNo - b.questionNo);

  const mergedSchedule = {
    ...(parsedHeader.questionMarksSchedule || {}),
    ...bodySectionSchedule,
  };
  if (Object.keys(mergedSchedule).length > 0) {
    for (const q of parsedQuestions) {
      const scheduled = mergedSchedule[q.questionNo];
      if (!q.maxMarks && scheduled && scheduled > 0) {
        q.maxMarks = scheduled;
      }
    }
  }

  if (enforceSingleSubject && resolvedPaperSubject) {
    // If a specific single subject is declared on top, mix-up is not allowed:
    // all questions inherit the paper's subject regardless of individual question tags.
    for (const q of parsedQuestions) {
      q.subject = resolvedPaperSubject;
    }
  } else if (resolvedPaperSubject) {
    // In mixed/revision papers, fill in questions that lacked an explicit subject tag
    for (const q of parsedQuestions) {
      if (!q.subject) {
        q.subject = resolvedPaperSubject;
      }
    }
  }

  return parsedQuestions;
}

/**
 * Format per-question maxMarks into a compact range schedule string,
 * e.g. "Q1-7: 1, Q8-11: 2, Q12-14: 5, Q15: 10, Q16: 20".
 */
export function formatQuestionMarksSchedule(
  parsedQuestions?: ParsedQuestion[] | null,
): string {
  const marked = (parsedQuestions || [])
    .filter(
      (q) =>
        q.questionNo > 0 &&
        q.maxMarks !== undefined &&
        Number.isFinite(Number(q.maxMarks)) &&
        Number(q.maxMarks) > 0,
    )
    .sort((a, b) => a.questionNo - b.questionNo);
  if (marked.length === 0) return "";

  const ranges: string[] = [];
  let start = marked[0].questionNo;
  let end = start;
  let marks = Number(marked[0].maxMarks);

  const pushRange = () => {
    ranges.push(
      start === end ? `Q${start}: ${marks}` : `Q${start}-${end}: ${marks}`,
    );
  };

  for (let i = 1; i < marked.length; i++) {
    const qNo = marked[i].questionNo;
    const m = Number(marked[i].maxMarks);
    if (qNo === end + 1 && Math.abs(m - marks) < 1e-6) {
      end = qNo;
    } else {
      pushRange();
      start = qNo;
      end = qNo;
      marks = m;
    }
  }
  pushRange();
  return ranges.join(", ");
}

/**
 * Enrich a paper's parsedQuestions with missing per-question metadata
 * (especially paper-setter maxMarks, wordLimit, previousYears) extracted
 * from markdownContent, instructions schedule, or question prompt text.
 */
export function hydratePaperParsedQuestions(paper: {
  parsedQuestions?: ParsedQuestion[];
  markdownContent?: string;
  instructions?: string[];
  subject?: string;
}): ParsedQuestion[] | undefined {
  const existing = paper.parsedQuestions;
  const instrSchedule =
    paper.instructions && paper.instructions.length > 0
      ? parseQuestionMarksSchedule(paper.instructions.join("\n"))
      : {};
  const fromMd = paper.markdownContent
    ? parseQuestionnaireMarkdown(paper.markdownContent, paper.subject)
    : [];
  const mdHeader = paper.markdownContent
    ? parseMarkdownHeader(paper.markdownContent)
    : undefined;
  const mdHeaderSchedule = mdHeader?.questionMarksSchedule || {};

  if (!existing || existing.length === 0) {
    if (fromMd.length > 0) return fromMd;
    return existing;
  }

  const mdByNo = new Map<number, ParsedQuestion>(
    fromMd.map((q) => [q.questionNo, q]),
  );

  let changed = false;
  const hydrated = existing.map((q) => {
    const mdQ = mdByNo.get(q.questionNo);
    const resolvedMaxMarks =
      q.maxMarks !== undefined && Number(q.maxMarks) > 0
        ? Number(q.maxMarks)
        : (mdQ?.maxMarks ??
          extractQuestionMaxMarks(q.text) ??
          mdHeaderSchedule[q.questionNo] ??
          instrSchedule[q.questionNo]);
    const resolvedWordLimit =
      q.wordLimit ?? mdQ?.wordLimit ?? extractWordLimit(q.text);
    const resolvedPyq = q.previousYears || mdQ?.previousYears;

    if (
      resolvedMaxMarks !== q.maxMarks ||
      resolvedWordLimit !== q.wordLimit ||
      resolvedPyq !== q.previousYears
    ) {
      changed = true;
      return {
        ...q,
        ...(resolvedMaxMarks !== undefined
          ? { maxMarks: resolvedMaxMarks }
          : {}),
        ...(resolvedWordLimit !== undefined
          ? { wordLimit: resolvedWordLimit }
          : {}),
        ...(resolvedPyq ? { previousYears: resolvedPyq } : {}),
      };
    }
    return q;
  });

  return changed ? hydrated : existing;
}

/**
 * Updates or injects question-wise previously asked years in questionnaire markdown.
 * If years is non-empty, sets/updates [Year: 2017, 2021] for that question.
 * If years is empty, strips any existing year annotation for that question.
 */
export function updateQuestionPreviousYearsInMarkdown(
  markdownText: string,
  questionNo: number,
  years: string,
): string {
  const cleanYears = cleanPreviousYears(years);
  const raw = (markdownText || "").replace(/\r\n?/g, "\n");
  const separatorMatch = raw.match(/^\s*-{3,}\s*$/m);

  if (!separatorMatch) {
    return raw;
  }

  const blocks = raw.split(/^\s*-{3,}\s*$/m);
  const firstBlockIsHeader = Boolean(
    parseMarkdownHeader(blocks[0] || "").rawLines,
  );
  const targetIndex = firstBlockIsHeader ? questionNo : questionNo - 1;

  if (targetIndex < 0 || targetIndex >= blocks.length) {
    return raw;
  }

  let block = blocks[targetIndex];

  // Regexes for existing year tags inside block
  const standaloneYearRegex =
    /\[\s*(?:(?:UPSC\s+)?PYQ|Previously\s*Asked|Previous\s*Years?|Years?|Repeated)\s*:\s*[^\]]+\]/gi;
  const directYearRegex =
    /\[\s*(?:UPSC\s+|CSE\s+|PYQ\s+)?(?:19\d\d|20\d\d)(?:\s*,\s*(?:19\d\d|20\d\d))*\s*\]/gi;
  const inlineYearRegex =
    /^\s*(?:\*\*|__)?(?:Previous\s*Years?|Previously\s*Asked|Years?|PYQ|Repeated)(?:\*\*|__)?\s*:\s*[^\n]+$/gim;

  // Multi-part bracket tag check: [Subject: ... | Year: ...]
  const multipartRegex = /\[\s*([^\]]*(?:Subject|Chapter|Topic)\s*:[^\]]*)\]/gi;

  let replaced = false;

  // 1. Check if there's a multipart tag
  block = block.replace(multipartRegex, (full, content) => {
    const parts = content.split(/[|;]/).map((p: string) => p.trim());
    const yearIdx = parts.findIndex((p: string) =>
      /^(?:Subject|Chapter|Topic)?.*(?:Year|PYQ|Previously|Repeated)\s*:/i.test(
        p,
      ),
    );
    if (yearIdx >= 0) {
      if (cleanYears) {
        parts[yearIdx] = `Year: ${cleanYears}`;
      } else {
        parts.splice(yearIdx, 1);
      }
      replaced = true;
      return `[${parts.join(" | ")}]`;
    } else if (cleanYears) {
      parts.push(`Year: ${cleanYears}`);
      replaced = true;
      return `[${parts.join(" | ")}]`;
    }
    return full;
  });

  // 2. Check standalone or direct year tag
  if (
    !replaced &&
    (standaloneYearRegex.test(block) || directYearRegex.test(block))
  ) {
    standaloneYearRegex.lastIndex = 0;
    directYearRegex.lastIndex = 0;
    if (cleanYears) {
      block = block
        .replace(standaloneYearRegex, `[Year: ${cleanYears}]`)
        .replace(directYearRegex, `[Year: ${cleanYears}]`);
    } else {
      block = block
        .replace(standaloneYearRegex, "")
        .replace(directYearRegex, "");
    }
    replaced = true;
  }

  // 3. Check inline line tag
  if (!replaced && inlineYearRegex.test(block)) {
    inlineYearRegex.lastIndex = 0;
    if (cleanYears) {
      block = block.replace(inlineYearRegex, `Year: ${cleanYears}`);
    } else {
      block = block.replace(inlineYearRegex, "");
    }
    replaced = true;
  }

  // 4. If not replaced and cleanYears is provided, prepend it to the block
  if (!replaced && cleanYears) {
    const trimmed = block.trimStart();
    block = `\n[Year: ${cleanYears}]\n${trimmed}`;
  }

  blocks[targetIndex] = block;
  return blocks.join("\n---\n");
}

/**
 * Extracts stacked inline List-I / List-II matching sections inside a question's
 * plain text into structured MatchingItem rows so they render as a 2-column table.
 * Handles unequal list lengths (e.g., 4 left items vs 5 right items) and dash/dot/paren separators.
 */
export function extractInlineMatchingLists(text?: string | null): {
  stem: string;
  trailing: string;
  headers: { left: string; right: string };
  items: MatchingItem[];
} | null {
  if (!text) return null;
  const lines = text.replace(/\r\n/g, "\n").split("\n");

  const list1Idx = lines.findIndex((l) =>
    /^\s*(?:\*\*|__)?List[\s\-–—]*(?:I|1)\b/i.test(l),
  );
  if (list1Idx === -1) return null;

  const list2RelIdx = lines
    .slice(list1Idx + 1)
    .findIndex((l) => /^\s*(?:\*\*|__)?List[\s\-–—]*(?:II|2)\b/i.test(l));
  if (list2RelIdx === -1) return null;
  const list2Idx = list1Idx + 1 + list2RelIdx;

  const itemLineRegex =
    /^\s*([A-Ea-e]|[1-9]|IV|V|III|II|I)\s*(?:[\.\):\-–—])\s*(.+)$/;

  const leftItems: Array<{ label: string; value: string }> = [];
  for (let i = list1Idx + 1; i < list2Idx; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    const m = trimmed.match(itemLineRegex);
    if (!m) {
      if (leftItems.length > 0) {
        leftItems[leftItems.length - 1].value += ` ${trimmed}`;
      } else {
        return null;
      }
    } else {
      leftItems.push({ label: m[1].trim(), value: m[2].trim() });
    }
  }

  const rightItems: Array<{ label: string; value: string }> = [];
  let trailingStart = lines.length;
  for (let i = list2Idx + 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    // Stop at common trailing prompt lines like "Codes:", "Select the correct answer...", "How many..."
    if (
      /^(?:codes?|select\s+the|which\s+of|how\s+many|choose\s+the|match\s+the)\b/i.test(
        trimmed,
      )
    ) {
      trailingStart = i;
      break;
    }
    const m = trimmed.match(itemLineRegex);
    if (!m) {
      if (rightItems.length > 0) {
        rightItems[rightItems.length - 1].value += ` ${trimmed}`;
      } else {
        return null;
      }
    } else {
      rightItems.push({ label: m[1].trim(), value: m[2].trim() });
    }
  }

  if (leftItems.length < 2 || rightItems.length < 2) return null;

  const maxLen = Math.max(leftItems.length, rightItems.length);
  const items: MatchingItem[] = [];
  for (let i = 0; i < maxLen; i++) {
    items.push({
      label: leftItems[i]?.label || "",
      left: leftItems[i]?.value || "",
      rightLabel: rightItems[i]?.label || "",
      right: rightItems[i]?.value || "",
    });
  }

  return {
    stem: lines.slice(0, list1Idx).join("\n").trim(),
    trailing: lines.slice(trailingStart).join("\n").trim(),
    headers: {
      left: stripMarkdownFormatting(lines[list1Idx]).trim() || "List-I",
      right: stripMarkdownFormatting(lines[list2Idx]).trim() || "List-II",
    },
    items,
  };
}
