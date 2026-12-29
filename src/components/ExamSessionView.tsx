"use client";

import { signedMarks } from "../lib/markDisplay";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  separatePractice,
  readPractice,
  savePractice,
  clearPractice,
} from "../lib/parallelPractice";
import { useRouter } from "next/navigation";
import {
  QuestionPaper,
  Attempt,
  QuestionAnswer,
  ActiveSessionDraft,
  ConfidenceLevel,
  SubjectiveAssessment,
  ExamShuffleState,
} from "../lib/types";
import {
  canShufflePaper,
  createExamShuffleState,
  getAdjacentOriginalQuestion,
  getDisplayPositionForQuestion,
  getQuestionOrderList,
  getVisualOptionLabel,
} from "../lib/shuffleUtils";
import { isEphemeralPracticePaper } from "../lib/retestUtils";
import {
  formatTimeSeconds,
  parseAnswerKeyDetailed,
  getStandardTimeMinutes,
  getPaperDisplayTitle,
  getAttemptPercentage,
  SUBJECTIVE_ASSESSMENT_META,
  isCsatPaper,
} from "../lib/defaults";
import {
  saveActiveDraft,
  clearActiveDraft,
  getActiveDraft,
  getCustomPapers,
} from "../lib/storage";
import {
  hydratePaperParsedQuestions,
  parseMarkdownHeader,
} from "../lib/markdownPaperParser";
import {
  computeSubjectiveAttemptMetrics,
  getExplicitSubjectiveQuestionMaxMarks,
  getSubjectiveQuestionMaxMarks,
  getSubjectiveQuestionScoredMarks,
  getSubjectiveScopeLabel,
  inferSubjectiveTestScope,
  isAttemptIncludedInSubjectiveDashboard,
  isSubjectiveQuestionAttempted,
  SUBJECTIVE_SUBMISSION_RULES,
} from "../lib/subjective";
import { uploadSubmissionFiles } from "../lib/submissionUpload";
import { saveUserDraftToSupabase } from "../lib/supabase";
import dynamic from "next/dynamic";
import { useApp } from "../context/AppContext";
import { ConfidencePicker } from "./ConfidencePicker";
import { InteractiveQuestionCard } from "./InteractiveQuestionCard";
import { HtmlExplanation } from "./HtmlExplanation";
const DetailedSolutionModal = dynamic(
  () =>
    import("./DetailedSolutionModal").then((m) => m.DetailedSolutionModal),
  { ssr: false },
);
const ConfirmationModal = dynamic(
  () => import("./ConfirmationModal").then((m) => m.ConfirmationModal),
  { ssr: false },
);
const PdfViewer = dynamic(
  () => import("./PdfViewer").then((m) => m.PdfViewer),
  { ssr: false },
);
const KeyboardShortcutsModal = dynamic(
  () =>
    import("./KeyboardShortcutsModal").then((m) => m.KeyboardShortcutsModal),
  { ssr: false },
);
import {
  getProviderVault,
  getRevisionConfig,
  PROVIDER_INFO,
  RevisionProvider,
} from "../lib/revisionAi";
import {
  Clock,
  Flag,
  CheckCircle2,
  XCircle,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  Edit3,
  UploadCloud,
  FileUp,
  FileText,
  Loader2,
  AlertTriangle,
  Bookmark,
  Pause,
  Play,
  Save,
  ArrowLeft,
  ArrowRight,
  Maximize2,
  Minimize2,
  RotateCcw,
  Lightbulb,
  Keyboard,
  X,
  Grid3X3,
} from "lucide-react";

interface ExamSessionViewProps {
  paper: QuestionPaper;
  mode: "practice" | "mock";
  initialDraft?: ActiveSessionDraft | null;
  defaultShuffle?: boolean;
  onFinish: (attempt: Attempt) => void | Promise<void>;
  onExit: () => void;
}

const subjectiveAssessmentOptions: SubjectiveAssessment[] = [
  "strong",
  "partial",
  "needs-work",
];

export function ExamSessionView({
  paper,
  mode,
  initialDraft,
  defaultShuffle = false,
  onFinish,
  onExit,
}: ExamSessionViewProps) {
  const router = useRouter();
  const { currentUser, attempts } = useApp();

  const isolated = separatePractice(paper.id);
  const owner = currentUser?.id || "guest";
  const closing = useRef(false);
  const clearExamDraft = () => {
    if (isolated) clearPractice(owner, paper.id);
    else clearActiveDraft();
  };
  const effectiveDraft = useMemo(() => {
    if (
      initialDraft &&
      initialDraft.paperId === paper.id &&
      initialDraft.mode === mode
    ) {
      return initialDraft;
    }
    if (isolated) return readPractice(owner, paper.id);
    const local = typeof window !== "undefined" ? getActiveDraft() : null;
    if (local && local.paperId === paper.id && local.mode === mode) {
      return local;
    }
    return null;
  }, [initialDraft, paper.id, mode, isolated, owner]);

  const effectivePaper = useMemo<QuestionPaper>(() => {
    let p = { ...paper };
    if (
      (!p.parsedQuestions || p.parsedQuestions.length === 0) &&
      !p.markdownContent &&
      (p.qpUrl?.startsWith("local://") || p.id.startsWith("custom_md_"))
    ) {
      const local = getCustomPapers().find((cp) => cp.id === p.id);
      if (local) {
        p = {
          ...local,
          ...p,
          parsedQuestions:
            p.parsedQuestions && p.parsedQuestions.length > 0
              ? p.parsedQuestions
              : local.parsedQuestions,
          markdownContent: p.markdownContent || local.markdownContent,
        };
      }
    }
    const hydratedQs = hydratePaperParsedQuestions(p);
    if (hydratedQs !== p.parsedQuestions) {
      p = { ...p, parsedQuestions: hydratedQs };
    }
    if ((!p.instructions || p.instructions.length === 0) && p.markdownContent) {
      p.instructions = parseMarkdownHeader(p.markdownContent).instructions;
    }
    return p;
  }, [paper]);

  const [currentQuestion, setCurrentQuestion] = useState<number | null>(() => {
    return effectiveDraft?.currentQuestion ?? null;
  });
  const [shuffleState, setShuffleState] = useState<ExamShuffleState | null>(
    () => effectiveDraft?.shuffleState ?? null,
  );
  const [shuffleEnabled, setShuffleEnabled] = useState<boolean>(() =>
    Boolean(effectiveDraft?.shuffleState?.enabled ?? defaultShuffle),
  );
  const isReattemptPaper = useMemo(
    () => attempts.some((a) => a.paperId === paper.id),
    [attempts, paper.id],
  );
  const paperCanShuffle = useMemo(
    () =>
      canShufflePaper(effectivePaper) &&
      (isReattemptPaper ||
        defaultShuffle ||
        isEphemeralPracticePaper(effectivePaper)),
    [effectivePaper, isReattemptPaper, defaultShuffle],
  );
  const [answers, setAnswers] = useState<Record<number, QuestionAnswer>>(() => {
    if (
      effectiveDraft?.answers &&
      Object.keys(effectiveDraft.answers).length > 0
    ) {
      return effectiveDraft.answers;
    }
    return {};
  });
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(() => {
    return effectiveDraft?.elapsedSeconds || 0;
  });
  const [idleTimeSeconds, setIdleTimeSeconds] = useState<number>(() => {
    return effectiveDraft?.idleTimeSeconds || 0;
  });
  const [qTimeSpent, setQTimeSpent] = useState<Record<number, number>>(() => {
    return effectiveDraft?.qTimeSpent || {};
  });
  const [filterMode, setFilterMode] = useState<
    "all" | "attempted" | "unattempted" | "flagged"
  >("all");
  const [showNoteBox, setShowNoteBox] = useState(false);
  const [showFinishConfirm, setShowFinishConfirm] = useState<boolean>(false);
  const [isSubmittingExam, setIsSubmittingExam] = useState<boolean>(false);
  const handleFinishExamRef = useRef<() => void>(() => {});
  const [solutionModalOpen, setSolutionModalOpen] = useState<boolean>(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);
  const [paletteViewMode, setPaletteViewMode] = useState<"grid" | "omr">(
    "grid",
  );
  const [fontScale, setFontScale] = useState<"normal" | "large" | "xlarge">(
    () => {
      if (typeof localStorage !== "undefined") {
        const stored = localStorage.getItem("exam_prep_font_scale");
        if (stored === "normal" || stored === "large" || stored === "xlarge") {
          return stored;
        }
      }
      return "normal";
    },
  );

  const handleFontScaleChange = (scale: "normal" | "large" | "xlarge") => {
    setFontScale(scale);
    try {
      localStorage.setItem("exam_prep_font_scale", scale);
    } catch {}
  };
  const [mobileTab, setMobileTab] = useState<"paper" | "split" | "questions">(
    "paper",
  );
  const [splitPercent, setSplitPercent] = useState<number>(65);
  const [isResizingSplit, setIsResizingSplit] = useState<boolean>(false);
  const splitContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isResizingSplit) return;

    const updateSplitFromClientX = (clientX: number) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rawPercent = ((clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(78, Math.max(30, rawPercent));
      setSplitPercent(Math.round(clamped * 10) / 10);
    };

    const handlePointerMove = (e: PointerEvent) => {
      updateSplitFromClientX(e.clientX);
    };
    const handlePointerUp = () => {
      setIsResizingSplit(false);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [isResizingSplit]);
  const [isMobilePaletteOpen, setIsMobilePaletteOpen] =
    useState<boolean>(false);
  const [isMobileScratchpadOpen, setIsMobileScratchpadOpen] =
    useState<boolean>(false);
  const [scratchpadDragOffsetY, setScratchpadDragOffsetY] = useState<number>(0);
  const [isScratchpadDragging, setIsScratchpadDragging] =
    useState<boolean>(false);
  const scratchpadDragStartYRef = useRef<number | null>(null);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [revealedAnswers, setRevealedAnswers] = useState<
    Record<number, boolean>
  >({});
  const [sessionExplanations, setSessionExplanations] = useState<
    Record<number, string>
  >(() => {
    if (paper.explanations && Object.keys(paper.explanations).length > 0) {
      return paper.explanations;
    }
    if (paper.answerKeyText) {
      return parseAnswerKeyDetailed(paper.answerKeyText).explanations;
    }
    return {};
  });

  // Subjective (Mains) handwritten scan & upload state
  const [showSubjectiveIntroModal, setShowSubjectiveIntroModal] =
    useState<boolean>(() => paper.examType === "subjective");
  const [includeInSubjectiveDashboard, setIncludeInSubjectiveDashboard] =
    useState<boolean>(() =>
      isAttemptIncludedInSubjectiveDashboard(undefined, paper),
    );
  const [isScanUploadPhase, setIsScanUploadPhase] = useState<boolean>(false);
  const [userSubmissionFile, setUserSubmissionFile] = useState<File | null>(
    null,
  );
  const [submissionFiles, setSubmissionFiles] = useState<File[]>([]);
  const [isEvaluatingBooklet, setIsEvaluatingBooklet] =
    useState<boolean>(false);
  const [bookletEvalError, setBookletEvalError] = useState<string | null>(null);
  const evalAbortControllerRef = useRef<AbortController | null>(null);
  const timeUpUploadTriggeredRef = useRef<boolean>(false);

  const handleAbortBookletEvaluation = useCallback(() => {
    if (evalAbortControllerRef.current) {
      evalAbortControllerRef.current.abort();
      evalAbortControllerRef.current = null;
    }
    setIsEvaluatingBooklet(false);
  }, []);
  const [providerVault, setProviderVault] = useState<Record<string, string>>(
    () => (typeof window !== "undefined" ? getProviderVault() : {}),
  );
  const [aiEvalProvider, setAiEvalProvider] = useState<RevisionProvider>(() => {
    if (typeof window === "undefined") return "gemini";
    const vault = getProviderVault();
    const active = getRevisionConfig()?.provider;
    const visionProviders: RevisionProvider[] = [
      "gemini",
      "openai",
      "anthropic",
    ];
    if (active && visionProviders.includes(active) && vault[active]?.trim()) {
      return active;
    }
    const first = visionProviders.find((p) => Boolean(vault[p]?.trim()));
    return first || "gemini";
  });
  useEffect(() => {
    if (isScanUploadPhase) {
      const vault = getProviderVault();
      setProviderVault(vault);
      setBookletEvalError(null);
      const hasPdf = submissionFiles.some((f) => f.type === "application/pdf");
      const eligible: RevisionProvider[] = hasPdf
        ? ["gemini", "openai", "anthropic"]
        : ["gemini", "openai", "anthropic", "groq"];
      if (
        !vault[aiEvalProvider]?.trim() ||
        !eligible.includes(aiEvalProvider)
      ) {
        const next = eligible.find((p) => Boolean(vault[p]?.trim()));
        if (next) setAiEvalProvider(next);
      }
    }
  }, [isScanUploadPhase, submissionFiles, aiEvalProvider]);
  const [fullBookletUrl, setFullBookletUrl] = useState<string | undefined>(
    undefined,
  );
  const [fullBookletPageUrls, setFullBookletPageUrls] = useState<string[]>([]);

  const [showExitConfirm, setShowExitConfirm] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [leftViewMode, setLeftViewMode] = useState<"interactive" | "pdf">(
    "interactive",
  );
  const [autoAdvance, setAutoAdvance] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("exam_prep_auto_advance") === "true";
  });
  const hasUserInteractedRef = useRef(false);

  // Local draft for the scratchpad note box — prevents per-keystroke
  // writes to global `answers` state (and the resulting Supabase calls).
  // The draft is flushed to `answers` on blur or when the question changes.
  const [noteDraft, setNoteDraft] = useState<string>("");
  // Refs hold the live draft value and the last-flushed value without
  // causing re-renders or effect dependency issues.
  const noteDraftRef = useRef<string>("");
  const noteDraftSavedRef = useRef<string>("");
  // Stable ref to `answers` so the note-load effect reads the latest map
  // without being listed as a dependency (avoids resetting on every MCQ click).
  const answersRef = useRef(answers);
  useEffect(() => {
    answersRef.current = answers;
  });
  // Stable ref to `setAnswers` used by the pre-navigate flush below.
  const setAnswersRef = useRef(setAnswers);
  useEffect(() => {
    setAnswersRef.current = setAnswers;
  }, [setAnswers]);

  const markUserInteraction = () => {
    hasUserInteractedRef.current = true;
  };

  // Flush any pending scratchpad draft for qNo into global answers state.
  // Uses refs so it can be called inside navigateToQuestion without
  // capturing a stale answers closure.
  const flushNoteDraftForQ = (qNo: number | null) => {
    if (qNo === null) return;
    const draft = noteDraftRef.current;
    const lastSaved = noteDraftSavedRef.current;
    if (draft === lastSaved) return;
    noteDraftSavedRef.current = draft;
    hasUserInteractedRef.current = true;
    setAnswersRef.current((prev) => {
      const current = prev[qNo] || { questionNo: qNo, selected: null };
      return { ...prev, [qNo]: { ...current, note: draft } };
    });
  };

  const navigateToQuestion = (
    next: number | null | ((current: number | null) => number | null),
  ) => {
    // Flush scratchpad note before leaving the current question.
    flushNoteDraftForQ(currentQuestion);
    markUserInteraction();
    setCurrentQuestion(next);
  };

  const setExamPaused = (paused: boolean) => {
    markUserInteraction();
    setIsPaused(paused);
  };

  // Load the stored note into local draft whenever the active question changes.
  // Flushing is handled by navigateToQuestion and the onBlur handler, so this
  // effect only READS from answers (via answersRef) and never writes.
  useEffect(() => {
    const nextNote =
      currentQuestion !== null
        ? (answersRef.current[currentQuestion]?.note ?? "")
        : "";
    setNoteDraft(nextNote);
    noteDraftRef.current = nextNote;
    noteDraftSavedRef.current = nextNote;
  }, [currentQuestion]);

  // Mobile Touch Swipe Navigation (Swipe left -> Next, Swipe right -> Prev)
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(
    null,
  );

  const handleTouchStart = (e: React.TouchEvent) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable)
    ) {
      return;
    }
    const touch = e.touches[0];
    touchStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      time: Date.now(),
    };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const touch = e.changedTouches[0];
    const deltaX = touch.clientX - touchStartRef.current.x;
    const deltaY = touch.clientY - touchStartRef.current.y;
    const deltaTime = Date.now() - touchStartRef.current.time;
    touchStartRef.current = null;

    // Swift swipe (<650ms), significant horizontal displacement (>45px), dominating vertical scroll (>1.3x)
    if (
      deltaTime < 650 &&
      Math.abs(deltaX) > 45 &&
      Math.abs(deltaX) > Math.abs(deltaY) * 1.3
    ) {
      if (deltaX < 0) {
        // Swipe Left: Next question
        if (currentQuestion === null) {
          navigateToQuestion(
            getQuestionOrderList(shuffleState, paper.totalQuestions)[0] ?? 1,
          );
        } else {
          const nextQ = getAdjacentOriginalQuestion(
            shuffleState,
            currentQuestion,
            1,
            paper.totalQuestions,
          );
          if (nextQ !== null) navigateToQuestion(nextQ);
        }
      } else {
        // Swipe Right: Previous question
        if (currentQuestion !== null) {
          const prevQ = getAdjacentOriginalQuestion(
            shuffleState,
            currentQuestion,
            -1,
            paper.totalQuestions,
          );
          if (prevQ !== null) navigateToQuestion(prevQ);
        }
      }
    }
  };

  useEffect(() => {
    const handleSettingsChange = () => {
      try {
        const val = localStorage.getItem("exam_prep_auto_advance") === "true";
        setAutoAdvance(val);
      } catch {}
    };
    window.addEventListener("exam-settings-changed", handleSettingsChange);
    window.addEventListener("storage", handleSettingsChange);
    return () => {
      window.removeEventListener("exam-settings-changed", handleSettingsChange);
      window.removeEventListener("storage", handleSettingsChange);
    };
  }, []);

  const toggleAutoAdvance = () => {
    const newVal = !autoAdvance;
    setAutoAdvance(newVal);
    try {
      localStorage.setItem("exam_prep_auto_advance", String(newVal));
      window.dispatchEvent(new Event("exam-settings-changed"));
    } catch {}
  };

  const resumeButtonRef = useRef<HTMLButtonElement | null>(null);

  // Auto-request fullscreen for Mock Exam mode
  useEffect(() => {
    if (mode === "mock" && typeof document !== "undefined") {
      const enterFull = async () => {
        try {
          if (
            !document.fullscreenElement &&
            document.documentElement.requestFullscreen
          ) {
            await document.documentElement.requestFullscreen();
            setIsFullscreen(true);
          }
        } catch {
          // Browser security policy might require explicit user gesture
        }
      };
      enterFull();
    }

    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () =>
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, [mode]);

  // Keep focus on resume button whenever exam paused modal opens
  useEffect(() => {
    if (isPaused) {
      const timer = setTimeout(() => {
        resumeButtonRef.current?.focus();
      }, 40);
      return () => clearTimeout(timer);
    }
  }, [isPaused]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        if (document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
          setIsFullscreen(true);
        }
      } else {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
          setIsFullscreen(false);
        }
      }
    } catch {}
  };

  const handleAttemptExit = () => {
    if (mode === "mock") {
      setShowExitConfirm(true);
    } else {
      // Practice mode: allow smooth direct exit
      onExit();
    }
  };

  const handleConfirmExit = useCallback(() => {
    setShowExitConfirm(false);
    // When user exits mock test midway, it is NOT counted in attempts
    closing.current = true;
    clearExamDraft();
    onExit();
  }, [clearExamDraft, onExit]);

  const timeLimitMinutes =
    paper.timeMinutes || getStandardTimeMinutes(paper.category, paper.examType);
  const totalTimeSeconds = timeLimitMinutes * 60;
  const isPractice = mode === "practice";
  const isSubjective = paper.examType === "subjective";
  const isMarkdownPaper = Boolean(
    effectivePaper.markdownContent ||
    effectivePaper.qpUrl?.startsWith("local://") ||
    effectivePaper.parsedQuestions?.length,
  );
  const interactiveVisible = Boolean(
    effectivePaper.parsedQuestions?.length &&
    (leftViewMode === "interactive" ||
      !effectivePaper.qpUrl ||
      effectivePaper.qpUrl.startsWith("local://")),
  );
  const isSubjectiveScanPaper = isSubjective && !isMarkdownPaper;

  // In Practice mode, user can surpass time limit, tracking extra time
  const isOvertime = isPractice && elapsedSeconds > totalTimeSeconds;
  const overtimeSeconds = isOvertime ? elapsedSeconds - totalTimeSeconds : 0;
  const remainingSeconds = Math.max(0, totalTimeSeconds - elapsedSeconds);

  // 10% remaining check (for mock countdown, or practice when approaching limit or exceeding)
  const isTimeCritical =
    isOvertime ||
    (totalTimeSeconds > 0 && remainingSeconds <= totalTimeSeconds * 0.1);

  // Helper to reliably retrieve correct answer for any question
  const getCorrectAnswerForQ = useCallback(
    (qNo: number): string | undefined => {
      const k = paper.answerKey;
      let val = k ? k[qNo] || k[String(qNo)] : undefined;
      if (!val && effectivePaper.parsedQuestions) {
        val = effectivePaper.parsedQuestions.find(
          (q) => q.questionNo === qNo,
        )?.answer;
      }
      if (!val && answersRef.current[qNo]?.correctAnswer) {
        val = answersRef.current[qNo].correctAnswer;
      }
      if (!val && paper.answerKeyText) {
        const parsed = parseAnswerKeyDetailed(paper.answerKeyText);
        val = parsed.answers[qNo];
      }
      if (!val && (paper.explanations?.[qNo] || sessionExplanations[qNo])) {
        const exp = (paper.explanations?.[qNo] ||
          sessionExplanations[qNo])!.trim();
        const ansMatch = exp.match(
          /^(?:Answer|Ans|Key|Reference|Correct\s*Answer)\s*[:\-]\s*([^\n\.]+)/i,
        );
        if (ansMatch) {
          val = ansMatch[1].trim();
        } else if (!exp.includes("\n") && exp.length <= 120) {
          val = exp;
        }
      }
      return val ? String(val).trim() : undefined;
    },
    [
      paper.answerKey,
      paper.answerKeyText,
      paper.explanations,
      sessionExplanations,
      effectivePaper.parsedQuestions,
    ],
  );

  // Initialize questions unless resuming from draft
  useEffect(() => {
    const draftAnswers = effectiveDraft?.answers;
    if (draftAnswers && Object.keys(draftAnswers).length > 0) {
      setAnswers((prev) => {
        // If prev already has active selections or notes, preserve them
        const hasExisting = Object.values(prev).some(
          (a) => a.selected !== null || (a.note && a.note.trim().length > 0),
        );
        if (hasExisting) return prev;
        return draftAnswers;
      });
      return;
    }

    setAnswers((prev) => {
      // If questions are already initialized in state, do not overwrite!
      if (Object.keys(prev).length >= paper.totalQuestions) {
        return prev;
      }
      const initial: Record<number, QuestionAnswer> = {};
      for (let i = 1; i <= paper.totalQuestions; i++) {
        if (prev[i]) {
          initial[i] = prev[i];
          continue;
        }
        const rawCorrect = paper.answerKey
          ? paper.answerKey[i] || paper.answerKey[String(i)]
          : undefined;
        const correct = rawCorrect
          ? String(rawCorrect).toUpperCase().trim()
          : undefined;
        initial[i] = {
          questionNo: i,
          selected: null,
          correctAnswer: correct,
          isCorrect: null,
          flagged: false,
          confidence: undefined,
          note: "",
          timeSpentSeconds: 0,
          changesCount: 0,
          answerHistory: [],
        };
      }
      return initial;
    });
  }, [paper, effectiveDraft, mode]);

  // Robust answer key & explanation hydration effect: fetches/parses if empty, attaches to answers & sessionExplanations
  useEffect(() => {
    const ensureAnswerKey = async () => {
      let activeKey = paper.answerKey;
      if (paper.answerKeyText) {
        const detailed = parseAnswerKeyDetailed(paper.answerKeyText);
        if (!activeKey || Object.keys(activeKey).length === 0) {
          activeKey = detailed.answers;
        }
        if (Object.keys(detailed.explanations).length > 0) {
          setSessionExplanations((prev) => ({
            ...detailed.explanations,
            ...prev,
          }));
        }
      } else if (paper.akUrl) {
        try {
          const res = await fetch(paper.akUrl);
          if (res.ok) {
            const text = await res.text();
            const detailed = parseAnswerKeyDetailed(text);
            if (!activeKey || Object.keys(activeKey).length === 0) {
              activeKey = detailed.answers;
            }
            if (Object.keys(detailed.explanations).length > 0) {
              setSessionExplanations((prev) => ({
                ...detailed.explanations,
                ...prev,
              }));
            }
          }
        } catch (e) {
          console.warn("Could not fetch answer key:", e);
        }
      }

      if (activeKey && Object.keys(activeKey).length > 0) {
        setAnswers((prev) => {
          const next = { ...prev };
          let changed = false;
          for (let q = 1; q <= paper.totalQuestions; q++) {
            const raw = activeKey[q] || activeKey[String(q)];
            const correct = raw ? String(raw).toUpperCase().trim() : undefined;
            if (correct && (!next[q] || next[q].correctAnswer !== correct)) {
              changed = true;
              const selected = next[q]?.selected || null;
              next[q] = {
                questionNo: q,
                selected,
                flagged: false,
                note: "",
                timeSpentSeconds: 0,
                changesCount: 0,
                answerHistory: [],
                ...next[q],
                correctAnswer: correct,
                isCorrect: selected
                  ? selected.toUpperCase().trim() === correct
                  : null,
              };
            }
          }
          return changed ? next : prev;
        });
      }
    };

    ensureAnswerKey();
  }, [paper]);

  // Continuous timer + Mock question time tracker (freezes when paused)
  useEffect(() => {
    if (isScanUploadPhase || isPaused) return;

    const timer = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);

      // In Mock Mode ONLY: track time taken on active question or idle/overview time
      if (mode === "mock" && !isSubjectiveScanPaper) {
        if (currentQuestion !== null) {
          setQTimeSpent((prev) => ({
            ...prev,
            [currentQuestion]: (prev[currentQuestion] || 0) + 1,
          }));
        } else {
          setIdleTimeSeconds((prev) => prev + 1);
        }
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [
    mode,
    currentQuestion,
    isScanUploadPhase,
    isPaused,
    isSubjectiveScanPaper,
  ]);

  // In Mock Mode, auto-finish if strict time runs out
  useEffect(() => {
    if (
      mode === "mock" &&
      totalTimeSeconds > 0 &&
      remainingSeconds <= 0 &&
      !isScanUploadPhase &&
      !isPaused
    ) {
      if (isSubjective || isSubjectiveScanPaper) {
        if (!timeUpUploadTriggeredRef.current) {
          timeUpUploadTriggeredRef.current = true;
          setIsPaused(true);
          setIsScanUploadPhase(true);
        }
      } else {
        handleFinishExam();
      }
    }
  }, [
    remainingSeconds,
    mode,
    totalTimeSeconds,
    isScanUploadPhase,
    isPaused,
    isSubjective,
    isSubjectiveScanPaper,
  ]);

  const isClozeQuestion = useCallback(
    (questionNo: number | null) => {
      if (questionNo === null) return false;
      if (isSubjective) return false;
      const question = effectivePaper.parsedQuestions?.find(
        (parsedQuestion) => parsedQuestion.questionNo === questionNo,
      );
      if (question && Object.keys(question.options || {}).length === 0)
        return true;
      const ans = answers[questionNo];
      if (
        ans?.selected &&
        ans.selected.length > 1 &&
        !["A", "B", "C", "D"].includes(ans.selected.trim().toUpperCase()) &&
        ans.selected !== "attempted"
      ) {
        return true;
      }
      return false;
    },
    [effectivePaper.parsedQuestions, answers, isSubjective],
  );

  // Answer selection handler (Objective)
  const handleSelectOption = useCallback(
    (qNo: number, option: string) => {
      markUserInteraction();
      let wasDeselecting = false;

      setAnswers((prev) => {
        const current = prev[qNo] || {
          questionNo: qNo,
          selected: null,
          confidence: undefined,
          changesCount: 0,
          answerHistory: [],
        };

        const prevSelected = current.selected;
        const isUnselecting = prevSelected === option;
        wasDeselecting = isUnselecting;
        const newSelected = isUnselecting ? null : option;

        const rawCorrect = getCorrectAnswerForQ(qNo);
        const correct = rawCorrect
          ? rawCorrect.toUpperCase().trim()
          : undefined;

        let isCorrect: boolean | null = null;
        if (newSelected && correct) {
          isCorrect = newSelected.toUpperCase().trim() === correct;
        }

        // Track response alteration ONLY in Mock mode
        let changesCount = current.changesCount || 0;
        let answerHistory = current.answerHistory
          ? [...current.answerHistory]
          : [];

        if (mode === "mock") {
          if (prevSelected && newSelected && prevSelected !== newSelected) {
            changesCount += 1;
            answerHistory.push(newSelected);
          } else if (!prevSelected && newSelected) {
            answerHistory.push(newSelected);
          }
        }

        return {
          ...prev,
          [qNo]: {
            ...current,
            selected: newSelected,
            correctAnswer: correct,
            isCorrect,
            confidence: current.confidence,
            changesCount,
            answerHistory,
          },
        };
      });

      // Auto-advance remains available for Mock mode, and is also available for
      // Markdown papers during Practice mode.
      if (
        (mode === "mock" || (mode === "practice" && isMarkdownPaper)) &&
        autoAdvance &&
        !wasDeselecting
      ) {
        const nextQ = getAdjacentOriginalQuestion(
          shuffleState,
          qNo,
          1,
          paper.totalQuestions,
        );
        if (nextQ !== null) setCurrentQuestion(nextQ);
      }
    },
    [
      mode,
      isMarkdownPaper,
      autoAdvance,
      paper.totalQuestions,
      getCorrectAnswerForQ,
      shuffleState,
    ],
  );

  // Answer handler for Markdown cloze/free-text questions ONLY.
  const handleUpdateAnswer = useCallback(
    (qNo: number, answer: string) => {
      // Guard: Cloze answers only apply to cloze (free-text) questions.
      // MCQs must only be answered through handleSelectOption.
      if (!isClozeQuestion(qNo)) return;

      markUserInteraction();
      setAnswers((prev) => {
        const current = prev[qNo] || {
          questionNo: qNo,
          selected: null,
          confidence: undefined,
          changesCount: 0,
          answerHistory: [],
        };
        const prevSelected = current.selected;
        const newSelected = answer.trim() ? answer : null;

        // If unchanged, do not mutate state
        if (prevSelected === newSelected) {
          return prev;
        }

        const rawCorrect = getCorrectAnswerForQ(qNo);
        return {
          ...prev,
          [qNo]: {
            ...current,
            selected: newSelected,
            correctAnswer: rawCorrect,
            isCorrect: null,
            subjectiveAssessment: undefined,
          },
        };
      });
    },
    [
      isClozeQuestion,
      getCorrectAnswerForQ,
      sessionExplanations,
      paper.explanations,
    ],
  );

  const handleSetConfidence = (qNo: number, confidence: ConfidenceLevel) => {
    markUserInteraction();
    setAnswers((prev) => {
      const current = prev[qNo] || {
        questionNo: qNo,
        selected: null,
      };
      const activeConf = current.confidence;
      return {
        ...prev,
        [qNo]: {
          ...current,
          confidence: activeConf === confidence ? undefined : confidence,
        },
      };
    });
  };

  const handleClearSelection = (qNo: number) => {
    markUserInteraction();
    setAnswers((prev) => {
      const current = prev[qNo] || {
        questionNo: qNo,
        selected: null,
      };
      return {
        ...prev,
        [qNo]: {
          ...current,
          selected: null,
          isCorrect: null,
          confidence: undefined,
        },
      };
    });
  };

  // Flag toggle handler
  const handleToggleFlag = (qNo: number) => {
    markUserInteraction();
    setAnswers((prev) => {
      const current = prev[qNo] || { questionNo: qNo, selected: null };
      return {
        ...prev,
        [qNo]: {
          ...current,
          flagged: !current.flagged,
        },
      };
    });
  };

  // Keyboard navigation shortcuts for exam session
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // 1. Fullscreen Shortcuts
      // Full screen - cmd + f (or ctrl + f)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        if (typeof document !== "undefined") {
          if (
            !document.fullscreenElement &&
            document.documentElement.requestFullscreen
          ) {
            document.documentElement.requestFullscreen().catch(() => {});
          } else if (document.fullscreenElement && document.exitFullscreen) {
            document.exitFullscreen().catch(() => {});
          }
        }
        return;
      }

      // Exit full screen - Esc (bind to full-screen exit only)
      if (e.key === "Escape") {
        if (typeof document !== "undefined" && document.fullscreenElement) {
          e.preventDefault();
          document.exitFullscreen().catch(() => {});
          return;
        }
        if (showShortcutsModal) {
          setShowShortcutsModal(false);
          return;
        }
        if (showFinishConfirm && !isSubmittingExam) {
          setShowFinishConfirm(false);
          return;
        }
      }

      // Quit exam without saving - cmd/ctrl + q
      // Note: macOS browsers may reserve Cmd+Q at the OS/app level unless running as a PWA or Ctrl+Q.
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === "q"
      ) {
        if (!isSubmittingExam) {
          e.preventDefault();
          e.stopPropagation();
          handleConfirmExit();
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      const activeEl =
        typeof document !== "undefined"
          ? (document.activeElement as HTMLElement | null)
          : null;
      const isEditableEl = (el: HTMLElement | null) => {
        if (!el) return false;
        const tag = el.tagName?.toUpperCase();
        return (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          el.isContentEditable ||
          el.getAttribute("role") === "textbox"
        );
      };
      const isInputOrTextarea = isEditableEl(target) || isEditableEl(activeEl);

      // In input or textarea:
      if (isInputOrTextarea) {
        // Exit from scratch book or cloze input: cmd + s (saves values and blurs)
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          e.stopPropagation();
          if (currentQuestion !== null) {
            flushNoteDraftForQ(currentQuestion);
          }
          target.blur();
          return;
        }
        // Submit / finish exam: cmd/ctrl + enter even while focused in a text box
        if (
          (e.metaKey || e.ctrlKey) &&
          (e.key === "Enter" || e.key === "Return") &&
          !isPaused &&
          !showFinishConfirm &&
          !showShortcutsModal &&
          !solutionModalOpen &&
          !isScanUploadPhase &&
          !(isSubjective && showSubjectiveIntroModal)
        ) {
          e.preventDefault();
          target.blur();
          if (currentQuestion !== null) {
            flushNoteDraftForQ(currentQuestion);
          }
          if (isSubjective || isSubjectiveScanPaper) {
            setIsScanUploadPhase(true);
          } else {
            setShowFinishConfirm(true);
          }
          return;
        }
        // Do not intercept regular typing
        return;
      }

      // Resume test - cmd + return (when paused)
      if (isPaused) {
        if (
          (e.metaKey || e.ctrlKey) &&
          (e.key === "Enter" || e.key === "Return")
        ) {
          e.preventDefault();
          setExamPaused(false);
          return;
        }
        return;
      }

      // Submit / finish exam - cmd/ctrl + enter (opens review / scan upload phase)
      if (
        (e.metaKey || e.ctrlKey) &&
        (e.key === "Enter" || e.key === "Return")
      ) {
        if (
          !showFinishConfirm &&
          !showShortcutsModal &&
          !solutionModalOpen &&
          !isScanUploadPhase &&
          !(isSubjective && showSubjectiveIntroModal) &&
          !isSubmittingExam
        ) {
          e.preventDefault();
          if (currentQuestion !== null) {
            flushNoteDraftForQ(currentQuestion);
          }
          if (isSubjective || isSubjectiveScanPaper) {
            setIsScanUploadPhase(true);
          } else {
            setShowFinishConfirm(true);
          }
        }
        return;
      }

      if (e.metaKey || e.ctrlKey) return;

      const key = e.key.toUpperCase();

      // Pauses the practice or Mock exam - P (must not be focused in scratch pad or text area)
      if (key === "P" && !e.altKey) {
        if (!showShortcutsModal && !showFinishConfirm && !solutionModalOpen) {
          e.preventDefault();
          setExamPaused(true);
          return;
        }
      }

      if (e.key === "?" || (key === "H" && !e.altKey)) {
        e.preventDefault();
        setShowShortcutsModal((prev) => !prev);
        return;
      }

      // Allow finalizing the submission review screen via Enter/Return
      if (showFinishConfirm) {
        if (
          (e.key === "Enter" || e.key === "Return") &&
          !e.altKey &&
          !e.shiftKey &&
          !isSubmittingExam &&
          !(target && target.closest("button, a, select, input, textarea"))
        ) {
          e.preventDefault();
          handleFinishExamRef.current();
        }
        return;
      }

      if (
        showShortcutsModal ||
        solutionModalOpen ||
        (isSubjective && showSubjectiveIntroModal)
      ) {
        return;
      }

      if (currentQuestion === null) {
        if (
          (e.key === "Enter" || e.key === "Return") &&
          !e.altKey &&
          !e.shiftKey &&
          !(target && target.closest("button, a, select"))
        ) {
          e.preventDefault();
          navigateToQuestion(1);
        }
        return;
      }

      // Focus on scratch book - s
      if (key === "S" && !e.altKey) {
        e.preventDefault();
        setShowNoteBox(true);
        setTimeout(() => {
          const scratchpadEl = document.getElementById(
            `scratchpad-textarea-${currentQuestion}`,
          ) as HTMLTextAreaElement | null;
          if (scratchpadEl) {
            scratchpadEl.focus();
            scratchpadEl.scrollIntoView({
              behavior: "smooth",
              block: "center",
            });
          }
        }, 30);
        return;
      }

      // Focus on Text area (Cloze Questions) - t
      if (key === "T" && !e.altKey) {
        if (isClozeQuestion(currentQuestion)) {
          e.preventDefault();
          const clozeEl = (document.getElementById(
            `cloze-answer-${currentQuestion}`,
          ) ||
            document.getElementById(
              `cloze-answer-control-${currentQuestion}`,
            )) as HTMLTextAreaElement | null;
          if (clozeEl) {
            clozeEl.focus();
            clozeEl.scrollIntoView({ behavior: "smooth", block: "center" });
          }
          return;
        }
      }

      // Options selection (A, B, C, D) - only for questions that have options (never cloze)
      if (["A", "B", "C", "D"].includes(key) && !e.altKey) {
        if (!isClozeQuestion(currentQuestion)) {
          e.preventDefault();
          handleSelectOption(currentQuestion, key);
          return;
        }
      }

      const matchesFilter = (qNo: number) => {
        if (filterMode === "all") return true;
        const a = answers[qNo];
        if (filterMode === "flagged") return Boolean(a?.flagged);
        const answered = !a
          ? false
          : isClozeQuestion(qNo)
            ? Boolean(a.selected?.trim() && a.selected !== "attempted")
            : !isSubjective
              ? Boolean(a.selected && a.selected.trim().length > 0)
              : isSubjectiveQuestionAttempted(
                  a,
                  Boolean(fullBookletUrl || submissionFiles.length > 0),
                );
        if (filterMode === "attempted") return answered;
        if (filterMode === "unattempted") return !answered;
        return true;
      };

      // Previous Question: ArrowLeft or J (J is to the left of K)
      if (e.key === "ArrowLeft" || key === "J") {
        e.preventDefault();
        const order = getQuestionOrderList(shuffleState, paper.totalQuestions);
        const curIdx = order.indexOf(currentQuestion);
        if (filterMode === "all") {
          if (curIdx > 0) {
            navigateToQuestion(order[curIdx - 1]);
          }
        } else {
          for (let i = curIdx - 1; i >= 0; i--) {
            if (matchesFilter(order[i])) {
              navigateToQuestion(order[i]);
              break;
            }
          }
        }
        return;
      }

      // Next Question: ArrowRight or K (K is to the right of J)
      if (e.key === "ArrowRight" || key === "K") {
        e.preventDefault();
        const order = getQuestionOrderList(shuffleState, paper.totalQuestions);
        const curIdx = order.indexOf(currentQuestion);
        if (filterMode === "all") {
          if (curIdx >= 0 && curIdx < order.length - 1) {
            navigateToQuestion(order[curIdx + 1]);
          }
        } else {
          for (let i = curIdx + 1; i < order.length; i++) {
            if (matchesFilter(order[i])) {
              navigateToQuestion(order[i]);
              break;
            }
          }
        }
        return;
      }

      // Clear answer: Backspace or Delete
      if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        handleClearSelection(currentQuestion);
        return;
      }

      // Flag question: F
      if (key === "F" && !e.altKey) {
        e.preventDefault();
        handleToggleFlag(currentQuestion);
        return;
      }

      // Confidence tags: 1 (Sure), 2 (50:50), 3 (Elimination), 4 (Guess)
      if (["1", "2", "3", "4"].includes(e.key) && !e.altKey) {
        e.preventDefault();
        const confMap: Record<string, ConfidenceLevel> = {
          "1": "sure",
          "2": "50-50",
          "3": "elimination",
          "4": "guess",
        };
        const conf = confMap[e.key];
        if (conf) handleSetConfidence(currentQuestion, conf);
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    currentQuestion,
    paper.totalQuestions,
    isPaused,
    showShortcutsModal,
    showFinishConfirm,
    isSubmittingExam,
    isScanUploadPhase,
    solutionModalOpen,
    isSubjective,
    isSubjectiveScanPaper,
    showSubjectiveIntroModal,
    isClozeQuestion,
    filterMode,
    answers,
    fullBookletUrl,
    submissionFiles.length,
    handleSelectOption,
    navigateToQuestion,
    handleClearSelection,
    handleToggleFlag,
    handleSetConfidence,
    flushNoteDraftForQ,
    handleConfirmExit,
  ]);

  // Real-time automatic persistence to localStorage, Supabase & server
  const persistSessionDraft = useCallback(
    (overrides?: Partial<ActiveSessionDraft>) => {
      // Guard against saving an empty state over valid stored progress
      const answersEntries = Object.values(answers);
      if (
        answersEntries.length === 0 ||
        (!hasUserInteractedRef.current && !overrides)
      ) {
        return;
      }

      const draft: ActiveSessionDraft = {
        paperId: paper.id,
        paperLabel: paper.label,
        mode,
        currentQuestion,
        answers,
        elapsedSeconds,
        qTimeSpent,
        idleTimeSeconds,
        pausedAt: isPaused ? new Date().toISOString() : "",
        isExited: false,
        shuffleState: shuffleState ?? undefined,
        ...overrides,
      };
      // Local storage keeps the current tab resilient. Authenticated users
      // sync the cross-device draft through Supabase below.
      if (closing.current) return;
      if (isolated) {
        if (!savePractice(owner, draft))
          console.warn("Could not save local practice progress");
        return;
      }
      saveActiveDraft(draft);

      if (currentUser?.id) {
        saveUserDraftToSupabase(draft, currentUser.id).catch((e) =>
          console.warn("Supabase draft sync error:", e),
        );
      }
    },
    [
      paper.id,
      paper.label,
      isolated,
      owner,
      mode,
      currentQuestion,
      answers,
      elapsedSeconds,
      qTimeSpent,
      idleTimeSeconds,
      isPaused,
      currentUser?.id,
      shuffleState,
    ],
  );

  // Keep a stable reference for background persistence. The draft callback
  // includes timer state, so its identity changes every second. Effects that
  // depend directly on it would otherwise schedule a server request every
  // second instead of only when the user changes the draft.
  const persistSessionDraftRef = useRef(persistSessionDraft);
  useEffect(() => {
    persistSessionDraftRef.current = persistSessionDraft;
  }, [persistSessionDraft]);

  // Save immediately on navigation/pause events, but debounce answer/note
  // keystrokes so rapid typing (cloze answer, scratchpad notes) does not
  // fire a Supabase + localStorage write on every character.
  useEffect(() => {
    if (!hasUserInteractedRef.current) return;
    persistSessionDraftRef.current();
  }, [currentQuestion, isPaused]);

  useEffect(() => {
    if (!hasUserInteractedRef.current) return;
    const timer = setTimeout(() => {
      persistSessionDraftRef.current();
    }, 1500);
    return () => clearTimeout(timer);
  }, [answers]);

  // Protect against accidental refresh, browser close, or tab exit
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!hasUserInteractedRef.current) return;
      persistSessionDraftRef.current();
      e.preventDefault();
      e.returnValue =
        "Exam in progress. Your progress and notes are saved, but are you sure you want to refresh?";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);

  // Save draft session and exit to resume later
  const handleSaveDraftAndExit = () => {
    markUserInteraction();
    persistSessionDraft({
      isExited: true,
      pausedAt: new Date().toISOString(),
    });
    onExit();
  };

  // Subjective Question status toggling (Attempted, Review, Unattempted)
  const handleToggleSubjectiveAttempt = (qNo: number) => {
    markUserInteraction();
    setAnswers((prev) => {
      const current = prev[qNo] || { questionNo: qNo, selected: null };
      const newSelected = current.selected === "attempted" ? null : "attempted";
      return {
        ...prev,
        [qNo]: {
          ...current,
          selected: newSelected,
          subjectiveAssessment: newSelected
            ? current.subjectiveAssessment
            : undefined,
        },
      };
    });
  };

  const handleSetSubjectiveAssessment = (
    qNo: number,
    assessment: SubjectiveAssessment,
  ) => {
    markUserInteraction();
    setAnswers((prev) => {
      const current = prev[qNo] || { questionNo: qNo, selected: null };
      return {
        ...prev,
        [qNo]: {
          ...current,
          selected: current.selected || "attempted",
          subjectiveAssessment: assessment,
        },
      };
    });
  };

  const handleClearSubjectiveStatus = (qNo: number) => {
    markUserInteraction();
    setAnswers((prev) => ({
      ...prev,
      [qNo]: {
        ...(prev[qNo] || { questionNo: qNo }),
        selected: null,
        flagged: false,
        subjectiveAssessment: undefined,
      },
    }));
  };

  // Computed counts & status
  const isQuestionAnswered = (q?: QuestionAnswer) => {
    if (!q) return false;
    if (isClozeQuestion(q.questionNo)) {
      return Boolean(q.selected?.trim() && q.selected !== "attempted");
    }
    if (!isSubjective)
      return Boolean(q.selected && q.selected.trim().length > 0);
    return isSubjectiveQuestionAttempted(
      q,
      Boolean(fullBookletUrl || submissionFiles.length > 0),
    );
  };

  const allAnswerValues = Object.values(answers);
  const attemptedCount = allAnswerValues.filter((a) =>
    isQuestionAnswered(a),
  ).length;
  const flaggedCount = allAnswerValues.filter((a) => a.flagged).length;
  const sureCount = allAnswerValues.filter(
    (a) => a.confidence === "sure",
  ).length;
  const fiftyFiftyCount = allAnswerValues.filter(
    (a) => a.confidence === "50-50",
  ).length;
  const eliminationCount = allAnswerValues.filter(
    (a) => a.confidence === "elimination",
  ).length;
  const guessCount = allAnswerValues.filter(
    (a) => a.confidence === "guess",
  ).length;

  const unattemptedCount = paper.totalQuestions - attemptedCount;
  const alteredCount = allAnswerValues.filter(
    (a) => (a.changesCount || 0) > 0,
  ).length;

  // Filtered question numbers for the grid (respects active shuffle order)
  const filteredQuestionNumbers = getQuestionOrderList(
    shuffleState,
    paper.totalQuestions,
  ).filter((qNo) => {
    const a = answers[qNo];
    if (filterMode === "attempted") return isQuestionAnswered(a);
    if (filterMode === "unattempted") return !isQuestionAnswered(a);
    if (filterMode === "flagged") return a?.flagged;
    return true;
  });

  // Finish exam calculations
  const handleFinishExam = async (
    submissionPdfBlobUrl?: string,
    aiResult?: {
      answersOverride?: Record<number, QuestionAnswer>;
      overallFeedback?: string;
      pageUrls?: string[];
    },
  ) => {
    if (isSubmittingExam) return;
    setIsSubmittingExam(true);

    try {
      closing.current = true;
      if (!isolated) clearExamDraft();
      const sourceAnswers = aiResult?.answersOverride || answers;
      const resolvedPageUrls =
        aiResult?.pageUrls && aiResult.pageUrls.length > 0
          ? aiResult.pageUrls
          : fullBookletPageUrls.length > 0
            ? fullBookletPageUrls
            : undefined;
      const resolvedSubmissionUrl = submissionPdfBlobUrl || fullBookletUrl;
      const hasAnySubmission = Boolean(
        resolvedSubmissionUrl ||
        (resolvedPageUrls && resolvedPageUrls.length > 0),
      );

      let correctCount = 0;
      let incorrectCount = 0;
      let alteredCount = 0;
      let alteredHarmCount = 0;
      let alteredBenefitCount = 0;
      let partialCount = 0;
      const subjectiveMarksPerQuestion =
        isSubjective && paper.totalQuestions > 0
          ? paper.totalMarks / paper.totalQuestions
          : 0;

      let timeCorrectSum = 0;
      let timeIncorrectSum = 0;

      const finalAnswers: Record<number, QuestionAnswer> = {};

      for (let i = 1; i <= paper.totalQuestions; i++) {
        const a = sourceAnswers[i] || { questionNo: i, selected: null };
        const rawCorrect = getCorrectAnswerForQ(i);
        const correctAns = rawCorrect
          ? rawCorrect.toUpperCase().trim()
          : undefined;
        const spentSecs = mode === "mock" ? qTimeSpent[i] || 0 : 0;

        let isCorrect: boolean | null = null;
        const subjectiveAssessment = a.subjectiveAssessment;
        let subjectiveMarks = a.subjectiveMarks;
        const isCloze = isClozeQuestion(i);
        const qMeta = effectivePaper.parsedQuestions?.find(
          (pq) => pq.questionNo === i,
        );
        const explanation =
          sessionExplanations[i] ||
          paper.explanations?.[i] ||
          qMeta?.explanation;

        const explicitQMax = isSubjective
          ? getExplicitSubjectiveQuestionMaxMarks(i, effectivePaper)
          : undefined;
        const qMaxMarks = isSubjective
          ? getSubjectiveQuestionMaxMarks(
              i,
              effectivePaper,
              subjectiveMarksPerQuestion,
              explicitQMax,
            )
          : subjectiveMarksPerQuestion;

        if (isCloze) {
          // Cloze questions are free-text responses; keep Pending unless graded.
          if (a.selected && a.selected.trim()) {
            if (a.subjectiveAssessment === "strong") {
              correctCount++;
              isCorrect = true;
              timeCorrectSum += spentSecs;
            } else if (a.subjectiveAssessment === "partial") {
              partialCount++;
              isCorrect = null;
            } else if (a.subjectiveAssessment === "needs-work") {
              incorrectCount++;
              isCorrect = false;
              subjectiveMarks = 0;
              timeIncorrectSum += spentSecs;
            } else {
              isCorrect = null;
            }
          }
        } else if (isSubjective) {
          // Subjective answers use assessment tags + numeric marks only (never isCorrect right/wrong flags)
          isCorrect = null;
          const qAttempted = isSubjectiveQuestionAttempted(a, hasAnySubmission);
          if (a.subjectiveMarks !== undefined) {
            subjectiveMarks = getSubjectiveQuestionScoredMarks({
              maxMarks: qMaxMarks,
              explicitMaxMarks: explicitQMax,
              assessment: a.subjectiveAssessment,
              subjectiveMarks: a.subjectiveMarks,
              isAttempted: qAttempted,
            });
          } else if (qAttempted && a.subjectiveAssessment) {
            subjectiveMarks = getSubjectiveQuestionScoredMarks({
              maxMarks: qMaxMarks,
              explicitMaxMarks: explicitQMax,
              assessment: a.subjectiveAssessment,
              isAttempted: true,
            });
          }
        } else if (a.selected) {
          if (correctAns && a.selected.toUpperCase().trim() === correctAns) {
            correctCount++;
            isCorrect = true;
            timeCorrectSum += spentSecs;
          } else if (correctAns) {
            incorrectCount++;
            isCorrect = false;
            timeIncorrectSum += spentSecs;
          }
        }

        // Check alteration nuance in Mock mode (exclude cloze & subjective questions)
        if (
          mode === "mock" &&
          !isSubjective &&
          !isCloze &&
          a.changesCount &&
          a.changesCount > 0
        ) {
          alteredCount++;
          const history = a.answerHistory || [];
          if (history.length >= 2 && correctAns) {
            const initialChoice = history[0]?.toUpperCase().trim();
            const finalChoice = a.selected?.toUpperCase().trim();
            if (initialChoice === correctAns && finalChoice !== correctAns) {
              alteredHarmCount++;
            }
            if (initialChoice !== correctAns && finalChoice === correctAns) {
              alteredBenefitCount++;
            }
          }
        }

        const effectiveCorrectAnswer = isCloze
          ? rawCorrect || qMeta?.answer || undefined
          : isSubjective
            ? undefined
            : correctAns;

        const isEphemeralPaper =
          paper.id.startsWith("retest-") || paper.qpUrl?.startsWith("local://");

        finalAnswers[i] = {
          ...a,
          confidence: a.selected ? a.confidence : undefined,
          correctAnswer: effectiveCorrectAnswer,
          explanation: explanation || undefined,
          ...((isEphemeralPaper || isCorrect === false) && qMeta
            ? {
                questionText: a.questionText || qMeta.text,
                options: a.options || qMeta.options,
              }
            : {}),
          isCorrect,
          subjectiveAssessment,
          subjectiveMarks,
          ...(isSubjective && explicitQMax !== undefined
            ? { maxMarks: explicitQMax }
            : {}),
          timeSpentSeconds: spentSecs,
          citation: qMeta?.citation ?? a.citation,
          subject: a.subject || qMeta?.subject || undefined,
          chapter: a.chapter || qMeta?.chapter,
          topic: a.topic || qMeta?.topic || undefined,
          previousYears: a.previousYears || qMeta?.previousYears || undefined,
        };
      }

      const effectiveCorrectMarks = isSubjective
        ? 0
        : Number(paper.correctMarks) > 0
          ? Number(paper.correctMarks)
          : paper.totalQuestions > 0 && Number(paper.totalMarks) > 0
            ? Math.round(
                (Number(paper.totalMarks) / paper.totalQuestions) * 1000,
              ) / 1000
            : isCsatPaper(paper)
              ? 2.5
              : 2.0;

      const effectiveIncorrectMarks = isSubjective
        ? 0
        : paper.incorrectMarks !== undefined &&
            Number(paper.incorrectMarks) >= 0
          ? Number(paper.incorrectMarks)
          : isCsatPaper(paper)
            ? 0.833
            : 0.667;

      const subjMetrics = isSubjective
        ? computeSubjectiveAttemptMetrics(
            {
              answers: finalAnswers,
              totalQuestions: paper.totalQuestions,
              totalMarks: effectivePaper.totalMarks,
              maxScore: effectivePaper.totalMarks,
              userSubmissionPdfUrl: resolvedSubmissionUrl,
              userSubmissionPageUrls: resolvedPageUrls,
            },
            effectivePaper,
          )
        : null;

      const calculatedScore = subjMetrics
        ? subjMetrics.score
        : correctCount * effectiveCorrectMarks +
          partialCount * (effectiveCorrectMarks * 0.5) -
          incorrectCount * effectiveIncorrectMarks;
      const maxScore = subjMetrics
        ? subjMetrics.maxScore
        : Number(paper.totalMarks) > 0
          ? Number(paper.totalMarks)
          : paper.totalQuestions * effectiveCorrectMarks;
      const finalAnswered = subjMetrics ? subjMetrics.answered : attemptedCount;
      const finalUnattempted = subjMetrics
        ? subjMetrics.unattempted
        : unattemptedCount;
      const finalCorrect = subjMetrics ? subjMetrics.strongCount : correctCount;
      const finalPartial = subjMetrics
        ? subjMetrics.partialCount
        : partialCount;
      const finalIncorrect = subjMetrics
        ? subjMetrics.needsWorkCount
        : incorrectCount;
      const accuracyPct = subjMetrics
        ? subjMetrics.attemptYieldPct
        : finalAnswered > 0
          ? (finalCorrect / finalAnswered) * 100
          : 0;

      const activeQuestionSeconds = Math.max(
        0,
        elapsedSeconds - idleTimeSeconds,
      );
      const avgTimePerQuestion =
        finalAnswered > 0
          ? Math.round(activeQuestionSeconds / finalAnswered)
          : 0;
      const avgTimeCorrect =
        finalCorrect > 0 ? Math.round(timeCorrectSum / finalCorrect) : 0;
      const avgTimeIncorrect =
        finalIncorrect > 0 ? Math.round(timeIncorrectSum / finalIncorrect) : 0;

      const attempt: Attempt = {
        id: `attempt_${Date.now()}`,
        paperId: paper.id,
        paperLabel: paper.label,
        category: paper.category,
        examType: paper.examType,
        mode,
        startedAt: new Date(Date.now() - elapsedSeconds * 1000).toISOString(),
        finishedAt: new Date().toISOString(),
        totalQuestions: paper.totalQuestions,
        totalMarks: maxScore,
        correctMarks: effectiveCorrectMarks,
        incorrectMarks: effectiveIncorrectMarks,
        timeMinutes: timeLimitMinutes,
        durationSeconds: elapsedSeconds,
        idleTimeSeconds,
        overtimeSeconds: isOvertime ? overtimeSeconds : 0,
        answered: finalAnswered,
        correct: finalCorrect,
        partial: finalPartial,
        incorrect: finalIncorrect,
        unattempted: finalUnattempted,
        score: Math.round(calculatedScore * 100) / 100,
        maxScore: Math.round(maxScore * 100) / 100,
        percentagePct: getAttemptPercentage({
          score: calculatedScore,
          maxScore,
        }),
        accuracyPct: Math.round(accuracyPct * 10) / 10,
        cutoffEnabled: paper.cutoffEnabled,
        cutoffType: paper.cutoffType,
        cutoffValue: paper.cutoffValue,
        avgTimePerQuestion,
        avgTimeCorrect,
        avgTimeIncorrect,
        alteredCount,
        alteredHarmCount,
        alteredBenefitCount,
        answers: finalAnswers,
        generalNotes: aiResult?.overallFeedback || undefined,
        userSubmissionPdfUrl: resolvedSubmissionUrl,
        ...(resolvedPageUrls && resolvedPageUrls.length > 0
          ? { userSubmissionPageUrls: resolvedPageUrls }
          : {}),
        ...(isSubjective ? { includeInSubjectiveDashboard } : {}),
      };

      await Promise.resolve(onFinish(attempt));
    } catch (err) {
      closing.current = false;
      console.error("Failed to finish exam session:", err);
      setIsSubmittingExam(false);
    }
  };

  useEffect(() => {
    handleFinishExamRef.current = () => {
      void handleFinishExam();
    };
  });

  const currentQObj = (currentQuestion !== null
    ? answers[currentQuestion]
    : undefined) || {
    questionNo: currentQuestion || 1,
    selected: null,
    flagged: false,
    confidence: undefined,
    note: "",
  };
  const currentQuestionData =
    currentQuestion !== null
      ? effectivePaper.parsedQuestions?.find(
          (question) => question.questionNo === currentQuestion,
        )
      : undefined;
  const currentQuestionIsCloze = isClozeQuestion(currentQuestion);
  // A cloze question is free-text and has no option values. Keep
  // its answer out of MCQ-only UI and ensure option bubbles never appear.
  const currentQuestionHasOptions =
    !isSubjective &&
    !currentQuestionIsCloze &&
    (currentQuestionData
      ? Boolean(
          currentQuestionData.options &&
          Object.keys(currentQuestionData.options).length > 0,
        )
      : true);
  const currentQuestionExplanation =
    currentQuestion !== null
      ? effectivePaper.parsedQuestions?.find(
          (question) => question.questionNo === currentQuestion,
        )?.explanation ||
        sessionExplanations[currentQuestion] ||
        paper.explanations?.[currentQuestion]
      : undefined;

  return (
    <div className="exam-session-shell bg-slate-50 text-slate-800 font-sans">
      {/* Top Session Bar - Highly Responsive 2-Row Layout */}
      <div className="session-controls flex flex-col border-b border-slate-200 bg-white px-3 py-2 sm:px-4 sm:py-2.5 gap-2 shrink-0 shadow-2xs">
        {/* Top Row: Exit, Pause, Solution Key, Title & Mode, Continuous Timer, Finish Exam */}
        <div className="flex items-center justify-between gap-2">
          {/* Exit, Pause & Title */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              onClick={handleAttemptExit}
              className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors shrink-0 shadow-2xs cursor-pointer"
            >
              ← Exit
            </button>

            {/* Pause Feature Button */}
            <button
              onClick={() => setExamPaused(true)}
              title="Pause ongoing exam"
              className="flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100 transition-colors shrink-0 shadow-2xs"
            >
              <Pause className="h-3 w-3" />
              <span className="hidden xs:inline">Pause</span>
            </button>

            {/* Solution Key Shortcut Button */}
            {paper.exsUrl && (
              <button
                type="button"
                onClick={() => setSolutionModalOpen(true)}
                title="View Detailed Solution Key PDF"
                className="flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors shrink-0 shadow-2xs"
              >
                <BookOpen className="h-3 w-3" />
                <span className="hidden sm:inline">Solution Key</span>
              </button>
            )}

            <div className="min-w-0 ml-1">
              <h1 className="text-xs sm:text-sm font-bold text-slate-900 truncate max-w-[120px] xs:max-w-[170px] sm:max-w-xs md:max-w-md">
                {getPaperDisplayTitle(paper)}
              </h1>
              <span
                className={`block text-[9px] sm:text-[10px] font-semibold uppercase tracking-wider truncate ${
                  isPractice ? "text-emerald-700" : "text-indigo-700"
                }`}
              >
                {isPractice
                  ? "Practice Mode"
                  : `Mock Exam (${timeLimitMinutes}m)`}
              </span>
              {paper.id.startsWith("retest-ca-") && (
                <span className="block text-[10px] font-semibold text-amber-700 truncate">
                  AI quiz · Discarded on exit
                </span>
              )}
            </div>
          </div>

          {/* Timer & Finish Button */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Auto-Next Quick Toggle in Mock Mode and Markdown Practice */}
            {(mode === "mock" || (mode === "practice" && isMarkdownPaper)) &&
              !isSubjective && (
                <button
                  type="button"
                  onClick={toggleAutoAdvance}
                  title={
                    autoAdvance
                      ? "Auto-Next is ON: Automatically moves to next question after selecting an option. Click to turn OFF."
                      : "Auto-Next is OFF: Stays on question after selecting an option. Click to turn ON."
                  }
                  className={`hidden sm:flex items-center gap-1.5 rounded-xl border px-2 sm:px-2.5 py-1 text-xs font-semibold transition-all shadow-2xs cursor-pointer ${
                    autoAdvance
                      ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <ArrowRight
                    className={`h-3.5 w-3.5 ${autoAdvance ? "text-emerald-700" : "text-slate-400"}`}
                  />
                  <span className="hidden md:inline">Auto-Next:</span>
                  <span className="font-bold">
                    {autoAdvance ? "ON" : "OFF"}
                  </span>
                </button>
              )}

            {/* Fullscreen Toggle */}
            <button
              type="button"
              onClick={toggleFullscreen}
              title={
                isFullscreen
                  ? "Exit Fullscreen"
                  : "Enter Fullscreen (UPSC Exam Mode)"
              }
              className="hidden sm:flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors shadow-2xs cursor-pointer"
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5 text-slate-600" />
                  <span className="hidden md:inline">Exit Full</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5 text-slate-600" />
                  <span className="hidden md:inline">Fullscreen</span>
                </>
              )}
            </button>

            {/* Keyboard Shortcuts Guide Button */}
            <button
              type="button"
              onClick={() => setShowShortcutsModal(true)}
              title="Keyboard Shortcuts (?)"
              className="hidden sm:flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors shadow-2xs cursor-pointer"
            >
              <Keyboard className="h-3.5 w-3.5 text-slate-500" />
              <span className="hidden md:inline">Shortcuts</span>
              <kbd className="rounded bg-slate-100 px-1 py-0.2 font-mono text-[9px] font-bold text-slate-500">
                ?
              </kbd>
            </button>

            {/* Continuous Timer (HH:MM:SS format) */}
            <div
              className={`flex items-center gap-1.5 rounded-xl px-2.5 sm:px-3 py-1 font-mono text-xs sm:text-sm font-bold transition-all shadow-2xs ${
                isTimeCritical
                  ? "bg-rose-50 border border-rose-300 text-rose-700"
                  : "bg-slate-50 border border-slate-200 text-indigo-700"
              }`}
            >
              <Clock
                className={`h-3.5 w-3.5 sm:h-4 sm:w-4 ${isTimeCritical ? "text-rose-600" : "text-indigo-600"} shrink-0`}
              />
              {isPractice ? (
                isOvertime ? (
                  <span className="text-rose-600">
                    +{formatTimeSeconds(overtimeSeconds)}
                  </span>
                ) : (
                  <span>{formatTimeSeconds(remainingSeconds)}</span>
                )
              ) : (
                <span>{formatTimeSeconds(remainingSeconds)}</span>
              )}
            </div>

            <button
              disabled={isSubmittingExam}
              title={
                isSubjective
                  ? "Submit exam (⌘+Enter / Ctrl+Enter)"
                  : "Finish & review exam (⌘+Enter / Ctrl+Enter)"
              }
              aria-keyshortcuts="Meta+Enter Control+Enter"
              onClick={() => {
                if (isSubmittingExam) return;
                if (currentQuestion !== null) {
                  flushNoteDraftForQ(currentQuestion);
                }
                if (isSubjective || isSubjectiveScanPaper) {
                  setIsScanUploadPhase(true);
                } else {
                  setShowFinishConfirm(true);
                }
              }}
              className={`rounded-lg bg-indigo-600 px-3 sm:px-4 py-1 sm:py-1.5 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 transition-all shrink-0 flex items-center gap-1.5 ${
                isSubmittingExam
                  ? "opacity-60 cursor-not-allowed pointer-events-none"
                  : ""
              }`}
            >
              {isSubmittingExam && (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              )}
              <span>{isSubjective ? "Submit" : "Finish"}</span>
              <kbd className="hidden sm:inline-flex items-center rounded border border-white/30 bg-white/15 px-1 py-0.2 font-mono text-[10px] font-semibold leading-none text-white/95">
                ⌘↵
              </kbd>
            </button>
          </div>
        </div>

        {/* Second Row: Counters & Mobile/Tablet View Switcher */}
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
          {/* Status Counters */}
          <div className="exam-counts flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto text-xs font-semibold tabular-nums sm:gap-2.5">
            <div className="flex items-center gap-1.5 rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-emerald-900 shrink-0">
              <span className="h-2 w-2 rounded-full bg-emerald-600" />
              <span>
                Answered:{" "}
                <strong className="font-mono font-bold text-emerald-950">
                  {attemptedCount}
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-1.5 rounded-md bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-slate-800 shrink-0">
              <span className="h-2 w-2 rounded-full bg-slate-500" />
              <span>
                <span className="hidden lg:inline">Unanswered</span>
                <span className="lg:hidden">Left</span>:{" "}
                <strong className="font-mono font-bold text-slate-950">
                  {unattemptedCount}
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-1.5 rounded-md bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-amber-900 shrink-0">
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              <span>
                Flagged:{" "}
                <strong className="font-mono font-bold text-amber-950">
                  {flaggedCount}
                </strong>
              </span>
            </div>
          </div>

          {/* Mobile/Tablet Controls (< lg) */}
          <div
            className={
              interactiveVisible && currentQuestion !== null
                ? "hidden"
                : "flex lg:hidden items-center gap-1 shrink-0 text-[11px]"
            }
          >
            {isMarkdownPaper ? (
              <button
                type="button"
                onClick={() => setIsMobilePaletteOpen(true)}
                className="flex items-center gap-1 rounded-lg bg-indigo-50 border border-indigo-200 px-2.5 py-1 text-indigo-700 font-bold hover:bg-indigo-100 transition-colors shadow-2xs"
              >
                <Grid3X3 className="h-3.5 w-3.5" />
                <span>Palette ({paper.totalQuestions})</span>
              </button>
            ) : (
              <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                <button
                  onClick={() => setMobileTab("paper")}
                  className={`px-2 py-0.5 rounded-md font-semibold transition-all ${
                    mobileTab === "paper"
                      ? "bg-indigo-600 text-white shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  PDF
                </button>
                <button
                  onClick={() => setMobileTab("questions")}
                  className={`px-2 py-0.5 rounded-md font-semibold transition-all ${
                    mobileTab === "questions"
                      ? "bg-indigo-600 text-white shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Answers
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Layout */}
      <div
        ref={splitContainerRef}
        style={
          {
            "--exam-split-cols": `minmax(0, ${splitPercent}fr) 6px minmax(20rem, ${100 - splitPercent}fr)`,
          } as React.CSSProperties
        }
        className={`exam-session-main ${!isMarkdownPaper && mobileTab === "split" ? "is-split" : ""}`}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {/* Left Side: Interactive Markdown Question or PDF Viewer */}
        <div
          className={`exam-paper-pane w-full border-r border-slate-200 bg-slate-100 flex flex-col ${
            isMarkdownPaper
              ? "flex"
              : mobileTab === "paper"
                ? "flex"
                : mobileTab === "questions"
                  ? "hidden lg:flex"
                  : "flex"
          }`}
        >
          {effectivePaper.parsedQuestions &&
          effectivePaper.parsedQuestions.length > 0 ? (
            <div className="flex-1 flex flex-col min-h-0 bg-slate-50 overflow-hidden">
              {/* Optional switch if paper also has a valid external PDF */}
              {effectivePaper.qpUrl &&
                !effectivePaper.qpUrl.startsWith("local://") && (
                  <div className="bg-white border-b border-slate-200 px-4 py-2 flex items-center justify-between gap-2 shrink-0">
                    <span className="text-xs font-bold text-slate-700">
                      Presentation:
                    </span>
                    <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs">
                      <button
                        type="button"
                        onClick={() => setLeftViewMode("interactive")}
                        className={`px-2.5 py-1 rounded-md font-bold transition-all cursor-pointer ${
                          leftViewMode === "interactive"
                            ? "bg-indigo-600 text-white shadow-2xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Interactive questions
                      </button>
                      <button
                        type="button"
                        onClick={() => setLeftViewMode("pdf")}
                        className={`px-2.5 py-1 rounded-md font-bold transition-all cursor-pointer ${
                          leftViewMode === "pdf"
                            ? "bg-indigo-600 text-white shadow-2xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        PDF document
                      </button>
                    </div>
                  </div>
                )}

              {interactiveVisible ? (
                <InteractiveQuestionCard
                  paper={effectivePaper}
                  currentQuestion={currentQuestion}
                  currentAnswer={
                    currentQuestion !== null
                      ? answers[currentQuestion]
                      : undefined
                  }
                  mode={mode}
                  idleTimeSeconds={idleTimeSeconds}
                  fontScale={fontScale}
                  onSelectOption={handleSelectOption}
                  onUpdateAnswer={handleUpdateAnswer}
                  onClearOption={handleClearSelection}
                  onNavigateQuestion={navigateToQuestion}
                  onStartExam={() => {
                    if (paperCanShuffle && shuffleEnabled) {
                      const nextShuffle =
                        shuffleState?.enabled
                          ? shuffleState
                          : createExamShuffleState(effectivePaper, {
                              shuffleQuestions: true,
                              shuffleOptions: true,
                            });
                      setShuffleState(nextShuffle);
                      const firstQ = nextShuffle.questionOrder[0] ?? 1;
                      persistSessionDraft({
                        shuffleState: nextShuffle,
                        currentQuestion: firstQ,
                      });
                      navigateToQuestion(firstQ);
                    } else {
                      setShuffleState(null);
                      persistSessionDraft({
                        shuffleState: undefined,
                        currentQuestion: 1,
                      });
                      navigateToQuestion(1);
                    }
                  }}
                  shuffleState={shuffleState}
                  canShuffle={paperCanShuffle}
                  isReattempt={isReattemptPaper}
                  shuffleEnabled={shuffleEnabled}
                  onToggleShuffle={() => setShuffleEnabled((prev) => !prev)}
                  onToggleFlag={() =>
                    currentQuestion !== null &&
                    handleToggleFlag(currentQuestion)
                  }
                  onSetConfidence={handleSetConfidence}
                  onOpenPalette={() => setIsMobilePaletteOpen(true)}
                  onOpenScratchpad={() => setIsMobileScratchpadOpen(true)}
                  hasScratchpadNote={
                    currentQuestion !== null
                      ? Boolean(answers[currentQuestion]?.note)
                      : false
                  }
                />
              ) : (
                <PdfViewer
                  url={effectivePaper.qpUrl}
                  title={`${getPaperDisplayTitle(effectivePaper)} - Question Paper`}
                  className="w-full flex-1 min-h-0"
                />
              )}
            </div>
          ) : effectivePaper.qpUrl?.startsWith("local://") ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-slate-50 space-y-4">
              <div className="h-14 w-14 rounded-2xl bg-purple-100 border border-purple-200 flex items-center justify-center text-purple-700">
                <FileText className="h-7 w-7" />
              </div>
              <div className="max-w-md space-y-1.5">
                <h3 className="text-base font-bold text-slate-800">
                  Interactive Questionnaire Loading
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Questions are being loaded. If they do not appear, you can
                  check the questions in the Upload page.
                </p>
              </div>
              <button
                onClick={() => router.push("/papers?view=upload")}
                className="cursor-pointer px-4 py-2 rounded-xl bg-purple-600 text-white font-bold text-xs hover:bg-purple-700 shadow-xs"
              >
                Go to Upload Manager
              </button>
            </div>
          ) : (
            <PdfViewer
              url={effectivePaper.qpUrl}
              title={`${getPaperDisplayTitle(effectivePaper)} - Question Paper`}
              className="w-full flex-1 min-h-0"
            />
          )}

          {/* Quick-Answer Sticky Bar when viewing full-screen Paper on Mobile/Tablet */}
          {mobileTab === "paper" && !interactiveVisible && (
            <div className="lg:hidden shrink-0 bg-white">
              {currentQuestion !== null && currentQuestionHasOptions && (
                <div className="px-2 pt-2">
                  <ConfidencePicker
                    value={currentQObj.confidence}
                    onSelect={(level) =>
                      handleSetConfidence(currentQuestion, level)
                    }
                  />
                </div>
              )}
              <div className="exam-quick-bar lg:hidden sticky bottom-0 z-30 flex items-center justify-between bg-white/95 backdrop-blur-md border-t border-slate-200 p-2 gap-2 shadow-lg shrink-0">
                {currentQuestion === null ? (
                  <div className="flex items-center justify-between w-full gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[11px] sm:text-xs text-slate-700 font-medium truncate">
                        📖 Instructions / Reading Buffer
                      </span>
                      <span className="text-[10px] font-mono text-indigo-700 shrink-0 font-bold">
                        ⏱ {formatTimeSeconds(idleTimeSeconds)}
                      </span>
                    </div>
                    <button
                      onClick={() => navigateToQuestion(1)}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-bold text-xs flex items-center gap-1 shadow-xs hover:bg-indigo-700 shrink-0"
                    >
                      <span>Begin</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        aria-label="Previous question"
                        disabled={currentQuestion <= 1}
                        onClick={() =>
                          navigateToQuestion((prev) =>
                            Math.max(1, (prev || 1) - 1),
                          )
                        }
                        className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 disabled:opacity-40 shadow-2xs"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <span className="text-xs font-bold text-slate-900 px-1">
                        Q{currentQuestion}
                      </span>
                      <button
                        aria-label="Next question"
                        disabled={currentQuestion >= paper.totalQuestions}
                        onClick={() =>
                          navigateToQuestion((prev) =>
                            Math.min(paper.totalQuestions, (prev || 1) + 1),
                          )
                        }
                        className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 disabled:opacity-40 shadow-2xs"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Quick Options A, B, C, D */}
                    {currentQuestionHasOptions ? (
                      <div className="quick-options grid grid-cols-4 gap-2 flex-1">
                        {["A", "B", "C", "D"].map((opt) => {
                          const isSelected =
                            currentQObj.selected?.toUpperCase() === opt;
                          const correctAns =
                            getCorrectAnswerForQ(currentQuestion);
                          const isRevealed = revealedAnswers[currentQuestion];
                          const isCorrectChoice =
                            correctAns && opt === correctAns;

                          let s =
                            "bg-white border-slate-200 text-slate-800 hover:border-slate-400";
                          if (isSelected)
                            s =
                              "bg-indigo-600 border-indigo-600 text-white font-bold shadow-xs";

                          // Practice mode live feedback: red for wrong, green for correct!
                          if (isPractice) {
                            if (currentQObj.selected && correctAns) {
                              if (isSelected) {
                                s = isCorrectChoice
                                  ? "bg-emerald-600 border-emerald-600 text-white font-bold"
                                  : "bg-rose-600 border-rose-600 text-white font-bold";
                              } else if (isCorrectChoice) {
                                s =
                                  "bg-emerald-50 border-emerald-500 text-emerald-800 font-bold ring-1 ring-emerald-500";
                              }
                            } else if (isRevealed && isCorrectChoice) {
                              s =
                                "bg-emerald-50 border-emerald-500 text-emerald-800 font-bold ring-1 ring-emerald-500";
                            }
                          }
                          return (
                            <button
                              key={opt}
                              aria-pressed={isSelected}
                              onClick={() =>
                                handleSelectOption(currentQuestion, opt)
                              }
                              className={`h-9 rounded-lg border text-xs font-bold flex items-center justify-center transition-all ${s}`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <span className="text-[11px] text-indigo-700 font-medium truncate">
                        {isSubjective ? "Mains" : "Text"}
                      </span>
                    )}

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        aria-label="Flag question"
                        aria-pressed={!!currentQObj.flagged}
                        onClick={() => handleToggleFlag(currentQuestion)}
                        className={`p-1.5 rounded-lg border text-xs ${
                          currentQObj.flagged
                            ? "bg-amber-50 text-amber-800 border-amber-300"
                            : "bg-white border-slate-200 text-slate-600"
                        }`}
                      >
                        <Bookmark
                          className={`h-4 w-4 ${currentQObj.flagged ? "fill-amber-400" : ""}`}
                        />
                      </button>
                      <button
                        onClick={() => setMobileTab("questions")}
                        className="px-2 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-bold whitespace-nowrap"
                      >
                        Questions →
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Desktop Draggable Split Divider */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize paper and answer panels"
          title="Drag to resize panels (double-click to reset)"
          onPointerDown={(e) => {
            e.preventDefault();
            setIsResizingSplit(true);
          }}
          onDoubleClick={() => setSplitPercent(65)}
          className={`hidden lg:flex items-center justify-center w-[6px] cursor-col-resize select-none transition-colors group ${
            isResizingSplit
              ? "bg-indigo-500"
              : "bg-slate-200/80 hover:bg-indigo-400"
          }`}
        >
          <div
            className={`h-8 w-1 rounded-full transition-colors ${
              isResizingSplit
                ? "bg-white"
                : "bg-slate-400/70 group-hover:bg-white"
            }`}
          />
        </div>

        {isResizingSplit && (
          <div className="fixed inset-0 z-50 cursor-col-resize select-none" />
        )}

        {/* Right Side: Question and answer workspace */}
        <div
          className={`exam-question-pane w-full bg-slate-50/70 flex flex-col overflow-hidden ${
            isMarkdownPaper
              ? "hidden lg:flex"
              : mobileTab === "questions"
                ? "flex"
                : mobileTab === "paper"
                  ? "hidden lg:flex"
                  : "flex"
          }`}
        >
          {/* Active Question Top Card */}
          <div
            key={currentQuestion ?? "overview"}
            className="exam-question-content border-b border-slate-200 bg-white p-3.5 shadow-2xs sm:p-5"
          >
            {currentQuestion === null ? (
              <div className="space-y-4 py-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-base sm:text-lg font-bold text-slate-900">
                      Instructions & Paper Overview
                    </span>
                  </div>
                  <span className="rounded bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] sm:text-xs font-mono font-bold text-indigo-700">
                    ⏱ Buffer: {formatTimeSeconds(idleTimeSeconds)}
                  </span>
                </div>

                <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/60 p-3.5 sm:p-4 text-xs text-slate-700 space-y-2">
                  <p className="font-semibold text-slate-900">
                    📖 Reading instructions or scanning questions?
                  </p>
                  <p className="text-[11px] sm:text-xs text-slate-600 leading-relaxed">
                    Overall exam timer is active. Time spent before choosing a
                    question is recorded as{" "}
                    <strong>Instructions & Overview Time</strong>. Question 1
                    will{" "}
                    <span className="text-emerald-700 font-semibold">not</span>{" "}
                    be charged or inflated for this initial reading period.
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Click <strong>Start Question 1</strong> or tap any question
                    number in the palette below when you are ready to begin
                    answering.
                  </p>
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <button
                    onClick={() => navigateToQuestion(1)}
                    className="flex-1 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-xs hover:bg-indigo-700 transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Begin</span>
                    <ArrowRight className="h-4 w-4" />
                    <kbd className="hidden sm:inline-block rounded bg-indigo-500/80 border border-indigo-400/50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-50">
                      Enter
                    </kbd>
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    {!interactiveVisible && (
                      <span className="text-sm font-semibold text-slate-900">
                        Question {currentQuestion} of {paper.totalQuestions}
                      </span>
                    )}
                    {mode === "mock" && !isSubjective && (
                      <span className="rounded bg-slate-100 border border-slate-200 px-1.5 sm:px-2 py-0.5 text-[10px] sm:text-[11px] font-mono font-semibold text-indigo-700">
                        ⏱ {qTimeSpent[currentQuestion] || 0}s
                      </span>
                    )}

                    {/* Time-Trap Alert (>90s spent in Mock) */}
                    {mode === "mock" &&
                      !isSubjective &&
                      (qTimeSpent[currentQuestion] || 0) >= 90 && (
                        <span
                          className="flex items-center gap-1 rounded-full bg-amber-50 border border-amber-300 px-2 py-0.5 text-[10px] font-bold text-amber-800 animate-pulse"
                          title="Pacing Warning: Over 90s spent on this question. UPSC Prelims benchmark is 72s per question."
                        >
                          <AlertTriangle className="h-3 w-3 text-amber-600 shrink-0" />
                          <span className="hidden xs:inline">Time-Trap</span>{" "}
                          &gt;90s
                        </span>
                      )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {/* Reading Font Size Controls */}
                    <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => handleFontScaleChange("normal")}
                        title="Normal reading text size"
                        className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${
                          fontScale === "normal"
                            ? "bg-white text-blue-700 shadow-2xs"
                            : "text-slate-500 hover:text-slate-900"
                        }`}
                      >
                        A
                      </button>
                      <button
                        type="button"
                        onClick={() => handleFontScaleChange("large")}
                        title="Large reading text size"
                        className={`px-1.5 py-0.5 text-[11px] font-bold rounded ${
                          fontScale === "large"
                            ? "bg-white text-blue-700 shadow-2xs"
                            : "text-slate-500 hover:text-slate-900"
                        }`}
                      >
                        A+
                      </button>
                      <button
                        type="button"
                        onClick={() => handleFontScaleChange("xlarge")}
                        title="Extra large reading text size"
                        className={`px-1.5 py-0.5 text-xs font-bold rounded ${
                          fontScale === "xlarge"
                            ? "bg-white text-blue-700 shadow-2xs"
                            : "text-slate-500 hover:text-slate-900"
                        }`}
                      >
                        A++
                      </button>
                    </div>

                    {/* Solution Key Button in Header */}
                    {paper.exsUrl && (
                      <button
                        type="button"
                        onClick={() => setSolutionModalOpen(true)}
                        className="flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 transition-all shadow-2xs cursor-pointer active:scale-95"
                        title="View Official Solution Key / Booklet"
                      >
                        <BookOpen className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                        <span>Solution Key</span>
                      </button>
                    )}

                    {/* Buffer Mode - prominent amber pill button */}
                    <button
                      type="button"
                      onClick={() => navigateToQuestion(null)}
                      title="Switch to reading & overview buffer mode"
                      className="flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 px-3 py-1.5 text-xs font-bold transition-all shadow-2xs cursor-pointer active:scale-95"
                    >
                      <Clock className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                      <span>Buffer Mode</span>
                    </button>

                    {/* Flag for Review */}
                    <button
                      type="button"
                      onClick={() => handleToggleFlag(currentQuestion)}
                      title={
                        currentQObj.flagged
                          ? `Question is flagged for review (${flaggedCount} flagged)`
                          : `Flag question for later review (${flaggedCount} flagged)`
                      }
                      className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all border shadow-2xs cursor-pointer active:scale-95 ${
                        currentQObj.flagged
                          ? "bg-amber-500 border-amber-500 text-white shadow-xs ring-2 ring-amber-400/30"
                          : "border-slate-200 bg-white text-slate-700 hover:border-amber-300 hover:bg-amber-50/50"
                      }`}
                    >
                      <Bookmark
                        className={`h-3.5 w-3.5 shrink-0 ${
                          currentQObj.flagged
                            ? "fill-white text-white"
                            : "text-amber-600"
                        }`}
                      />
                      <span>{currentQObj.flagged ? "Flagged" : "Flag"}</span>
                      {flaggedCount > 0 && (
                        <span
                          className={`inline-flex items-center justify-center rounded-full px-1.5 py-0.2 text-xs font-mono font-bold tabular-nums ${
                            currentQObj.flagged
                              ? "bg-amber-600 text-white"
                              : "bg-amber-100 text-amber-900"
                          }`}
                        >
                          {flaggedCount}
                        </span>
                      )}
                    </button>

                    {/* Scratchpad Toggle Button (objective papers only; subjective papers use physical sheets) */}
                    {!isSubjective && (
                      <button
                        type="button"
                        onClick={() => setShowNoteBox(!showNoteBox)}
                        title="Open / close rough scratchpad for this question"
                        className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all border shadow-2xs cursor-pointer active:scale-95 ${
                          showNoteBox || currentQObj.note
                            ? "bg-indigo-600 border-indigo-600 text-white shadow-xs ring-2 ring-indigo-500/30"
                            : "border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/50"
                        }`}
                      >
                        <Edit3
                          className={`h-3.5 w-3.5 shrink-0 ${
                            showNoteBox || currentQObj.note
                              ? "text-white"
                              : "text-indigo-600"
                          }`}
                        />
                        <span>Scratchpad</span>
                        {currentQObj.note && (
                          <span
                            className={`inline-block h-2 w-2 rounded-full ${
                              showNoteBox ? "bg-amber-300" : "bg-indigo-600"
                            }`}
                          />
                        )}
                      </button>
                    )}

                    {/* Show Answer Toggle for Practice Mode */}
                    {isPractice &&
                      !isMarkdownPaper &&
                      !isSubjective &&
                      getCorrectAnswerForQ(currentQuestion) && (
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedAnswers((prev) => ({
                              ...prev,
                              [currentQuestion]: !prev[currentQuestion],
                            }))
                          }
                          className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all border shadow-2xs cursor-pointer active:scale-95 ${
                            revealedAnswers[currentQuestion]
                              ? "bg-emerald-600 border-emerald-600 text-white shadow-xs"
                              : "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                          }`}
                        >
                          <BookOpen className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {revealedAnswers[currentQuestion]
                              ? "Hide Answer"
                              : "See Right Answer"}
                          </span>
                        </button>
                      )}
                  </div>
                </div>

                {/* Elimination Certainty & Option Selection Section */}
                {currentQuestionHasOptions ? (
                  !interactiveVisible ? (
                    <div className="mt-3 space-y-3">
                      <ConfidencePicker
                        value={currentQObj.confidence}
                        onSelect={(level) =>
                          handleSetConfidence(currentQuestion, level)
                        }
                      />
                      {/* Answer Options A, B, C, D (hidden for Markdown papers; answer there is selected on the paper) */}
                      {!isMarkdownPaper && (
                        <div className="grid grid-cols-4 gap-2.5 sm:gap-3.5 pt-0.5">
                          {["A", "B", "C", "D"].map((opt) => {
                            const isSelected =
                              currentQObj.selected?.toUpperCase() === opt;
                            const correctAns =
                              getCorrectAnswerForQ(currentQuestion);
                            const isRevealed = revealedAnswers[currentQuestion];
                            const isCorrectChoice =
                              correctAns && opt === correctAns;

                            let btnContainerStyle =
                              "border-slate-300 bg-white text-slate-800 hover:border-indigo-400 hover:bg-indigo-50/40 hover:shadow-xs";

                            if (isSelected) {
                              btnContainerStyle =
                                "border-indigo-600 bg-indigo-600 text-white shadow-md ring-4 ring-indigo-500/20 scale-[1.02]";
                            }

                            // Practice mode live feedback: selected wrong is RED, correct is GREEN!
                            if (isPractice) {
                              if (currentQObj.selected && correctAns) {
                                if (isSelected) {
                                  if (isCorrectChoice) {
                                    btnContainerStyle =
                                      "border-emerald-600 bg-emerald-600 text-white shadow-md ring-4 ring-emerald-500/20 scale-[1.02]";
                                  } else {
                                    btnContainerStyle =
                                      "border-rose-600 bg-rose-600 text-white shadow-md ring-4 ring-rose-500/20 scale-[1.02]";
                                  }
                                } else if (isCorrectChoice) {
                                  btnContainerStyle =
                                    "border-2 border-emerald-500 bg-emerald-50 text-emerald-900 ring-4 ring-emerald-500/15";
                                }
                              } else if (isRevealed && isCorrectChoice) {
                                btnContainerStyle =
                                  "border-2 border-emerald-500 bg-emerald-50 text-emerald-900 ring-4 ring-emerald-500/20";
                              }
                            }

                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() =>
                                  handleSelectOption(currentQuestion, opt)
                                }
                                className={`group relative flex flex-col items-center justify-center py-3 sm:py-3.5 px-2 rounded-2xl border transition-all cursor-pointer active:scale-95 shadow-2xs ${btnContainerStyle}`}
                              >
                                <span className="text-lg sm:text-xl font-black tracking-tight leading-none">
                                  {opt}
                                </span>
                                <span
                                  className={`mt-1 text-[10px] font-bold tracking-wider uppercase opacity-80 ${
                                    isSelected
                                      ? "text-white/90"
                                      : "text-slate-400 group-hover:text-indigo-600"
                                  }`}
                                >
                                  Option {opt}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : null
                ) : isSubjective && !currentQuestionIsCloze ? (
                  /* Dedicated Subjective Pen & Paper Question Marking */
                  <div className="mt-3 sm:mt-4 space-y-3">
                    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 sm:p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h4 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
                            Subjective Question {currentQuestion}
                            <span className="text-[10px] font-normal text-slate-500">
                              (Pen & Paper)
                            </span>
                          </h4>
                          <p className="text-[11px] text-slate-500">
                            Write your response on paper, then mark your
                            progress below:
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {currentQObj.selected === "attempted" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                              <CheckCircle2 className="h-3 w-3 text-emerald-600" />{" "}
                              Written
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[10px] font-medium text-slate-500">
                              Unattempted
                            </span>
                          )}
                          {isPractice && currentQObj.subjectiveAssessment && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[10px] font-bold text-indigo-800">
                              {
                                SUBJECTIVE_ASSESSMENT_META[
                                  currentQObj.subjectiveAssessment
                                ].label
                              }
                            </span>
                          )}
                        </div>
                      </div>

                      {isPractice && currentQuestionExplanation && (
                        <div className="rounded-xl border border-indigo-200 bg-indigo-50/55 p-3 sm:p-3.5 space-y-3">
                          <div className="flex items-start gap-2">
                            <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                            <div>
                              <p className="text-xs font-bold text-indigo-950">
                                Guided self-assessment
                              </p>
                              <p className="mt-0.5 text-[11px] leading-relaxed text-indigo-900/70">
                                Compare your written response with the reference
                                explanation, then choose the closest level. This
                                is an estimate, not automated examiner marking.
                              </p>
                            </div>
                          </div>

                          <details className="rounded-lg border border-indigo-200/80 bg-white/80 px-3 py-2">
                            <summary className="cursor-pointer text-[11px] font-semibold text-indigo-800">
                              View reference explanation
                            </summary>
                            <div className="mt-2 max-h-40 overflow-y-auto border-t border-indigo-100 pt-2 text-xs leading-relaxed text-slate-700">
                              <HtmlExplanation
                                text={currentQuestionExplanation}
                              />
                            </div>
                          </details>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            {subjectiveAssessmentOptions.map((assessment) => {
                              const meta =
                                SUBJECTIVE_ASSESSMENT_META[assessment];
                              const isSelected =
                                currentQObj.subjectiveAssessment === assessment;
                              const selectedStyle =
                                assessment === "strong"
                                  ? "border-emerald-600 bg-emerald-600 text-white"
                                  : assessment === "partial"
                                    ? "border-amber-500 bg-amber-500 text-white"
                                    : "border-rose-600 bg-rose-600 text-white";
                              const idleStyle =
                                assessment === "strong"
                                  ? "border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-50"
                                  : assessment === "partial"
                                    ? "border-amber-200 bg-white text-amber-800 hover:bg-amber-50"
                                    : "border-rose-200 bg-white text-rose-800 hover:bg-rose-50";
                              return (
                                <button
                                  key={assessment}
                                  type="button"
                                  onClick={() =>
                                    handleSetSubjectiveAssessment(
                                      currentQuestion,
                                      assessment,
                                    )
                                  }
                                  className={`rounded-xl border px-2.5 py-2 text-left transition-colors ${isSelected ? selectedStyle : idleStyle}`}
                                >
                                  <span className="block text-xs font-bold">
                                    {meta.label}
                                  </span>
                                  <span
                                    className={`mt-0.5 block text-[10px] leading-snug ${isSelected ? "text-white/80" : "text-slate-500"}`}
                                  >
                                    {meta.description}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Quick Status Buttons to flag Attempted, Review or Unattempted */}
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            handleToggleSubjectiveAttempt(currentQuestion)
                          }
                          className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-all ${
                            currentQObj.selected === "attempted"
                              ? "border-emerald-600 bg-emerald-600 text-white font-bold ring-2 ring-emerald-500/30 shadow-xs"
                              : "border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-emerald-50"
                          }`}
                        >
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          {currentQObj.selected === "attempted"
                            ? "Written (Attempted)"
                            : "Mark as Written"}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleFlag(currentQuestion)}
                          className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-all ${
                            currentQObj.flagged
                              ? "border-amber-400 bg-amber-500 text-white font-bold ring-2 ring-amber-500/30"
                              : "border-slate-200 bg-white text-slate-700 hover:border-amber-300 hover:bg-amber-50"
                          }`}
                        >
                          <Bookmark className="h-4 w-4 shrink-0" />
                          {currentQObj.flagged
                            ? "Flagged for Review"
                            : "Review Later"}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleClearSubjectiveStatus(currentQuestion)
                          }
                          className="col-span-2 sm:col-span-1 flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors shadow-2xs"
                        >
                          Clear Status
                        </button>
                      </div>

                      <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500">
                          Finished writing? Upload your answer booklet once for
                          AI marking.
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsScanUploadPhase(true)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-3.5 py-2 text-xs font-bold shadow-xs transition-all cursor-pointer"
                        >
                          <UploadCloud className="h-3.5 w-3.5" />
                          <span>Submit &amp; Evaluate with AI</span>
                        </button>
                      </div>
                    </div>

                    {/* In Practice Mode: Compare with Model Solution PDF */}
                    {isPractice && paper.exsUrl && (
                      <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs text-indigo-900 font-medium">
                          <BookOpen className="h-4 w-4 text-indigo-600 shrink-0" />
                          <span>Compare with Model Answer / Synopsis:</span>
                        </div>
                        <button
                          onClick={() => setSolutionModalOpen(true)}
                          className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 shadow-xs transition-all shrink-0"
                        >
                          <BookOpen className="h-3.5 w-3.5" />
                          Solution Key
                        </button>
                      </div>
                    )}
                  </div>
                ) : currentQuestionIsCloze && !isMarkdownPaper ? (
                  /* Dedicated Cloze Question Response Box (for PDF / non-markdown papers where paper pane is not interactive) */
                  <div className="mt-3 sm:mt-4 space-y-3">
                    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 sm:p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div>
                          <h4 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
                            Cloze Question {currentQuestion}
                            <span className="text-[10px] font-normal text-slate-500">
                              (Free Text Response)
                            </span>
                          </h4>
                          <p className="text-[11px] text-slate-500">
                            Type your answer in the text box below. No options
                            are provided.
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {currentQObj.selected &&
                          currentQObj.selected.trim().length > 0 &&
                          currentQObj.selected !== "attempted" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                              <CheckCircle2 className="h-3 w-3 text-emerald-600" />{" "}
                              Answer Provided
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[10px] font-medium text-slate-500">
                              Unattempted
                            </span>
                          )}
                          <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            T to focus • ⌘S to save & exit
                          </span>
                        </div>
                      </div>

                      <textarea
                        id={`cloze-answer-control-${currentQuestion}`}
                        value={currentQObj.selected || ""}
                        onChange={(e) =>
                          handleUpdateAnswer(currentQuestion, e.target.value)
                        }
                        onKeyDown={(e) => {
                          if (
                            (e.metaKey || e.ctrlKey) &&
                            e.key.toLowerCase() === "s"
                          ) {
                            e.preventDefault();
                            e.stopPropagation();
                            (e.target as HTMLElement).blur();
                          } else if (e.key === "Escape") {
                            if (
                              typeof document !== "undefined" &&
                              document.fullscreenElement
                            ) {
                              e.preventDefault();
                              document.exitFullscreen().catch(() => {});
                            }
                          }
                        }}
                        rows={3}
                        placeholder="Type a one- or two-line answer..."
                        className="w-full resize-y rounded-xl border border-slate-300 bg-white p-3 text-xs sm:text-sm leading-relaxed text-slate-800 shadow-2xs outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                      />

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-slate-400">
                          Answer is recorded automatically. Press ⌘+S to finish
                          editing.
                        </span>
                        {currentQObj.selected &&
                          currentQObj.selected.trim().length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                handleClearSelection(currentQuestion)
                              }
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:text-rose-600 hover:bg-slate-50 transition-colors shadow-2xs"
                            >
                              Clear Answer
                            </button>
                          )}
                      </div>
                    </div>
                  </div>
                ) : null}

                {/* Practice Mode Live Feedback Banner + Detailed Solution Key Link (Objective) */}
                {isPractice &&
                  currentQuestionHasOptions &&
                  (currentQObj.selected || revealedAnswers[currentQuestion]) &&
                  getCorrectAnswerForQ(currentQuestion) &&
                  (() => {
                    const correctAns = getCorrectAnswerForQ(currentQuestion)!;
                    const hasSelected = !!currentQObj.selected;
                    const isCorrect =
                      hasSelected &&
                      currentQObj.selected!.toUpperCase().trim() === correctAns;

                    return (
                      <div
                        className={`mt-3 rounded-xl border p-3 text-xs flex flex-wrap items-center justify-between gap-2 shadow-2xs animate-in fade-in ${
                          !hasSelected
                            ? "border-indigo-200 bg-indigo-50/80 text-indigo-900"
                            : isCorrect
                              ? "border-emerald-200 bg-emerald-50/80 text-emerald-900"
                              : "border-rose-200 bg-rose-50/80 text-rose-900"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          {!hasSelected ? (
                            <BookOpen className="h-4 w-4 text-indigo-600 shrink-0" />
                          ) : isCorrect ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                          ) : (
                            <XCircle className="h-4 w-4 text-rose-600 shrink-0" />
                          )}
                          <span className="font-semibold">
                            {!hasSelected
                              ? `Answer Key: Right answer is Option ${correctAns}`
                              : isCorrect
                                ? "✓ Correct Answer! Well done."
                                : `✗ Incorrect • Right answer is Option ${correctAns}`}
                          </span>
                        </div>

                        {paper.exsUrl && (
                          <button
                            onClick={() => setSolutionModalOpen(true)}
                            className="flex items-center gap-1 rounded-lg bg-white border border-indigo-200 px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-50 transition-all shadow-2xs"
                          >
                            <BookOpen className="h-3 w-3 text-indigo-600" />
                            View Solution Key
                          </button>
                        )}

                        {(() => {
                          const expl =
                            sessionExplanations[currentQuestion] ||
                            paper.explanations?.[currentQuestion];
                          if (!expl) return null;
                          return (
                            <div className="w-full mt-2.5 pt-2.5 border-t border-slate-200/80 text-slate-800 bg-white/95 rounded-xl p-3 text-xs leading-relaxed font-normal whitespace-pre-wrap shadow-2xs border border-indigo-100/80 animate-in fade-in slide-in-from-top-1">
                              <div className="font-bold text-slate-900 flex items-center gap-1.5 mb-1.5 text-xs">
                                <span className="flex h-5 w-5 items-center justify-center rounded-md bg-amber-100 text-amber-800 font-bold text-[11px]">
                                  💡
                                </span>
                                <span>Explanation & Key Concepts:</span>
                              </div>
                              <HtmlExplanation
                                text={expl}
                                className="text-slate-700 pl-0.5 leading-relaxed text-xs"
                              />
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })()}

                {/* Optional Scratchpad - Resizable Multi-line Textarea (objective papers only) */}
                {!isSubjective && showNoteBox && (
                  <div className="mt-3.5 rounded-2xl border border-slate-200 bg-slate-50/90 p-3 sm:p-4 space-y-2 shadow-2xs">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Edit3 className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                        <span className="font-bold text-slate-900 text-xs sm:text-sm">
                          Rough Scratchpad for Question {currentQuestion}
                        </span>
                        <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-200/80 text-slate-600">
                          S to focus • ⌘S to save & exit
                        </span>
                      </div>
                      <span className="text-[11px] font-medium text-slate-500">
                        Expandable notes
                      </span>
                    </div>
                    <textarea
                      id={`scratchpad-textarea-${currentQuestion}`}
                      value={noteDraft}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNoteDraft(val);
                        noteDraftRef.current = val;
                      }}
                      onKeyDown={(e) => {
                        if (
                          (e.metaKey || e.ctrlKey) &&
                          e.key.toLowerCase() === "s"
                        ) {
                          e.preventDefault();
                          e.stopPropagation();
                          flushNoteDraftForQ(currentQuestion);
                          (e.target as HTMLElement).blur();
                        } else if (e.key === "Escape") {
                          if (
                            typeof document !== "undefined" &&
                            document.fullscreenElement
                          ) {
                            e.preventDefault();
                            document.exitFullscreen().catch(() => {});
                          }
                        }
                      }}
                      onBlur={() => flushNoteDraftForQ(currentQuestion)}
                      placeholder="Jot down keywords, elimination notes, rough outline or formulas while solving..."
                      rows={5}
                      className="w-full rounded-xl border border-slate-300 bg-white p-3 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 resize-y min-h-[110px] font-sans transition-all shadow-inner"
                    />
                  </div>
                )}
              </>
            )}
          </div>

          {currentQuestion !== null && !interactiveVisible && (
            <div className="exam-question-footer flex items-center justify-between gap-2 border-t border-slate-200 bg-white px-3.5 py-2.5 sm:px-5">
              <button
                type="button"
                disabled={currentQuestion <= 1}
                onClick={() =>
                  navigateToQuestion((prev) => Math.max(1, (prev || 1) - 1))
                }
                aria-label="Previous question"
                className="flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-40 sm:px-3"
              >
                <ChevronLeft className="h-4 w-4" />
                <span className="hidden sm:inline">Previous</span>
                <span className="sm:hidden">Prev</span>
              </button>

              {!isSubjective && (
                <button
                  type="button"
                  onClick={() => handleClearSelection(currentQuestion)}
                  disabled={!currentQObj.selected}
                  aria-label="Clear answer"
                  className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-2 text-xs font-semibold transition-colors sm:px-3 ${
                    currentQObj.selected
                      ? "border-rose-200 bg-rose-50 text-rose-700 hover:border-rose-300 hover:bg-rose-100"
                      : "border-slate-200 bg-slate-50 text-slate-400"
                  }`}
                  title="Clear option selection for this question"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Clear answer</span>
                </button>
              )}

              <button
                type="button"
                disabled={currentQuestion >= paper.totalQuestions}
                onClick={() =>
                  navigateToQuestion((prev) =>
                    Math.min(paper.totalQuestions, (prev || 1) + 1),
                  )
                }
                aria-label="Next question"
                className="flex min-h-10 items-center gap-1.5 rounded-lg bg-blue-700 px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-blue-800 disabled:pointer-events-none disabled:opacity-40"
              >
                <span className="sm:hidden">Next</span>
                <span className="hidden sm:inline">Next question</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Question Palette Section - Responsive Grid with Correct Red/Green State in Practice */}
          <div className="exam-question-palette overflow-y-auto p-3 sm:p-5">
            <div className="flex flex-wrap items-center justify-between mb-3 gap-2">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-900 text-sm shrink-0">
                  {paletteViewMode === "omr"
                    ? "OMR Bubble Sheet"
                    : "Question Palette"}
                </span>
                {!isSubjective && (
                  <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setPaletteViewMode("grid")}
                      className={`px-2 py-0.5 rounded font-bold transition-all ${
                        paletteViewMode === "grid"
                          ? "bg-white text-indigo-700 shadow-2xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Grid
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaletteViewMode("omr")}
                      className={`px-2 py-0.5 rounded font-bold transition-all ${
                        paletteViewMode === "omr"
                          ? "bg-white text-indigo-700 shadow-2xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      OMR
                    </button>
                  </div>
                )}
                <span className="text-xs font-semibold text-slate-600 sm:hidden tabular-nums">
                  {filteredQuestionNumbers.length} Qs
                </span>
              </div>
              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200 overflow-x-auto max-w-full">
                {(
                  [
                    { id: "all", count: paper.totalQuestions },
                    { id: "attempted", count: attemptedCount },
                    { id: "unattempted", count: unattemptedCount },
                    { id: "flagged", count: flaggedCount },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setFilterMode(tab.id)}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 capitalize transition-all text-xs shrink-0 tabular-nums ${
                      filterMode === tab.id
                        ? "bg-indigo-600 text-white font-semibold shadow-2xs"
                        : "text-slate-700 font-medium hover:text-slate-950"
                    }`}
                  >
                    <span>{tab.id}</span>
                    <span
                      className={`rounded px-1 font-mono text-[11px] font-bold ${
                        filterMode === tab.id
                          ? "bg-white/20 text-white"
                          : "bg-slate-200/80 text-slate-800"
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Inline OMR Bubble Sheet Strip OR Grid Palette (never both) */}
            {paletteViewMode === "omr" && !isSubjective ? (
              <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                <div className="grid grid-cols-[repeat(auto-fill,minmax(215px,1fr))] gap-2.5 max-h-[520px] overflow-y-auto pr-1">
                  {Array.from(
                    { length: Math.ceil(filteredQuestionNumbers.length / 10) },
                    (_, colIdx) =>
                      filteredQuestionNumbers.slice(
                        colIdx * 10,
                        colIdx * 10 + 10,
                      ),
                  ).map((columnQuestions, colIdx) => (
                    <div
                      key={colIdx}
                      className="flex flex-col gap-1 rounded-lg border border-slate-100 bg-slate-50/30 p-1.5"
                    >
                      {columnQuestions.map((qNo) => {
                        const q = answers[qNo];
                        const selected = q?.selected;
                        const isCur = currentQuestion === qNo;
                        const isFlag = Boolean(q?.flagged);
                        const isQCloze = isClozeQuestion(qNo);
                        const confMeta =
                          q?.confidence === "sure"
                            ? {
                                icon: "🎯",
                                label: "Sure",
                                bubbleClass: "bg-emerald-600 text-white",
                              }
                            : q?.confidence === "50-50"
                              ? {
                                  icon: "⚖️",
                                  label: "50:50",
                                  bubbleClass: "bg-amber-500 text-white",
                                }
                              : q?.confidence === "elimination"
                                ? {
                                    icon: "✂️",
                                    label: "Elimination",
                                    bubbleClass: "bg-sky-600 text-white",
                                  }
                                : q?.confidence === "guess"
                                  ? {
                                      icon: "🎲",
                                      label: "Guess",
                                      bubbleClass: "bg-purple-600 text-white",
                                    }
                                  : null;
                        return (
                          <div
                            key={qNo}
                            className={`flex items-center justify-between gap-1.5 rounded-md px-2 py-1 transition-colors ${
                              isCur
                                ? "bg-blue-50 ring-1 ring-blue-200 font-bold"
                                : "hover:bg-white"
                            }`}
                          >
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => navigateToQuestion(qNo)}
                                className={`font-mono text-xs text-left ${
                                  isCur
                                    ? "text-blue-700 font-black"
                                    : "text-slate-700 hover:text-blue-600 font-semibold"
                                }`}
                              >
                                Q{qNo}
                              </button>
                              {confMeta && (
                                <span
                                  className="text-[11px] leading-none shrink-0"
                                  title={`Certainty: ${confMeta.label}`}
                                >
                                  {confMeta.icon}
                                </span>
                              )}
                              {isFlag && (
                                <Flag
                                  className="h-3 w-3 text-amber-500 fill-amber-500 shrink-0"
                                  aria-label="Flagged"
                                />
                              )}
                            </div>
                            {isQCloze ? (
                              <div className="text-[11px] font-medium pr-0.5">
                                {selected &&
                                selected.trim().length > 0 &&
                                selected !== "attempted" ? (
                                  <span className="text-emerald-700 font-bold">
                                    Answered
                                  </span>
                                ) : (
                                  <span className="text-slate-400">Cloze</span>
                                )}
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                {["A", "B", "C", "D"].map((opt) => {
                                  const isMarked = selected === opt;
                                  return (
                                    <button
                                      key={opt}
                                      type="button"
                                      onClick={() =>
                                        handleSelectOption(qNo, opt)
                                      }
                                      className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold transition-all ${
                                        isMarked
                                          ? `${confMeta ? confMeta.bubbleClass : "bg-slate-950 text-white"} shadow-inner scale-105`
                                          : "border border-slate-300 bg-white text-slate-700 hover:border-slate-500 hover:bg-slate-100"
                                      }`}
                                    >
                                      {opt}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {/* Color Legend */}
                {mode === "mock" && !isSubjective && (
                  <div className="flex items-center gap-2 flex-wrap text-xs font-semibold text-slate-800 mb-3">
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50/70 px-2 py-0.5 text-emerald-950">
                      <span className="h-3 w-3 rounded-sm bg-emerald-600 inline-block shadow-2xs shrink-0" />
                      <span>Sure</span>
                      <span className="font-mono font-bold tabular-nums rounded bg-white/90 px-1 text-emerald-900 border border-emerald-200/80">
                        {sureCount}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50/70 px-2 py-0.5 text-amber-950">
                      <span className="h-3 w-3 rounded-sm bg-amber-500 inline-block shadow-2xs shrink-0" />
                      <span>50:50</span>
                      <span className="font-mono font-bold tabular-nums rounded bg-white/90 px-1 text-amber-900 border border-amber-200/80">
                        {fiftyFiftyCount}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-sky-200 bg-sky-50/70 px-2 py-0.5 text-sky-950">
                      <span className="h-3 w-3 rounded-sm bg-sky-600 inline-block shadow-2xs shrink-0" />
                      <span>Elimination</span>
                      <span className="font-mono font-bold tabular-nums rounded bg-white/90 px-1 text-sky-900 border border-sky-200/80">
                        {eliminationCount}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-purple-200 bg-purple-50/70 px-2 py-0.5 text-purple-950">
                      <span className="h-3 w-3 rounded-sm bg-purple-600 inline-block shadow-2xs shrink-0" />
                      <span>Guess</span>
                      <span className="font-mono font-bold tabular-nums rounded bg-white/90 px-1 text-purple-900 border border-purple-200/80">
                        {guessCount}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-100/70 px-2 py-0.5 text-amber-950">
                      <span className="h-3 w-3 rounded-sm bg-amber-200 border border-amber-400 inline-block shrink-0" />
                      <span>Flagged</span>
                      <span className="font-mono font-bold tabular-nums rounded bg-white/90 px-1 text-amber-950 border border-amber-300/80">
                        {flaggedCount}
                      </span>
                    </span>
                  </div>
                )}
                {isPractice && !isSubjective && (
                  <div className="flex items-center gap-2 flex-wrap text-xs font-semibold text-slate-800 mb-3">
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50/70 px-2 py-0.5 text-emerald-950">
                      <span className="h-3 w-3 rounded-sm bg-emerald-600 inline-block shadow-2xs shrink-0" />
                      <span>Correct</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50/70 px-2 py-0.5 text-rose-950">
                      <span className="h-3 w-3 rounded-sm bg-rose-600 inline-block shadow-2xs shrink-0" />
                      <span>Incorrect</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-100/70 px-2 py-0.5 text-amber-950">
                      <span className="h-3 w-3 rounded-sm bg-amber-200 border border-amber-400 inline-block shrink-0" />
                      <span>Flagged</span>
                      <span className="font-mono font-bold tabular-nums rounded bg-white/90 px-1 text-amber-950 border border-amber-300/80">
                        {flaggedCount}
                      </span>
                    </span>
                  </div>
                )}

                {/* Grid buttons fitting container width without squishing option pills */}
                <div className="grid grid-cols-[repeat(auto-fill,minmax(62px,1fr))] gap-1.5 sm:gap-2">
                  {filteredQuestionNumbers.map((qNo) => {
                    const q = answers[qNo];
                    const isCurrent =
                      currentQuestion !== null && qNo === currentQuestion;
                    const isAnswered = isQuestionAnswered(q);
                    const isFlagged = q?.flagged;
                    const paletteQuestionData =
                      effectivePaper.parsedQuestions?.find(
                        (question) => question.questionNo === qNo,
                      );
                    const isQNoCloze = isClozeQuestion(qNo);
                    const isMcqLetter = Boolean(
                      q?.selected &&
                      ["A", "B", "C", "D"].includes(
                        q.selected.trim().toUpperCase(),
                      ),
                    );
                    const paletteQuestionHasOptions =
                      !isSubjective &&
                      !isQNoCloze &&
                      (isMcqLetter ||
                        (paletteQuestionData
                          ? Boolean(
                              paletteQuestionData.options &&
                              Object.keys(paletteQuestionData.options).length >
                                0,
                            )
                          : true));

                    let badgeColor =
                      "bg-white text-slate-700 border-slate-200 hover:bg-slate-100 hover:border-slate-300 shadow-2xs";

                    if (isAnswered) {
                      // In Practice mode: wrong answers are shown in RED, correct in GREEN!
                      if (isPractice && !isSubjective) {
                        if (q?.isCorrect === false) {
                          badgeColor =
                            "bg-rose-600 text-white border-rose-600 font-semibold shadow-2xs";
                        } else if (q?.isCorrect === true) {
                          badgeColor =
                            "bg-emerald-600 text-white border-emerald-600 font-semibold shadow-2xs";
                        } else {
                          badgeColor =
                            "bg-emerald-600 text-white border-emerald-600 font-semibold shadow-2xs";
                        }
                      } else {
                        // In Mock mode: Answered question background is Green with Sure, Yellowish for 50/50, Guess and Elimination you choose
                        const conf = q?.confidence;
                        if (conf === "sure") {
                          badgeColor =
                            "bg-emerald-600 text-white border-emerald-600 font-semibold shadow-2xs";
                        } else if (conf === "50-50") {
                          badgeColor =
                            "bg-amber-500 text-white border-amber-500 font-semibold shadow-2xs";
                        } else if (conf === "elimination") {
                          badgeColor =
                            "bg-sky-600 text-white border-sky-600 font-semibold shadow-2xs";
                        } else if (conf === "guess") {
                          badgeColor =
                            "bg-purple-600 text-white border-purple-600 font-semibold shadow-2xs";
                        } else {
                          badgeColor =
                            "bg-indigo-600 text-white border-indigo-600 font-semibold shadow-2xs";
                        }
                      }
                    }

                    if (isFlagged) {
                      badgeColor =
                        "bg-amber-100 text-amber-900 border-amber-300 font-semibold shadow-2xs";
                    }

                    if (isCurrent) {
                      badgeColor +=
                        " ring-2 ring-indigo-600 border-indigo-600 scale-105 font-bold";
                    }

                    const displayQNo = getDisplayPositionForQuestion(
                      shuffleState,
                      qNo,
                      paper.totalQuestions,
                    );
                    const visualSelected = q?.selected
                      ? getVisualOptionLabel(
                          shuffleState,
                          qNo,
                          q.selected,
                          paletteQuestionData?.options,
                        )
                      : "";

                    return (
                      <button
                        key={qNo}
                        onClick={() =>
                          navigateToQuestion(
                            currentQuestion === qNo ? null : qNo,
                          )
                        }
                        className={`relative flex h-9 sm:h-10 items-center justify-center rounded-xl border text-xs sm:text-sm transition-all gap-1.5 px-1.5 ${badgeColor}`}
                        title={
                          q?.selected
                            ? paletteQuestionHasOptions
                              ? `Question ${displayQNo}${shuffleState?.enabled ? ` (Orig Q${qNo})` : ""} (Selected: Option ${visualSelected}${q.confidence ? ` - ${q.confidence}` : ""})`
                              : `Question ${displayQNo}${shuffleState?.enabled ? ` (Orig Q${qNo})` : ""} (Answer recorded${q.confidence ? ` - ${q.confidence}` : ""})`
                            : `Question ${displayQNo}${shuffleState?.enabled ? ` (Orig Q${qNo})` : ""} (Unattempted)`
                        }
                      >
                        <span className="font-bold leading-none">{displayQNo}</span>
                        {q?.selected && paletteQuestionHasOptions && (
                          <span
                            className={`inline-flex items-center justify-center min-w-[18px] sm:min-w-[20px] h-5 sm:h-5.5 px-1 rounded-md text-xs sm:text-[13px] font-black uppercase leading-none shadow-xs border ${
                              isFlagged
                                ? "bg-amber-900 text-white border-amber-950/20"
                                : "bg-white text-slate-900 border-black/15"
                            }`}
                          >
                            {visualSelected}
                          </span>
                        )}
                        {q?.note && (
                          <span className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-indigo-600 ring-1 ring-white" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Exam Paused Overlay Modal */}
      {isPaused && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in">
          <div className="relative w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl text-center space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 border border-amber-200">
              <Pause className="h-7 w-7" />
            </div>

            <div>
              <h2 className="text-xl font-bold text-slate-900">Exam Paused</h2>
              <p className="text-xs text-slate-500 mt-1">
                Emergency or quick break? Timer is frozen and your answers are
                saved.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-xs border border-slate-200">
              <div>
                <span className="block text-slate-500 text-[11px]">
                  Progress
                </span>
                <span className="font-bold text-slate-800">
                  {currentQuestion !== null
                    ? `Q${currentQuestion}`
                    : "Overview"}{" "}
                  of {paper.totalQuestions}
                </span>
              </div>
              <div>
                <span className="block text-slate-500 text-[11px]">
                  Time Remaining
                </span>
                <span className="font-bold text-indigo-700 font-mono">
                  {formatTimeSeconds(remainingSeconds)}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-2">
              <button
                ref={resumeButtonRef}
                autoFocus
                onClick={() => setExamPaused(false)}
                className="flex items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 transition-all focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2"
              >
                <Play className="h-4 w-4 fill-current" /> Resume Exam
                <span className="text-[10px] opacity-75 font-mono ml-1">
                  (⌘+Return)
                </span>
              </button>

              <button
                onClick={handleSaveDraftAndExit}
                className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-all shadow-2xs focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2"
              >
                <Save className="h-3.5 w-3.5" /> Save & Exit to Resume Later
                <span className="text-[10px] text-slate-400 font-mono ml-1">
                  (Tab)
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Detailed Solution Modal */}
      <DetailedSolutionModal
        isOpen={solutionModalOpen}
        onClose={() => setSolutionModalOpen(false)}
        pdfUrl={paper.exsUrl}
        paperTitle={paper.label}
      />

      {/* Objective Exam Assessment & Submission Review Screen */}
      {showFinishConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="finish-confirm-title"
          className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/40 backdrop-blur-sm text-slate-800 flex flex-col font-sans animate-in fade-in duration-200"
        >
          {/* Top Bar */}
          <div className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-md px-4 py-3 sm:px-6 shadow-2xs">
            <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  disabled={isSubmittingExam}
                  onClick={() => setShowFinishConfirm(false)}
                  className={`flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors shadow-2xs shrink-0 ${
                    isSubmittingExam
                      ? "opacity-50 cursor-not-allowed pointer-events-none"
                      : "cursor-pointer"
                  }`}
                >
                  <ArrowLeft className="h-4 w-4" /> Return to Exam
                </button>
                <div className="min-w-0">
                  <h2
                    id="finish-confirm-title"
                    className="text-base sm:text-lg font-bold text-slate-900 truncate"
                  >
                    Exam Assessment & Submission Review
                  </h2>
                  <p className="text-xs text-slate-500 truncate">
                    {getPaperDisplayTitle(paper)} • {paper.year} •{" "}
                    {paper.category.toUpperCase()}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                <div className="hidden sm:flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-1.5 border border-slate-200 text-xs text-slate-700 font-mono">
                  <Clock className="h-3.5 w-3.5 text-indigo-600" />
                  <span>Time: {formatTimeSeconds(elapsedSeconds)}</span>
                </div>
                <button
                  type="button"
                  autoFocus
                  aria-keyshortcuts="Enter"
                  disabled={isSubmittingExam}
                  onClick={() => {
                    handleFinishExam();
                  }}
                  className={`rounded-xl bg-indigo-600 px-4 sm:px-6 py-2 text-xs sm:text-sm font-bold text-white shadow-xs hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 transition-all flex items-center gap-2 ${
                    isSubmittingExam
                      ? "opacity-75 cursor-not-allowed pointer-events-none"
                      : "cursor-pointer"
                  }`}
                >
                  {isSubmittingExam ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Evaluating & Finalizing...</span>
                    </>
                  ) : (
                    <>
                      <span>Finalize & Submit Exam</span>
                      <kbd className="hidden sm:inline-flex items-center rounded border border-white/30 bg-white/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-white/95">
                        ↵
                      </kbd>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Assessment Body */}
          <div className="flex-1 bg-slate-50/60 p-4 sm:p-6 lg:p-8">
            <div className="max-w-7xl mx-auto space-y-6">
              {isSubmittingExam && (
                <div className="rounded-2xl border border-indigo-300 bg-indigo-50/95 p-4 shadow-sm flex items-center justify-center gap-3 text-indigo-900 animate-pulse">
                  <Loader2 className="h-5 w-5 animate-spin text-indigo-600 shrink-0" />
                  <div className="text-xs sm:text-sm font-semibold text-center">
                    Evaluation in progress — scoring your answers and preparing
                    scorecard... Please wait.
                  </div>
                </div>
              )}

              {/* KPI Overview Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 shadow-2xs">
                  <div className="text-xs text-emerald-800 font-medium">
                    Attempted
                  </div>
                  <div className="text-xl font-bold text-emerald-700 mt-1 font-mono">
                    {attemptedCount}
                    <span className="text-xs font-normal text-slate-500 ml-1">
                      / {paper.totalQuestions}
                    </span>
                  </div>
                  <div className="text-[11px] text-emerald-600 mt-0.5">
                    {Math.round(
                      (attemptedCount / (paper.totalQuestions || 1)) * 100,
                    )}
                    % answered
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                  <div className="text-xs text-slate-600 font-medium">
                    Skipped
                  </div>
                  <div className="text-xl font-bold text-slate-700 mt-1 font-mono">
                    {unattemptedCount}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    0 penalty incurred
                  </div>
                </div>

                <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 shadow-2xs">
                  <div className="text-xs text-amber-800 font-medium">
                    Flagged
                  </div>
                  <div className="text-xl font-bold text-amber-700 mt-1 font-mono">
                    {flaggedCount}
                  </div>
                  <div className="text-[11px] text-amber-600 mt-0.5">
                    Marked for review
                  </div>
                </div>

                <div className="rounded-2xl border border-violet-200 bg-violet-50/60 p-4 shadow-2xs">
                  <div className="text-xs text-violet-800 font-medium">
                    Alterations
                  </div>
                  <div className="text-xl font-bold text-violet-700 mt-1 font-mono">
                    {alteredCount}
                  </div>
                  <div className="text-[11px] text-violet-600 mt-0.5">
                    Option changes
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                  <div className="text-xs text-slate-600 font-medium">
                    Time Elapsed
                  </div>
                  <div className="text-xl font-bold text-indigo-700 font-mono mt-1">
                    {formatTimeSeconds(elapsedSeconds)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {isOvertime
                      ? `Overtime +${formatTimeSeconds(overtimeSeconds)}`
                      : `${timeLimitMinutes}m limit`}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                  <div className="text-xs text-slate-600 font-medium">
                    Average Pace
                  </div>
                  <div className="text-xl font-bold text-slate-900 font-mono mt-1">
                    {attemptedCount > 0
                      ? Math.round(elapsedSeconds / attemptedCount)
                      : 0}
                    s
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    per attempted Q
                  </div>
                </div>
              </div>

              {/* Question Response Palette Grid */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Question Response Palette (Interactive)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Click any question badge below to return to that question
                      in the paper.
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-xs flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <span className="h-4 w-4 rounded bg-emerald-100 border border-emerald-300 text-[10px] font-bold text-emerald-700 flex items-center justify-center">
                        A
                      </span>
                      <span className="text-slate-600">Attempted</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="h-4 w-4 rounded bg-amber-100 border border-amber-300 text-[10px] font-bold text-amber-700 flex items-center justify-center">
                        ⚑
                      </span>
                      <span className="text-slate-600">Flagged</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="h-4 w-4 rounded bg-slate-100 border border-slate-200 text-[10px] text-slate-500 flex items-center justify-center">
                        —
                      </span>
                      <span className="text-slate-600">Skipped</span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 lg:grid-cols-12 gap-1.5 sm:gap-2">
                  {Array.from(
                    { length: paper.totalQuestions },
                    (_, i) => i + 1,
                  ).map((qNo) => {
                    const qObj = answers[qNo];
                    const isAtt =
                      !!qObj?.selected && qObj.selected.trim().length > 0;
                    const isFlag = !!qObj?.flagged;
                    const rawAnswer = isAtt ? qObj.selected.trim() : "";

                    return (
                      <button
                        key={qNo}
                        type="button"
                        disabled={isSubmittingExam}
                        onClick={() => {
                          if (isSubmittingExam) return;
                          setShowFinishConfirm(false);
                          navigateToQuestion(qNo);
                        }}
                        title={
                          isAtt
                            ? `Question ${qNo}: ${rawAnswer}${isFlag ? " (Flagged for review)" : ""}`
                            : `Question ${qNo}: Unattempted${isFlag ? " (Flagged for review)" : ""}`
                        }
                        className={`relative flex flex-col items-center justify-center h-13 sm:h-14 w-full rounded-xl px-1 py-1 border transition-all text-center shadow-2xs overflow-hidden cursor-pointer ${
                          isSubmittingExam
                            ? "opacity-50 cursor-not-allowed pointer-events-none"
                            : ""
                        } ${
                          isFlag
                            ? "border-amber-300 bg-amber-50/70 text-amber-900 hover:border-amber-400"
                            : isAtt
                              ? "border-emerald-300 bg-emerald-50/70 text-emerald-900 hover:border-emerald-400"
                              : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-white"
                        }`}
                      >
                        {isFlag && (
                          <span
                            className="absolute top-1 right-1 h-1.5 w-1.5 sm:h-2 sm:w-2 rounded-full bg-amber-500 ring-1 ring-white"
                            title="Flagged for review"
                          />
                        )}
                        <span className="text-[10px] sm:text-[11px] font-mono text-slate-500 leading-none">
                          Q{qNo}
                        </span>
                        <span className="w-full text-xs font-bold mt-1 truncate px-0.5 text-center block leading-tight">
                          {isAtt ? rawAnswer : "—"}
                        </span>
                        {isFlag && (
                          <span className="text-[8px] font-semibold text-amber-700 leading-none truncate max-w-full mt-0.5">
                            review
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Bottom Evaluation Policy & Finalize Confirmation */}
              <div className="rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50/70 via-white to-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-2xs">
                <div className="flex items-center gap-3">
                  <div className="rounded-xl bg-indigo-100 p-2.5 text-indigo-600 shrink-0">
                    <CheckCircle2 className="h-6 w-6" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      Ready for Official Evaluation?
                    </h4>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Your answers will be evaluated against the answer key.
                      Correct {signedMarks(paper.correctMarks)} · Wrong{" "}
                      {signedMarks(-paper.incorrectMarks)} · Skipped 0
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <button
                    disabled={isSubmittingExam}
                    onClick={() => setShowFinishConfirm(false)}
                    className={`rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors shadow-2xs ${
                      isSubmittingExam
                        ? "opacity-50 cursor-not-allowed pointer-events-none"
                        : "cursor-pointer"
                    }`}
                  >
                    Return to Exam
                  </button>
                  <button
                    disabled={isSubmittingExam}
                    onClick={() => {
                      handleFinishExam();
                    }}
                    className={`rounded-xl bg-indigo-600 px-6 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 transition-all flex items-center gap-2 ${
                      isSubmittingExam
                        ? "opacity-75 cursor-not-allowed pointer-events-none"
                        : "cursor-pointer"
                    }`}
                  >
                    {isSubmittingExam ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Evaluating & Finalizing...</span>
                      </>
                    ) : (
                      <span>Confirm & Finalize</span>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Subjective Paper Start Notice Modal */}
      {isSubjective && showSubjectiveIntroModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700 shrink-0">
                  <UploadCloud className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Subjective Answer Writing
                  </h3>
                  <p className="text-xs text-slate-500">
                    {getPaperDisplayTitle(effectivePaper)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSubjectiveIntroModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors cursor-pointer"
                aria-label="Close notice"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3.5 text-xs text-slate-700 space-y-2 leading-relaxed">
              <div className="flex flex-wrap items-center gap-1.5 pb-1">
                <span className="inline-flex items-center rounded-md bg-white border border-indigo-200 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                  {getSubjectiveScopeLabel(
                    inferSubjectiveTestScope(effectivePaper),
                  )}
                </span>
                <span className="text-[11px] font-semibold text-slate-600">
                  {paper.totalQuestions} Qs · {paper.totalMarks} Marks
                </span>
              </div>
              <p>
                Write your answers on physical or digital paper and mark written
                or flagged questions here to keep track of time.
              </p>
              <p className="font-semibold text-indigo-950">
                Label every answer clearly (Q1, Q2...) matching the paper&apos;s
                numbering. When finished, click{" "}
                <span className="underline">Submit &amp; Evaluate with AI</span>{" "}
                to upload one PDF or photos of your pages.
              </p>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowSubjectiveIntroModal(false)}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 shadow-xs transition-colors cursor-pointer"
              >
                Got it, Start Paper
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Subjective Mains Scan & Upload Phase */}
      {isScanUploadPhase && (
        <div
          onClick={(e) => {
            if (
              e.target === e.currentTarget &&
              !isSubmittingExam &&
              !isEvaluatingBooklet
            ) {
              setIsScanUploadPhase(false);
            }
          }}
          className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/50 backdrop-blur-sm text-slate-800 flex flex-col font-sans animate-in fade-in duration-200"
        >
          <div className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-md px-4 py-3 sm:px-6 shadow-2xs">
            <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={isSubmittingExam}
                onClick={() => {
                  handleAbortBookletEvaluation();
                  setIsScanUploadPhase(false);
                }}
                className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors shadow-2xs disabled:opacity-50 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" /> Back to Session
              </button>
              <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                Mains Answer Booklet &amp; AI Evaluation
              </h2>
              <button
                type="button"
                disabled={isSubmittingExam}
                onClick={() => {
                  handleAbortBookletEvaluation();
                  setIsScanUploadPhase(false);
                }}
                aria-label="Close upload modal"
                className="flex items-center justify-center h-8 w-8 rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors disabled:opacity-50 cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 bg-slate-50/60 p-4 sm:p-6 lg:p-8">
            <div className="max-w-4xl mx-auto space-y-5">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xs space-y-5">
                <div className="flex items-center gap-3">
                  <div className="rounded-xl bg-violet-100 p-2.5 text-violet-600 shrink-0">
                    <UploadCloud className="h-6 w-6" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Upload Full Answer Booklet (Single Upload)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Upload one PDF booklet or select multiple page images for
                      all answers at once. AI matches your answers to the paper
                      and syncs scores to your account.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl bg-slate-50 p-3.5 border border-slate-200 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    ⏱ Writing time:{" "}
                    <strong>{formatTimeSeconds(elapsedSeconds)}</strong>
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-md bg-violet-50 border border-violet-200 px-2 py-0.5 text-[11px] font-bold text-violet-800">
                      {getSubjectiveScopeLabel(
                        inferSubjectiveTestScope(effectivePaper),
                      )}
                    </span>
                    <span>
                      Paper:{" "}
                      <strong>{getPaperDisplayTitle(effectivePaper)}</strong> (
                      {paper.totalQuestions} Qs · {paper.totalMarks} Marks)
                    </span>
                  </span>
                </div>

                {/* Submission & AI Evaluation Rules */}
                <div className="rounded-xl border border-amber-200/90 bg-amber-50/60 p-3.5 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                    <span>
                      Submission Rules (Follow to avoid mis-evaluation)
                    </span>
                  </div>
                  <ul className="list-disc list-inside space-y-1 text-[11px] text-amber-900/90 leading-relaxed">
                    {SUBJECTIVE_SUBMISSION_RULES.map((rule) => (
                      <li key={rule}>{rule}</li>
                    ))}
                  </ul>
                </div>

                {/* Dashboard Inclusion Flag */}
                <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs cursor-pointer hover:border-indigo-200 transition-colors">
                  <input
                    type="checkbox"
                    checked={includeInSubjectiveDashboard}
                    onChange={(e) =>
                      setIncludeInSubjectiveDashboard(e.target.checked)
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  <div className="min-w-0">
                    <span className="font-bold text-slate-800 block">
                      Count marks in Overall Subjective Evaluation Dashboard
                    </span>
                    <span className="text-[11px] text-slate-500 block mt-0.5">
                      Uncheck for topic drills or mini unit tests you still want
                      saved &amp; reviewed in History without affecting overall
                      Mains averages (toggle anytime later in Review).
                    </span>
                  </div>
                </label>

                {/* Single Upload Dropzone (PDF or Multiple Images) */}
                <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/50 p-7 text-center cursor-pointer hover:border-violet-500 hover:bg-violet-50/20 transition-all">
                  <FileUp className="h-9 w-9 text-violet-600 mb-2" />
                  <span className="text-sm font-bold text-slate-900">
                    {submissionFiles.length > 0
                      ? `${submissionFiles.length} file${submissionFiles.length > 1 ? "s" : ""} attached`
                      : "Choose Answer Booklet (PDF or Page Images)"}
                  </span>
                  <span className="text-xs text-slate-500 mt-1">
                    Supports 1 PDF or multiple JPG/PNG/WebP photos
                  </span>
                  <input
                    type="file"
                    accept="application/pdf,image/*"
                    multiple
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      if (files.length === 0) return;
                      setSubmissionFiles((prev) => [...prev, ...files]);
                      if (!userSubmissionFile && files[0]) {
                        setUserSubmissionFile(files[0]);
                      }
                      setBookletEvalError(null);
                      e.target.value = "";
                    }}
                    className="hidden"
                  />
                </label>

                {/* Attached Files List */}
                {submissionFiles.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700">
                        Attached Pages / Booklet ({submissionFiles.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSubmissionFiles([]);
                          setUserSubmissionFile(null);
                        }}
                        className="text-rose-600 hover:text-rose-700 font-semibold cursor-pointer"
                      >
                        Clear all
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {submissionFiles.map((file, idx) => (
                        <div
                          key={`${file.name}-${idx}`}
                          className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700"
                        >
                          <span className="truncate max-w-[180px] font-medium">
                            {file.name}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">
                            {(file.size / 1024 / 1024).toFixed(1)}MB
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setSubmissionFiles((prev) =>
                                prev.filter((_, i) => i !== idx),
                              );
                            }}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                            aria-label={`Remove ${file.name}`}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* AI Evaluator Selector */}
                {(() => {
                  const hasPdf = submissionFiles.some(
                    (f) => f.type === "application/pdf",
                  );
                  const eligibleProviders: RevisionProvider[] = hasPdf
                    ? ["gemini", "openai", "anthropic"]
                    : ["gemini", "openai", "anthropic", "groq"];
                  const configured = eligibleProviders.filter((p) =>
                    Boolean(providerVault[p]?.trim()),
                  );
                  return (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div>
                        <p className="text-xs font-bold text-slate-800">
                          AI Examiner Bot
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {configured.length > 1
                            ? "Multiple APIs detected — pick which evaluator to use"
                            : configured.length === 1
                              ? `Defaulting to ${PROVIDER_INFO[configured[0]]?.label || configured[0]}`
                              : "Uses configured API key (add keys in AI Settings if needed)"}
                        </p>
                      </div>
                      {configured.length > 1 ? (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {configured.map((p) => (
                            <button
                              key={p}
                              type="button"
                              onClick={() => setAiEvalProvider(p)}
                              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                                aiEvalProvider === p
                                  ? "bg-indigo-600 text-white border-indigo-600 shadow-2xs"
                                  : "bg-white text-slate-700 border-slate-200 hover:border-indigo-300"
                              }`}
                            >
                              {PROVIDER_INFO[p]?.icon}{" "}
                              {PROVIDER_INFO[p]?.label || p}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">
                          {PROVIDER_INFO[aiEvalProvider]?.icon}{" "}
                          {PROVIDER_INFO[aiEvalProvider]?.label ||
                            aiEvalProvider}
                        </span>
                      )}
                    </div>
                  );
                })()}

                {bookletEvalError && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                    {bookletEvalError}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    disabled={isSubmittingExam || isEvaluatingBooklet}
                    onClick={async () => {
                      if (isSubmittingExam || isEvaluatingBooklet) return;
                      setBookletEvalError(null);
                      let uploadedUrl: string | undefined = fullBookletUrl;
                      let uploadedPages = fullBookletPageUrls;
                      if (!uploadedUrl && submissionFiles.length > 0) {
                        try {
                          const uploaded =
                            await uploadSubmissionFiles(submissionFiles);
                          uploadedUrl = uploaded.primaryUrl;
                          uploadedPages = uploaded.pageUrls;
                          if (uploadedUrl) setFullBookletUrl(uploadedUrl);
                          if (uploadedPages.length > 0) {
                            setFullBookletPageUrls(uploadedPages);
                          }
                        } catch (upErr: any) {
                          setBookletEvalError(
                            upErr?.message ||
                              "Answer booklet upload failed. Please retry or clear the file to finish without attachment.",
                          );
                          return;
                        }
                      }
                      await handleFinishExam(uploadedUrl, {
                        pageUrls: uploadedPages,
                      });
                    }}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                  >
                    Skip AI &amp; Finish
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    {isEvaluatingBooklet && !isSubmittingExam && (
                      <button
                        type="button"
                        onClick={() => {
                          handleAbortBookletEvaluation();
                          setBookletEvalError(
                            "Evaluation stopped. You can retry, switch AI provider, or Skip AI & Finish.",
                          );
                        }}
                        className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
                      >
                        Stop &amp; Cancel
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={
                        isSubmittingExam ||
                        isEvaluatingBooklet ||
                        submissionFiles.length === 0
                      }
                      onClick={async () => {
                        if (
                          isSubmittingExam ||
                          isEvaluatingBooklet ||
                          submissionFiles.length === 0
                        ) {
                          return;
                        }
                        const controller = new AbortController();
                        evalAbortControllerRef.current = controller;
                        setIsEvaluatingBooklet(true);
                        setBookletEvalError(null);
                        try {
                          const toAttachment = (file: File) =>
                            new Promise<{
                              mimeType: string;
                              data: string;
                              name: string;
                            }>((resolve, reject) => {
                              const reader = new FileReader();
                              reader.onload = () =>
                                resolve({
                                  mimeType: file.type || "application/pdf",
                                  data: String(reader.result || ""),
                                  name: file.name,
                                });
                              reader.onerror = () =>
                                reject(
                                  new Error(`Failed reading ${file.name}`),
                                );
                              reader.readAsDataURL(file);
                            });

                          const uploadAnswerCopy = async (): Promise<{
                            primaryUrl?: string;
                            pageUrls: string[];
                          }> => {
                            if (fullBookletUrl) {
                              return {
                                primaryUrl: fullBookletUrl,
                                pageUrls:
                                  fullBookletPageUrls.length > 0
                                    ? fullBookletPageUrls
                                    : [fullBookletUrl],
                              };
                            }
                            if (submissionFiles.length === 0) {
                              return { pageUrls: [] };
                            }
                            const uploaded = await uploadSubmissionFiles(
                              submissionFiles,
                              controller.signal,
                            );
                            if (uploaded.primaryUrl) {
                              setFullBookletUrl(uploaded.primaryUrl);
                            }
                            if (uploaded.pageUrls.length > 0) {
                              setFullBookletPageUrls(uploaded.pageUrls);
                            }
                            return uploaded;
                          };

                          const [attachments, uploadedCopy] = await Promise.all(
                            [
                              Promise.all(submissionFiles.map(toAttachment)),
                              uploadAnswerCopy(),
                            ],
                          );
                          const persistedUrl = uploadedCopy.primaryUrl;

                          const { getAuthHeaders } = await import(
                            "../lib/supabase/client"
                          );
                          const authHeaders = await getAuthHeaders();
                          const res = await fetch("/api/mains/evaluate-paper", {
                            method: "POST",
                            headers: {
                              "Content-Type": "application/json",
                              ...authHeaders,
                            },
                            signal: controller.signal,
                            body: JSON.stringify({
                              paperTitle: getPaperDisplayTitle(effectivePaper),
                              totalQuestions: effectivePaper.totalQuestions,
                              totalMarks: effectivePaper.totalMarks,
                              subjectiveScope:
                                inferSubjectiveTestScope(effectivePaper),
                              qpUrl: effectivePaper.qpUrl,
                              parsedQuestions:
                                effectivePaper.parsedQuestions?.map((q) => ({
                                  questionNo: q.questionNo,
                                  text: q.text,
                                  maxMarks:
                                    q.maxMarks ??
                                    getSubjectiveQuestionMaxMarks(
                                      q.questionNo,
                                      effectivePaper,
                                    ),
                                  ...(q.wordLimit
                                    ? { wordLimit: q.wordLimit }
                                    : {}),
                                  ...((sessionExplanations[q.questionNo] ||
                                    effectivePaper.explanations?.[
                                      q.questionNo
                                    ] ||
                                    q.explanation) && {
                                    referenceAnswer:
                                      sessionExplanations[q.questionNo] ||
                                      effectivePaper.explanations?.[
                                        q.questionNo
                                      ] ||
                                      q.explanation,
                                  }),
                                })),
                              markdownContent: effectivePaper.markdownContent,
                              attachments,
                              providerConfig: {
                                provider: aiEvalProvider,
                                apiKey: providerVault[aiEvalProvider] || "",
                              },
                            }),
                          });

                          const rawText = await res.text();
                          let data: any = null;
                          try {
                            data = JSON.parse(rawText);
                          } catch {
                            throw new Error(
                              `Evaluation request failed (HTTP ${res.status}).`,
                            );
                          }
                          if (!res.ok || !data?.ok) {
                            throw new Error(
                              data?.error || "AI evaluation failed.",
                            );
                          }

                          const updatedAnswers: Record<number, QuestionAnswer> =
                            {
                              ...answers,
                            };
                          const nowIso = new Date().toISOString();
                          if (Array.isArray(data.questionResults)) {
                            for (const r of data.questionResults) {
                              const qNo = Number(r.questionNo);
                              if (!Number.isFinite(qNo) || qNo < 1) continue;
                              const existing = updatedAnswers[qNo] || {
                                questionNo: qNo,
                                selected: null,
                                flagged: false,
                                note: "",
                                timeSpentSeconds: 0,
                              };
                              const attempted =
                                r.marksAwarded > 0 ||
                                !String(r.comment || "")
                                  .toLowerCase()
                                  .includes("not attempted");
                              updatedAnswers[qNo] = {
                                ...existing,
                                selected: attempted
                                  ? existing.selected || "attempted"
                                  : existing.selected,
                                subjectiveMarks: r.marksAwarded,
                                subjectiveAssessment: r.assessment,
                                evaluationComment: r.comment,
                                evaluationSource: "ai",
                                evaluationUpdatedAt: nowIso,
                              };
                            }
                          }

                          await handleFinishExam(persistedUrl, {
                            answersOverride: updatedAnswers,
                            overallFeedback: data.overallFeedback,
                            pageUrls: uploadedCopy.pageUrls,
                          });
                        } catch (err: any) {
                          if (err?.name === "AbortError") {
                            setBookletEvalError(
                              "Evaluation stopped. You can retry, switch AI provider, or Skip AI & Finish.",
                            );
                          } else {
                            setBookletEvalError(
                              err?.message ||
                                "AI evaluation failed. You can retry or Skip AI & Finish.",
                            );
                          }
                        } finally {
                          if (evalAbortControllerRef.current === controller) {
                            evalAbortControllerRef.current = null;
                          }
                          setIsEvaluatingBooklet(false);
                        }
                      }}
                      className="rounded-xl bg-indigo-600 px-6 py-2.5 text-xs font-bold text-white hover:bg-indigo-700 shadow-xs flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      {isEvaluatingBooklet || isSubmittingExam ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Evaluating Answer Booklet...</span>
                        </>
                      ) : (
                        <span>Evaluate with AI &amp; Finish</span>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Exit Confirmation Modal for Ongoing Mock Exam */}
      <ConfirmationModal
        isOpen={showExitConfirm}
        title="Exit Mock Exam?"
        message="Are you sure you want to exit? Your exam is currently ongoing. Exiting midway will not count this as an attempt, and unfinished progress will be discarded."
        confirmText="Exit Exam"
        cancelText="Resume Test"
        variant="warning"
        onConfirm={handleConfirmExit}
        onCancel={() => setShowExitConfirm(false)}
      />

      {/* Keyboard Shortcuts Guide Modal */}
      <KeyboardShortcutsModal
        isOpen={showShortcutsModal}
        onClose={() => setShowShortcutsModal(false)}
      />

      {/* Mobile Question Palette Drawer / Bottom Sheet */}
      {isMobilePaletteOpen && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end lg:hidden">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => setIsMobilePaletteOpen(false)}
          />

          {/* Sheet Container */}
          <div className="relative z-10 flex max-h-[85vh] flex-col rounded-t-3xl bg-white shadow-2xl animate-in slide-in-from-bottom duration-200">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2">
                <Grid3X3 className="h-4 w-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Question Palette ({paper.totalQuestions} Qs)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsMobilePaletteOpen(false)}
                className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Close palette"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-100 px-4 py-2 text-xs">
              {(
                [
                  { id: "all", count: paper.totalQuestions },
                  { id: "attempted", count: attemptedCount },
                  { id: "unattempted", count: unattemptedCount },
                  { id: "flagged", count: flaggedCount },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterMode(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 capitalize font-medium shrink-0 transition-all tabular-nums ${
                    filterMode === tab.id
                      ? "bg-indigo-600 text-white font-bold shadow-2xs"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  <span>{tab.id}</span>
                  <span
                    className={`rounded px-1 font-mono text-[11px] font-bold ${
                      filterMode === tab.id
                        ? "bg-white/20 text-white"
                        : "bg-white text-slate-900"
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              ))}
            </div>

            {/* Question Grid */}
            <div className="overflow-y-auto p-4 max-h-[55vh]">
              <div className="grid grid-cols-5 xs:grid-cols-6 gap-2">
                {filteredQuestionNumbers.map((qNo) => {
                  const q = answers[qNo];
                  const isCurrent = currentQuestion === qNo;
                  const isAnswered = isQuestionAnswered(q);
                  const isFlagged = q?.flagged;
                  const paletteQuestionData =
                    effectivePaper.parsedQuestions?.find(
                      (question) => question.questionNo === qNo,
                    );
                  const isQNoCloze = isClozeQuestion(qNo);
                  const isMcqLetter = Boolean(
                    q?.selected &&
                    ["A", "B", "C", "D"].includes(
                      q.selected.trim().toUpperCase(),
                    ),
                  );
                  const paletteQuestionHasOptions =
                    !isSubjective &&
                    !isQNoCloze &&
                    (isMcqLetter ||
                      (paletteQuestionData
                        ? Boolean(
                            paletteQuestionData.options &&
                            Object.keys(paletteQuestionData.options).length > 0,
                          )
                        : true));

                  let badgeColor =
                    "bg-white text-slate-700 border-slate-200 hover:bg-slate-100 shadow-2xs";

                  if (isAnswered) {
                    if (isPractice && !isSubjective) {
                      if (q?.isCorrect === false) {
                        badgeColor =
                          "bg-rose-600 text-white border-rose-600 font-semibold";
                      } else if (q?.isCorrect === true) {
                        badgeColor =
                          "bg-emerald-600 text-white border-emerald-600 font-semibold";
                      } else {
                        badgeColor =
                          "bg-emerald-600 text-white border-emerald-600 font-semibold";
                      }
                    } else {
                      const conf = q?.confidence;
                      if (conf === "sure") {
                        badgeColor =
                          "bg-emerald-600 text-white border-emerald-600 font-semibold";
                      } else if (conf === "50-50") {
                        badgeColor =
                          "bg-amber-500 text-white border-amber-500 font-semibold";
                      } else if (conf === "elimination") {
                        badgeColor =
                          "bg-sky-600 text-white border-sky-600 font-semibold";
                      } else if (conf === "guess") {
                        badgeColor =
                          "bg-purple-600 text-white border-purple-600 font-semibold";
                      } else {
                        badgeColor =
                          "bg-indigo-600 text-white border-indigo-600 font-semibold";
                      }
                    }
                  }

                  if (isFlagged) {
                    badgeColor =
                      "bg-amber-100 text-amber-900 border-amber-300 font-semibold";
                  }

                  if (isCurrent) {
                    badgeColor +=
                      " ring-2 ring-indigo-600 border-indigo-600 font-bold scale-105";
                  }

                  const displayQNo = getDisplayPositionForQuestion(
                    shuffleState,
                    qNo,
                    paper.totalQuestions,
                  );
                  const visualSelected = q?.selected
                    ? getVisualOptionLabel(
                        shuffleState,
                        qNo,
                        q.selected,
                        paletteQuestionData?.options,
                      )
                    : "";

                  return (
                    <button
                      key={qNo}
                      type="button"
                      onClick={() => {
                        navigateToQuestion(qNo);
                        setIsMobilePaletteOpen(false);
                      }}
                      className={`relative flex h-11 items-center justify-center gap-1 rounded-xl border text-xs transition-all ${badgeColor}`}
                    >
                      <span className="font-bold leading-none">{displayQNo}</span>
                      {q?.selected && paletteQuestionHasOptions && (
                        <span
                          className={`inline-flex items-center justify-center min-w-[18px] h-5 px-1 rounded-md text-[11px] font-black uppercase leading-none shadow-xs border ${
                            isFlagged
                              ? "bg-amber-900 text-white border-amber-950/20"
                              : "bg-white text-slate-900 border-black/15"
                          }`}
                        >
                          {visualSelected}
                        </span>
                      )}
                      {isFlagged && (
                        <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-amber-500" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 bg-slate-50 rounded-b-3xl">
              <div className="flex items-center gap-3 text-xs text-slate-700 font-semibold tabular-nums">
                <span>
                  Ans:{" "}
                  <strong className="font-mono text-slate-950">
                    {attemptedCount}
                  </strong>
                </span>
                <span>
                  Unans:{" "}
                  <strong className="font-mono text-slate-950">
                    {unattemptedCount}
                  </strong>
                </span>
                <span>
                  Flag:{" "}
                  <strong className="font-mono text-slate-950">
                    {flaggedCount}
                  </strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsMobilePaletteOpen(false)}
                className="rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-indigo-700"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Scratchpad Drawer / Bottom Sheet */}
      {isMobileScratchpadOpen && currentQuestion !== null && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end lg:hidden">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => {
              flushNoteDraftForQ(currentQuestion);
              setIsMobileScratchpadOpen(false);
              setScratchpadDragOffsetY(0);
            }}
          />

          {/* Sheet Container with Pull-Down Gesture Dismissal */}
          <div
            style={{
              transform:
                scratchpadDragOffsetY > 0
                  ? `translateY(${scratchpadDragOffsetY}px)`
                  : undefined,
              transition: isScratchpadDragging
                ? "none"
                : "transform 0.22s cubic-bezier(0.25, 1, 0.5, 1)",
            }}
            className="relative z-10 flex max-h-[85vh] flex-col rounded-t-3xl bg-white shadow-2xl animate-in slide-in-from-bottom duration-200 p-4 pt-2.5 space-y-3 touch-pan-y"
          >
            {/* Gesture Handle Bar */}
            <div
              className="py-1 flex items-center justify-center cursor-grab active:cursor-grabbing w-full"
              onTouchStart={(e) => {
                scratchpadDragStartYRef.current = e.touches[0].clientY;
                setIsScratchpadDragging(true);
              }}
              onTouchMove={(e) => {
                if (scratchpadDragStartYRef.current === null) return;
                const diff =
                  e.touches[0].clientY - scratchpadDragStartYRef.current;
                if (diff > 0) {
                  setScratchpadDragOffsetY(diff);
                }
              }}
              onTouchEnd={() => {
                if (scratchpadDragOffsetY > 65) {
                  flushNoteDraftForQ(currentQuestion);
                  setIsMobileScratchpadOpen(false);
                }
                setScratchpadDragOffsetY(0);
                setIsScratchpadDragging(false);
                scratchpadDragStartYRef.current = null;
              }}
            >
              <div className="w-12 h-1.5 rounded-full bg-slate-300 hover:bg-slate-400 transition-colors" />
            </div>

            {/* Header */}
            <div
              className="flex items-center justify-between border-b border-slate-100 pb-2.5"
              onTouchStart={(e) => {
                scratchpadDragStartYRef.current = e.touches[0].clientY;
                setIsScratchpadDragging(true);
              }}
              onTouchMove={(e) => {
                if (scratchpadDragStartYRef.current === null) return;
                const diff =
                  e.touches[0].clientY - scratchpadDragStartYRef.current;
                if (diff > 0) {
                  setScratchpadDragOffsetY(diff);
                }
              }}
              onTouchEnd={() => {
                if (scratchpadDragOffsetY > 65) {
                  flushNoteDraftForQ(currentQuestion);
                  setIsMobileScratchpadOpen(false);
                }
                setScratchpadDragOffsetY(0);
                setIsScratchpadDragging(false);
                scratchpadDragStartYRef.current = null;
              }}
            >
              <div className="flex items-center gap-2">
                <Edit3 className="h-4 w-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Scratchpad & Notes — Q{currentQuestion}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  flushNoteDraftForQ(currentQuestion);
                  setIsMobileScratchpadOpen(false);
                  setScratchpadDragOffsetY(0);
                }}
                className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
                aria-label="Close notes"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Note Area */}
            <textarea
              value={noteDraft}
              onChange={(e) => {
                const val = e.target.value;
                setNoteDraft(val);
                noteDraftRef.current = val;
              }}
              onBlur={() => flushNoteDraftForQ(currentQuestion)}
              placeholder="Jot down keywords, elimination notes, rough outline or formulas while solving..."
              rows={7}
              className="w-full rounded-2xl border border-slate-300 bg-slate-50/50 p-3.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 font-sans shadow-inner"
              autoFocus
            />

            {/* Footer */}
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => {
                  setNoteDraft("");
                  noteDraftRef.current = "";
                  flushNoteDraftForQ(currentQuestion);
                }}
                className="text-xs font-semibold text-rose-600 hover:underline px-2 py-1 cursor-pointer"
              >
                Clear note
              </button>
              <button
                type="button"
                onClick={() => {
                  flushNoteDraftForQ(currentQuestion);
                  setIsMobileScratchpadOpen(false);
                  setScratchpadDragOffsetY(0);
                }}
                className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
