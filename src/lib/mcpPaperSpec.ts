import type { QuestionPaper } from "./types";

export const ALLOWED_PAPER_IMPORT_KEYS = new Set([
  "id",
  "paperId",
  "title",
  "label",
  "year",
  "subject",
  "category",
  "examType",
  "markdownContent",
  "content",
  "answerKeyText",
  "answerKey",
  "explanations",
  "totalQuestions",
  "totalMarks",
  "correctMarks",
  "incorrectMarks",
  "timeMinutes",
  "instructions",
  "cutoffEnabled",
  "cutoffValue",
  "cutoffType",
  "subjectiveScope",
  "includeInSubjectiveDashboard",
  "marksSchedule",
  "questions",
  "parsedQuestions",
]);

export const PAPER_IMPORT_SPEC = {
  workflow: [
    "1. Call get_paper_import_spec first if unsure of any enum, field, or markdown syntax.",
    "2. Construct payload using allowed fields and enums below.",
    "3. ALWAYS call preview_import_paper first and verify valid === true and errors.length === 0.",
    "4. Show a short summary and ask the student for confirmation before calling commit_import_paper.",
  ],
  allowedEnums: {
    examType: ["objective", "subjective"],
    category: ["prelims", "mains"],
    subjectiveScope: ["full", "sectional", "unit"],
    cutoffType: ["percentage", "marks"],
  },
  pairingRules: [
    "Use category: 'prelims' with examType: 'objective' (MCQs and/or Cloze free-text).",
    "Use category: 'mains' with examType: 'subjective' (FLT, SLT sectional, or mini/unit topic clarification tests).",
    "Never put options (A-D) on examType: 'subjective' questions.",
    'Do not put MCQ answer letters in Cloze/Subjective answer keys; use \'<qNo>. """ reference explanation """\' or \'<qNo>. <answer> """ explanation """\'.',
  ],
  questionFields: {
    questionNo: "integer >= 1 (required)",
    text: "string (required)",
    options:
      "{ A, B, C, D } — only for Objective MCQ; omit or {} for Cloze/Subjective",
    maxMarks:
      "positive number for Subjective per-question marks (alias: 'marks'; any paper-setter value: 1, 2, 5, 10, 15, 20, 2.5...); paper totalMarks sums them automatically",
    marks: "alias for maxMarks on Subjective questions",
    wordLimit: "positive integer word target (e.g. 15, 20, 50, 150, 250)",
    answer: "string (MCQ option letter or Cloze/Subjective reference phrase)",
    explanation:
      "string (supports plain text or safe HTML <b>, <ul>, <table>...)",
    subject: "string (3-tier hierarchy supported via subject/chapter/topic)",
    chapter: "string",
    topic: "string",
    previousYears: "comma-separated PYQ years e.g. '2017, 2021'",
    matchingHeaders:
      "optional { left: string, right: string } headers for Match List-I / List-II tables (e.g. { left: 'List-I (Article)', right: 'List-II (Content)' })",
    matchingItems:
      "optional array of { label: string, left: string, rightLabel: string, right: string } rows for Match List-I / List-II tables (leave label/left or rightLabel/right empty for unequal list lengths). Keep only the prompt sentence in `text` when supplying matchingItems.",
  },
  markdownHeaderKeys: [
    "EXAM: <Title>",
    "SUBJECT: <Subject Name or 'Mixed'>",
    "TOTAL QUESTIONS: <integer>",
    "TOTAL MARKS: <number> (for subjective papers with per-question maxMarks, omitted totalMarks sums maxMarks automatically)",
    "MARKS: <number> OR range schedule e.g. 'Q1-7: 1, Q8-11: 2, Q12-14: 5, Q15: 10, Q16: 20' (also supports marksSchedule field on import)",
    "TIME: <e.g. 45 Minutes or 120 Minutes>",
    "POSITIVE MARKS: <number, objective only>",
    "NEGATIVE MARKING: <number or phrase, objective only>",
    "CUTOFF: <e.g. 50% or 92>",
    "TEST SCOPE: full | sectional | unit",
    "OVERALL DASHBOARD: Include | Exclude (controls whether subjective marks count in Overall Subjective Dashboard KPIs)",
    "INSTRUCTIONS: bullet list (- ...) before the first ---",
  ],
  markdownQuestionTags: [
    "Separate questions using '---' on its own line.",
    "Tag metadata before the prompt with brackets: [Subject: Sociology | Topic: Suicide | Marks: 2 | Words: 20 | Year: 2017, 2021]",
    "Or annotate inline: '(1 mark)', '[5 Marks]', '(20 words)'",
  ],
  examples: {
    objectiveMcqAndCloze: {
      title: "Polity Mixed Drill 01",
      year: "2026",
      subject: "Polity",
      category: "prelims",
      examType: "objective",
      correctMarks: 2,
      incorrectMarks: 0.667,
      timeMinutes: 20,
      markdownContent:
        "EXAM: Polity Mixed Drill 01\nSUBJECT: Polity\n---\n[Subject: Polity | Topic: Writs]\nWhich writ commands a public authority to perform its duty?\n(a) Mandamus\n(b) Quo Warranto\n(c) Certiorari\n(d) Prohibition\n---\n[Subject: Polity | Topic: Article 32]\nName the Article described by Dr. Ambedkar as the heart and soul of the Constitution.",
      answerKeyText:
        '1. a """ Mandamus literally means we command. """\n2. Article 32 """ Article 32 confers constitutional remedies. """',
    },
    subjectiveUnitVariableMarks: {
      title: "Sociology Topic Paper – Durkheim Suicide",
      year: "2026",
      subject: "Sociology",
      category: "mains",
      examType: "subjective",
      subjectiveScope: "unit",
      includeInSubjectiveDashboard: false,
      timeMinutes: 45,
      markdownContent:
        "EXAM: Sociology Topic Paper – Durkheim Suicide\nSUBJECT: Sociology\nTEST SCOPE: unit\nOVERALL DASHBOARD: Exclude\nTIME: 45 Minutes\n---\n[Subject: Sociology | Topic: Suicide | Marks: 1 | Words: 15]\nDefine anomie in one statement.\n---\n[Subject: Sociology | Topic: Suicide | Marks: 2 | Words: 25]\nWrite Durkheim's definition of suicide.\n---\n[Subject: Sociology | Topic: Suicide | Marks: 10 | Words: 150]\nContrast egoistic and fatalistic suicide with contemporary illustrations.",
    },
  },
} as const;

export interface PaperImportValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export function validatePaperImportInput(
  rawInput: Record<string, any> | undefined,
  imported: QuestionPaper,
): PaperImportValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const input = rawInput || {};

  const unknownKeys = Object.keys(input).filter(
    (key) => !ALLOWED_PAPER_IMPORT_KEYS.has(key),
  );
  if (unknownKeys.length > 0) {
    errors.push(
      `Unrecognized paper field(s): ${unknownKeys.join(", ")}. Call get_paper_import_spec to check exact allowed field names.`,
    );
  }

  if (!imported.markdownContent && !imported.parsedQuestions?.length) {
    errors.push(
      "Missing content: provide markdownContent or a non-empty questions array.",
    );
  }

  if (input.category === "mains" && input.examType === "objective") {
    errors.push(
      "Invalid combination: category 'mains' cannot be paired with examType 'objective'. Use category 'prelims' for objective papers.",
    );
  }
  if (input.category === "prelims" && input.examType === "subjective") {
    errors.push(
      "Invalid combination: category 'prelims' cannot be paired with examType 'subjective'. Use category 'mains' for subjective papers.",
    );
  }

  if (
    input.subjectiveScope !== undefined &&
    imported.examType !== "subjective"
  ) {
    errors.push(
      "subjectiveScope ('full' | 'sectional' | 'unit') is only valid when examType is 'subjective'.",
    );
  }

  if (
    input.includeInSubjectiveDashboard !== undefined &&
    imported.examType !== "subjective"
  ) {
    errors.push(
      "includeInSubjectiveDashboard is only valid when examType is 'subjective'.",
    );
  }

  const parsedCount = imported.parsedQuestions?.length || 0;
  if (
    typeof input.totalQuestions === "number" &&
    parsedCount > 0 &&
    input.totalQuestions !== parsedCount
  ) {
    errors.push(
      `Question count mismatch: totalQuestions (${input.totalQuestions}) does not match parsed questions count (${parsedCount}).`,
    );
  }

  if (imported.examType === "subjective" && imported.parsedQuestions?.length) {
    const mcqQuestions = imported.parsedQuestions
      .filter((q) => Object.keys(q.options || {}).length > 0)
      .map((q) => `Q${q.questionNo}`);
    if (mcqQuestions.length > 0) {
      errors.push(
        `Subjective papers cannot include MCQ options (found options on ${mcqQuestions.join(", ")}). Switch examType to 'objective' or remove options.`,
      );
    }

    const markedQuestions = imported.parsedQuestions.filter(
      (q) =>
        q.maxMarks !== undefined &&
        Number.isFinite(Number(q.maxMarks)) &&
        Number(q.maxMarks) > 0,
    );
    if (
      typeof input.totalMarks === "number" &&
      input.totalMarks > 0 &&
      markedQuestions.length === imported.parsedQuestions.length &&
      markedQuestions.length > 0
    ) {
      const sumMaxMarks =
        Math.round(
          markedQuestions.reduce((s, q) => s + Number(q.maxMarks), 0) * 100,
        ) / 100;
      if (Math.abs(sumMaxMarks - input.totalMarks) > 0.05) {
        errors.push(
          `Marks mismatch: sum of per-question maxMarks (${sumMaxMarks}) differs from totalMarks (${input.totalMarks}).`,
        );
      }
    }
  }

  if (
    imported.examType === "objective" &&
    imported.incorrectMarks > imported.correctMarks &&
    imported.correctMarks > 0
  ) {
    warnings.push(
      `Warning: incorrectMarks (${imported.incorrectMarks}) exceeds correctMarks (${imported.correctMarks}).`,
    );
  }

  if (typeof input.answerKey === "string") {
    warnings.push(
      "Notice: `answerKey` was provided as a raw string instead of `answerKeyText`; automatically parsed into structured mappings.",
    );
  } else if (
    input.answerKey &&
    typeof input.answerKey === "object" &&
    Object.keys(input.answerKey).length > 5 &&
    Object.keys(input.answerKey).every((k, idx) => k === String(idx))
  ) {
    warnings.push(
      "Warning: `answerKey` arrived as a character-indexed object and was healed into `answerKeyText`.",
    );
  }

  if (
    imported.examType === "objective" &&
    !Object.keys(imported.answerKey || {}).length &&
    !Object.keys(imported.explanations || {}).length
  ) {
    warnings.push(
      "No answer key or explanations were supplied; objective auto-grading may be unavailable.",
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
