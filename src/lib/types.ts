import type { PaperStream } from "./paperStream";

export type ExamType = "objective" | "subjective";
export type ExamCategory = "prelims" | "mains";
export type CutoffType = "percentage" | "marks";

export interface ParsedQuestion {
  citation?: import("./caSources").CaSource & {
    relevance: string;
    evidence: string;
  };
  questionNo: number;
  text: string;
  /** Empty for a cloze/free-text question. */
  options: Record<string, string>; // e.g. { A: "...", B: "...", C: "...", D: "..." }
  matchingItems?: MatchingItem[];
  matchingHeaders?: {
    left: string;
    right: string;
  };
  answer?: string;
  explanation?: string;
  subject?: string;
  chapter?: string;
  topic?: string;
  paperStream?: PaperStream;
  optionalName?: string;
  wordLimit?: number;
  maxMarks?: number;
  previousYears?: string; // e.g. "2017, 2021" for multi-year repetition
}

export interface MatchingItem {
  label: string;
  left: string;
  rightLabel: string;
  right: string;
}

export interface QuestionPaper {
  id: string;
  year: string;
  category: ExamCategory; // 'prelims' | 'mains'
  examType: ExamType; // 'objective' | 'subjective'
  subject: string; // 'GS I', 'GS II CSAT', 'Essay', 'GS I (Mains)', etc.
  paperStream?: PaperStream;
  optionalName?: string;
  subjectiveScope?: "full" | "sectional" | "unit";
  includeInSubjectiveDashboard?: boolean;
  label: string;
  title?: string;
  totalQuestions: number; // 100 for GS1, 80 for GS2, 20 for Mains
  totalMarks: number; // 200 for GS1/GS2, 250 for Mains
  correctMarks: number; // 2.0 for GS1, 2.5 for GS2, 0 for subjective
  incorrectMarks: number; // 0.667 for GS1, 0.833 for GS2, 0 for subjective
  timeMinutes: number; // 120 for Prelims, 180 for Mains
  qpUrl: string;
  akUrl?: string;
  exsUrl?: string;
  answerKeyText?: string;
  answerKey: Record<number, string>;
  explanations?: Record<number, string>;
  isCustom?: boolean;
  userId?: string;
  markdownContent?: string;
  parsedQuestions?: ParsedQuestion[];
  instructions?: string[];
  cutoffEnabled?: boolean;
  cutoffType?: CutoffType;
  cutoffValue?: number;
  createdAt?: string; // ISO timestamp when the paper was uploaded/added
}

export type ConfidenceLevel = "sure" | "50-50" | "guess" | "elimination";
export type SubjectiveAssessment =
  "strong" | "partial" | "needs-work" | "no-attempt";

export interface QuestionAnswer {
  citation?: ParsedQuestion["citation"];
  questionNo: number;
  selected: string | null;
  correctAnswer?: string;
  isCorrect?: boolean | null;
  mistakeCause?: string;
  confidence?: ConfidenceLevel;
  flagged?: boolean;
  reviewed?: boolean;
  reviewedAt?: string;
  subjectiveAssessment?: SubjectiveAssessment;
  subjectiveMarks?: number;
  maxMarks?: number;
  note?: string;
  evaluationComment?: string;
  evaluationSource?: "mcp" | "ai" | "manual";
  evaluationUpdatedAt?: string;
  explanation?: string;
  questionText?: string;
  options?: Record<string, string>;
  timeSpentSeconds?: number;
  changesCount?: number;
  answerHistory?: string[];
  submissionFileUrl?: string;
  submissionFileName?: string;
  subject?: string;
  chapter?: string;
  topic?: string;
  previousYears?: string;
}

export interface Attempt {
  id: string;
  userId?: string;
  paperId: string;
  paperLabel: string;
  category: ExamCategory;
  examType: ExamType;
  paperStream?: PaperStream;
  optionalName?: string;
  mode: "practice" | "mock";
  startedAt: string;
  finishedAt?: string;
  totalQuestions: number;
  totalMarks: number;
  correctMarks: number;
  incorrectMarks: number;
  timeMinutes: number;
  durationSeconds: number;
  overtimeSeconds?: number;
  answered: number;
  correct: number;
  partial?: number;
  incorrect: number;
  unattempted: number;
  score: number;
  maxScore: number;
  percentagePct?: number;
  accuracyPct: number;
  cutoffEnabled?: boolean;
  cutoffType?: CutoffType;
  cutoffValue?: number;
  avgTimePerQuestion?: number;
  avgTimeCorrect?: number;
  avgTimeIncorrect?: number;
  alteredCount?: number;
  alteredHarmCount?: number;
  alteredBenefitCount?: number;
  answers: Record<number, QuestionAnswer>;
  generalNotes?: string;
  userSubmissionPdfUrl?: string; // For subjective Mains handwritten answers
  userSubmissionPageUrls?: string[]; // Multiple page images when handwritten copy uploaded as photos
  idleTimeSeconds?: number; // Reading instructions, cover page & non-question buffer time
  includeInSubjectiveDashboard?: boolean;
}

export type ActivePage =
  | "dashboard"
  | "papers"
  | "session"
  | "history"
  | "upload"
  | "syllabus"
  | "attempt-detail";

export interface ExamShuffleState {
  enabled: boolean;
  /** Original question numbers in display order (length = totalQuestions). */
  questionOrder: number[];
  /** Maps original questionNo -> shuffled original option keys (e.g. ["C", "A", "D", "B"]). */
  optionOrderByQuestion: Record<number, string[]>;
  seed?: string;
}

export interface ActiveSessionDraft {
  paperId: string;
  paperLabel: string;
  mode: "practice" | "mock";
  currentQuestion: number | null;
  answers: Record<number, QuestionAnswer>;
  elapsedSeconds: number;
  qTimeSpent: Record<number, number>;
  idleTimeSeconds?: number;
  pausedAt: string;
  isExited?: boolean;
  shuffleState?: ExamShuffleState;
}

export type AppNotificationType = "result" | "paper" | "session" | "system";

export interface AppNotification {
  id: string;
  type: AppNotificationType;
  title: string;
  message: string;
  createdAt: string;
  href?: string;
  read: boolean;
}

export interface SyllabusItem {
  id: string;
  title: string;
  paperId?: string;
  parentId?: string | null;
  sourceKey?: string;
  topicKey?: string;
  dueDate?: string;
  completed: boolean;
  notes?: string;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export type RevisionProvider =
  "gemini" | "openai" | "anthropic" | "groq" | "custom";

export type RevisionContextMode = "topic" | "paper" | "open";

export type PrepStage = "prelims" | "mains" | "optional" | "csat" | "concept";

export type ResponseFormat =
  | "crisp_notes"
  | "mains_blueprint"
  | "prelims_drill"
  | "mermaid_map"
  | "first_principles";

export interface RevisionAttemptSummary {
  score: number;
  totalMarks: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  accuracy: number;
  completedAt?: string;
  wrongQuestions?: Array<{
    questionNo: number;
    text: string;
    studentSelected?: string;
    correctAnswer?: string;
  }>;
}

export interface RevisionContext {
  mode: RevisionContextMode;
  stage?: PrepStage;
  format?: ResponseFormat;
  optionalSubject?: string;
  topic?: string;
  subject?: string;
  chapter?: string;
  paperId?: string;
  paperTitle?: string;
  questionNo?: number;
  question?: ParsedQuestion;
  userAnswer?: QuestionAnswer;
  attemptId?: string;
  attemptSummary?: RevisionAttemptSummary;
}

export interface RevisionMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: string;
  contextSnapshot?: Partial<RevisionContext>;
  isError?: boolean;
}

export interface RevisionSession {
  id: string;
  title: string;
  context: RevisionContext;
  messages: RevisionMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface RevisionProviderConfig {
  provider: RevisionProvider;
  apiKey: string;
  model?: string;
  customEndpoint?: string;
  customName?: string;
}
