"use client";

import { formatDateTime } from "@/lib/defaults";
import { useState, useEffect, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import { CutoffType, QuestionPaper, Attempt } from "../lib/types";
import {
  hasAnswerKey,
  hasSolution,
  parseAnswerKeyDetailed,
  isPaperFree,
  isUserUploadedPaper,
  getPaperDisplayTitle,
  getPaperDownloadFilename,
  getPaperCutoffStatus,
} from "../lib/defaults";
import { attachToPaperOnServer } from "../lib/storage";
import { fetchCustomPaperByIdFromSupabase } from "../lib/supabase";
import { getObjectiveQuestionFormat } from "../lib/attemptAnalytics";
import { DetailedSolutionModal } from "./DetailedSolutionModal";
import { useApp } from "../context/AppContext";
import { PageHeader } from "./PageHeader";
import { RandomTopicReattemptModal } from "./papers/RandomTopicReattemptModal";
import { isRetestPaper } from "../lib/retestUtils";
import {
  getSubjectiveScopeLabel,
  inferSubjectiveTestScope,
  resolveSubjectivePaperTotalMarks,
  SubjectiveTestScope,
} from "../lib/subjective";
import {
  formatQuestionMarksSchedule,
  hydratePaperParsedQuestions,
  parseQuestionMarksSchedule,
} from "../lib/markdownPaperParser";
import {
  BookOpen,
  Search,
  ExternalLink,
  Play,
  Clock,
  FileText,
  Plus,
  Key,
  AlertCircle,
  CheckCircle2,
  FileUp,
  X,
  AlertTriangle,
  Upload,
  Trash2,
  Settings2,
  Lock,
  Grid2X2,
  List,
  Filter,
  ChevronDown,
  Calendar,
  Check,
  Scale,
  RotateCcw,
  Target,
  Shuffle,
} from "lucide-react";

interface PapersViewProps {
  papers: QuestionPaper[];
  onStartExam: (paper: QuestionPaper, mode: "practice" | "mock") => void;
  onNavigateUpload: () => void;
  onDeletePaper?: (paperId: string) => void;
  onUpdatePaper?: (paper: QuestionPaper) => void;
}

const PAPERS_FILTER_STORAGE_KEY = "upsc_papers_filter_state";

export type DateRangePreset =
  | "all"
  | "last-week"
  | "last-2-weeks"
  | "last-month"
  | "last-3-months"
  | "last-6-months"
  | "last-9-months"
  | "last-year"
  | "ytd"
  | "custom";

export const DATE_RANGE_LABELS: Record<DateRangePreset, string> = {
  all: "All Dates",
  "last-week": "Last week",
  "last-2-weeks": "Last 2 weeks",
  "last-month": "Last month",
  "last-3-months": "Last 3 months",
  "last-6-months": "Last 6 months",
  "last-9-months": "Last 9 months",
  "last-year": "Last Year (date-to-date)",
  ytd: "YTD",
  custom: "Custom range",
};

export function getPaperDate(p: QuestionPaper): Date | null {
  if (p.createdAt) {
    const d = new Date(p.createdAt);
    if (!isNaN(d.getTime())) return d;
  }
  const match = p.id.match(/(?:paper|custom|upload|attempt)_(\d{10,13})/);
  if (match) {
    const ts = parseInt(match[1], 10);
    const d = new Date(ts < 1e11 ? ts * 1000 : ts);
    if (!isNaN(d.getTime())) return d;
  }
  if (p.year && /^\d{4}$/.test(p.year.trim())) {
    return new Date(parseInt(p.year.trim(), 10), 0, 1);
  }
  return null;
}

export function matchesDateRange(
  p: QuestionPaper,
  preset: DateRangePreset,
  customStart?: string,
  customEnd?: string,
): boolean {
  if (preset === "all") return true;

  const pDate = getPaperDate(p);
  if (!pDate) return false;

  const now = new Date();

  switch (preset) {
    case "last-week": {
      const cutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      return pDate >= cutoff && pDate <= now;
    }
    case "last-2-weeks": {
      const cutoff = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
      return pDate >= cutoff && pDate <= now;
    }
    case "last-month": {
      const cutoff = new Date(
        now.getFullYear(),
        now.getMonth() - 1,
        now.getDate(),
        now.getHours(),
        now.getMinutes(),
      );
      return pDate >= cutoff && pDate <= now;
    }
    case "last-3-months": {
      const cutoff = new Date(
        now.getFullYear(),
        now.getMonth() - 3,
        now.getDate(),
        now.getHours(),
        now.getMinutes(),
      );
      return pDate >= cutoff && pDate <= now;
    }
    case "last-6-months": {
      const cutoff = new Date(
        now.getFullYear(),
        now.getMonth() - 6,
        now.getDate(),
        now.getHours(),
        now.getMinutes(),
      );
      return pDate >= cutoff && pDate <= now;
    }
    case "last-9-months": {
      const cutoff = new Date(
        now.getFullYear(),
        now.getMonth() - 9,
        now.getDate(),
        now.getHours(),
        now.getMinutes(),
      );
      return pDate >= cutoff && pDate <= now;
    }
    case "last-year": {
      const cutoff = new Date(
        now.getFullYear() - 1,
        now.getMonth(),
        now.getDate(),
        now.getHours(),
        now.getMinutes(),
      );
      return pDate >= cutoff && pDate <= now;
    }
    case "ytd": {
      const startOfYear = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      return pDate >= startOfYear && pDate <= now;
    }
    case "custom": {
      if (customStart) {
        const start = new Date(customStart + "T00:00:00");
        if (pDate < start) return false;
      }
      if (customEnd) {
        const end = new Date(customEnd + "T23:59:59.999");
        if (pDate > end) return false;
      }
      return true;
    }
    default:
      return true;
  }
}

interface PapersFilterState {
  searchQuery?: string;
  selectedCategory?: "all" | "prelims" | "mains" | "custom";
  selectedExamType?: "all" | "objective" | "subjective";
  selectedSource?: "all" | "custom" | "predefined" | "retest";
  selectedObjectiveFormat?: "all" | "mcq" | "cloze";
  selectedDateRange?: DateRangePreset;
  customStartDate?: string;
  customEndDate?: string;
  selectedAttemptFilter?:
    "all" | "attempted" | "unattempted" | "mock" | "practice";
  paperViewMode?: "grid" | "list";
}

function getStoredPapersFilter(): PapersFilterState {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(PAPERS_FILTER_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function PapersView({
  papers,
  onStartExam,
  onNavigateUpload,
  onDeletePaper,
  onUpdatePaper,
}: PapersViewProps) {
  const {
    isPro,
    openProUpgradeModal,
    attempts = [],
    isLoading,
    currentUser,
  } = useApp();
  const searchParams = useSearchParams();
  const [searchQuery, setSearchQuery] = useState("");
  const [isRandomModalOpen, setIsRandomModalOpen] = useState(false);
  const [openPdfMenuId, setOpenPdfMenuId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(24);
  const [selectedCategory, setSelectedCategory] = useState<
    "all" | "prelims" | "mains"
  >("all");
  const [selectedExamType, setSelectedExamType] = useState<
    "all" | "objective" | "subjective"
  >("all");
  const [selectedSource, setSelectedSource] = useState<
    "all" | "custom" | "predefined" | "retest"
  >("all");
  const [selectedObjectiveFormat, setSelectedObjectiveFormat] = useState<
    "all" | "mcq" | "cloze"
  >("all");
  const [selectedDateRange, setSelectedDateRange] =
    useState<DateRangePreset>("all");
  const [customStartDate, setCustomStartDate] = useState<string>("");
  const [customEndDate, setCustomEndDate] = useState<string>("");
  const [selectedAttemptFilter, setSelectedAttemptFilter] = useState<
    "all" | "attempted" | "unattempted" | "mock" | "practice"
  >("all");
  const [paperViewMode, setPaperViewMode] = useState<"grid" | "list">("grid");
  const [isMobileFiltersOpen, setIsMobileFiltersOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [viewingSolutionPaper, setViewingSolutionPaper] =
    useState<QuestionPaper | null>(null);

  // Restore filter state from localStorage on mount (hydration-safe)
  useEffect(() => {
    setMounted(true);
    const saved = getStoredPapersFilter();
    if (typeof saved.searchQuery === "string" && saved.searchQuery) {
      setSearchQuery(saved.searchQuery);
    }
    const tab = searchParams?.get("tab");
    if (tab === "custom") {
      setSelectedSource("custom");
    } else if (tab === "retest" || tab === "retests") {
      setSelectedSource("retest");
    } else if (
      saved.selectedCategory &&
      ["all", "prelims", "mains"].includes(saved.selectedCategory)
    ) {
      setSelectedCategory(
        saved.selectedCategory as "all" | "prelims" | "mains",
      );
    }
    if (
      saved.selectedExamType &&
      ["all", "objective", "subjective"].includes(saved.selectedExamType)
    ) {
      setSelectedExamType(saved.selectedExamType);
    }
    if (
      saved.selectedSource &&
      ["all", "custom", "predefined", "retest"].includes(saved.selectedSource)
    ) {
      setSelectedSource(
        saved.selectedSource as "all" | "custom" | "predefined" | "retest",
      );
    }
    if (
      saved.selectedObjectiveFormat &&
      ["all", "mcq", "cloze"].includes(saved.selectedObjectiveFormat)
    ) {
      setSelectedObjectiveFormat(saved.selectedObjectiveFormat);
    }
    if (
      saved.selectedDateRange &&
      [
        "all",
        "last-week",
        "last-2-weeks",
        "last-month",
        "last-3-months",
        "last-6-months",
        "last-9-months",
        "last-year",
        "ytd",
        "custom",
      ].includes(saved.selectedDateRange)
    ) {
      setSelectedDateRange(saved.selectedDateRange);
    }
    if (typeof saved.customStartDate === "string") {
      setCustomStartDate(saved.customStartDate);
    }
    if (typeof saved.customEndDate === "string") {
      setCustomEndDate(saved.customEndDate);
    }
    if (
      saved.selectedAttemptFilter &&
      ["all", "attempted", "unattempted", "mock", "practice"].includes(
        saved.selectedAttemptFilter,
      ) &&
      saved.selectedAttemptFilter !== "all"
    ) {
      setSelectedAttemptFilter(saved.selectedAttemptFilter);
    }
    if (saved.paperViewMode === "list" || saved.paperViewMode === "grid") {
      setPaperViewMode(saved.paperViewMode);
    }
  }, [searchParams]);

  // Persist filter state across page reloads / app switches
  useEffect(() => {
    if (!mounted) return;
    try {
      localStorage.setItem(
        PAPERS_FILTER_STORAGE_KEY,
        JSON.stringify({
          searchQuery,
          selectedCategory,
          selectedExamType,
          selectedSource,
          selectedObjectiveFormat,
          selectedDateRange,
          customStartDate,
          customEndDate,
          selectedAttemptFilter,
          paperViewMode,
        }),
      );
    } catch {}
  }, [
    mounted,
    searchQuery,
    selectedCategory,
    selectedExamType,
    selectedSource,
    selectedObjectiveFormat,
    selectedDateRange,
    customStartDate,
    customEndDate,
    selectedAttemptFilter,
    paperViewMode,
  ]);

  // Edit paper rules modal
  const [editingPaper, setEditingPaper] = useState<QuestionPaper | null>(null);
  const [editTotalQuestions, setEditTotalQuestions] = useState<number>(100);
  const [editTotalMarks, setEditTotalMarks] = useState<number>(200);
  const [editCorrectMarks, setEditCorrectMarks] = useState<number>(2.0);
  const [editIncorrectMarks, setEditIncorrectMarks] = useState<number>(0.667);
  const [editTimeMinutes, setEditTimeMinutes] = useState<number>(120);
  const [editCutoffEnabled, setEditCutoffEnabled] = useState(false);
  const [editCutoffType, setEditCutoffType] =
    useState<CutoffType>("percentage");
  const [editCutoffValue, setEditCutoffValue] = useState<number | "">("");
  const [editSubjectiveScope, setEditSubjectiveScope] =
    useState<SubjectiveTestScope>("full");
  const [editIncludeInSubjDash, setEditIncludeInSubjDash] =
    useState<boolean>(true);
  const [editMarksSchedule, setEditMarksSchedule] = useState<string>("");
  const [viewingSummaryPaper, setViewingSummaryPaper] =
    useState<QuestionPaper | null>(null);

  // Dedicated Attach Modal (supports opening directly to 'key' or 'solution')
  const [attachingPaper, setAttachingPaper] = useState<QuestionPaper | null>(
    null,
  );
  const [modalActiveTab, setModalActiveTab] = useState<"key" | "solution">(
    "key",
  );
  const [attachAkMode, setAttachAkMode] = useState<"paste" | "upload">("paste");
  const [attachAkText, setAttachAkText] = useState<string>("");
  const [attachAkFile, setAttachAkFile] = useState<File | null>(null);
  const [attachExsFile, setAttachExsFile] = useState<File | null>(null);
  const [attachPromptReason, setAttachPromptReason] = useState<string | null>(
    null,
  );
  const [isSubmittingAttach, setIsSubmittingAttach] = useState<boolean>(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const handleOpenEdit = (p: QuestionPaper) => {
    setEditingPaper(p);
    setEditError(null);
    setEditTotalQuestions(p.totalQuestions);
    setEditTotalMarks(p.totalMarks);
    setEditCorrectMarks(p.correctMarks);
    setEditIncorrectMarks(p.incorrectMarks);
    setEditTimeMinutes(p.timeMinutes);
    setEditCutoffEnabled(Boolean(p.cutoffEnabled));
    setEditCutoffType(p.cutoffType || "percentage");
    setEditCutoffValue(
      typeof p.cutoffValue === "number" && Number.isFinite(p.cutoffValue)
        ? p.cutoffValue
        : "",
    );
    setEditSubjectiveScope(inferSubjectiveTestScope(p));
    setEditIncludeInSubjDash(p.includeInSubjectiveDashboard !== false);
    const hydratedQs = hydratePaperParsedQuestions(p);
    setEditMarksSchedule(formatQuestionMarksSchedule(hydratedQs));
  };

  const handleSaveEdit = async () => {
    if (!editingPaper || !onUpdatePaper || isSavingEdit) return;
    setEditError(null);
    setIsSavingEdit(true);
    try {
      let nextParsedQuestions = editingPaper.parsedQuestions;
      let nextTotalMarks = editTotalMarks;
      let nextTotalQuestions = editTotalQuestions;

      if (editingPaper.examType === "subjective" && editMarksSchedule.trim()) {
        const schedule = parseQuestionMarksSchedule(editMarksSchedule);
        const scheduledNos = Object.keys(schedule).map(Number);
        if (scheduledNos.length > 0) {
          const baseQs =
            hydratePaperParsedQuestions(editingPaper) ||
            editingPaper.parsedQuestions ||
            [];
          const byNo = new Map(baseQs.map((q) => [q.questionNo, { ...q }]));
          nextTotalQuestions = Math.max(editTotalQuestions, ...scheduledNos);
          for (let qNo = 1; qNo <= nextTotalQuestions; qNo++) {
            const existing = byNo.get(qNo) || {
              questionNo: qNo,
              text: `Question ${qNo}`,
              options: {},
            };
            if (schedule[qNo] !== undefined) {
              existing.maxMarks = schedule[qNo];
            }
            byNo.set(qNo, existing);
          }
          nextParsedQuestions = Array.from(byNo.values()).sort(
            (a, b) => a.questionNo - b.questionNo,
          );
          if (scheduledNos.length >= nextTotalQuestions) {
            nextTotalMarks = resolveSubjectivePaperTotalMarks(
              nextParsedQuestions,
              undefined,
              nextTotalQuestions,
            );
          }
        }
      }

      const updated: QuestionPaper = {
        ...editingPaper,
        totalQuestions: nextTotalQuestions,
        totalMarks: nextTotalMarks,
        correctMarks: editCorrectMarks,
        incorrectMarks: editIncorrectMarks,
        timeMinutes: editTimeMinutes,
        ...(nextParsedQuestions
          ? { parsedQuestions: nextParsedQuestions }
          : {}),
        cutoffEnabled: editCutoffEnabled,
        cutoffType: editCutoffType,
        cutoffValue:
          editCutoffEnabled && editCutoffValue !== ""
            ? Number(editCutoffValue)
            : undefined,
        ...(editingPaper.examType === "subjective"
          ? {
              subjectiveScope: editSubjectiveScope,
              includeInSubjectiveDashboard: editIncludeInSubjDash,
            }
          : {}),
      };
      await onUpdatePaper(updated);
      setEditingPaper(null);
    } catch (err: any) {
      setEditError(err?.message || "Failed to save changes. Please try again.");
    } finally {
      setIsSavingEdit(false);
    }
  };

  const formatAnswerKeyAsText = (paper: QuestionPaper): string => {
    if (paper.answerKeyText?.trim()) return paper.answerKeyText;
    const keys = new Set<number>([
      ...Object.keys(paper.answerKey || {}).map(Number),
      ...Object.keys(paper.explanations || {}).map(Number),
    ]);
    const sortedNos = Array.from(keys)
      .filter((n) => Number.isFinite(n) && n > 0)
      .sort((a, b) => a - b);
    if (sortedNos.length === 0) return "";
    return sortedNos
      .map((qNo) => {
        const ans = (paper.answerKey?.[qNo] || "").trim();
        const exp = (paper.explanations?.[qNo] || "").trim();
        if (ans && exp) return `${qNo}. ${ans} """${exp}"""`;
        if (ans) return `${qNo}. ${ans}`;
        return `${qNo}. """${exp}"""`;
      })
      .join("\n");
  };

  const handleOpenAttachModal = (
    paper: QuestionPaper,
    tab: "key" | "solution" = "key",
    practicePrompt = false,
  ) => {
    setAttachingPaper(paper);
    setModalActiveTab(tab);
    const initialAkText = formatAnswerKeyAsText(paper);
    setAttachAkText(initialAkText);
    setAttachAkFile(null);
    setAttachExsFile(null);
    setAttachError(null);
    setAttachPromptReason(
      practicePrompt
        ? "Practice mode requires an answer key so you can see if choices are correct or wrong immediately. Attach an answer key below to unlock practice."
        : null,
    );

    if (!paper.answerKeyText && !paper.explanations && currentUser?.id) {
      void fetchCustomPaperByIdFromSupabase(paper.id, currentUser.id).then(
        (hydrated) => {
          if (!hydrated) return;
          const hydratedText = formatAnswerKeyAsText(hydrated);
          if (hydratedText) {
            setAttachAkText((prev) => (prev.trim() ? prev : hydratedText));
          }
        },
      );
    }
  };

  const handleSaveAttachment = async () => {
    if (!attachingPaper) return;
    setIsSubmittingAttach(true);
    setAttachError(null);

    try {
      const formData = new FormData();
      if (modalActiveTab === "key") {
        if (attachAkMode === "paste" && attachAkText.trim()) {
          formData.append("answerKeyText", attachAkText.trim());
        } else if (attachAkMode === "upload" && attachAkFile) {
          formData.append("akFile", attachAkFile);
        }
      } else {
        if (attachExsFile) {
          formData.append("exsFile", attachExsFile);
        }
      }

      // Also attach both if both provided
      if (modalActiveTab === "solution" && attachAkText.trim()) {
        formData.append("answerKeyText", attachAkText.trim());
      } else if (modalActiveTab === "key" && attachExsFile) {
        formData.append("exsFile", attachExsFile);
      }

      const updated = await attachToPaperOnServer(attachingPaper.id, formData);
      if (updated) {
        if (onUpdatePaper) onUpdatePaper(updated);
        setAttachingPaper(null);
      } else {
        setAttachError(
          "Failed to save attachment to server. Please verify files and try again.",
        );
      }
    } catch (err: any) {
      setAttachError(err?.message || "Failed to save attachment.");
    } finally {
      setIsSubmittingAttach(false);
    }
  };

  const retestPapers = useMemo(() => papers.filter(isRetestPaper), [papers]);
  const retestPapersCount = retestPapers.length;

  const customPapersCount = useMemo(
    () =>
      papers.filter((p) => isUserUploadedPaper(p) && !isRetestPaper(p)).length,
    [papers],
  );
  const predefinedPapersCount = useMemo(
    () =>
      papers.filter((p) => !isUserUploadedPaper(p) && !isRetestPaper(p)).length,
    [papers],
  );

  const handleCleanupRetests = () => {
    if (!onDeletePaper || retestPapersCount === 0) return;
    const confirmed = window.confirm(
      `Delete all ${retestPapersCount} generated mistake re-test papers? This keeps your paper repository clean.`,
    );
    if (!confirmed) return;
    retestPapers.forEach((p) => {
      onDeletePaper(p.id);
    });
  };
  const prelimsCount = useMemo(
    () => papers.filter((p) => p.category === "prelims").length,
    [papers],
  );
  const mainsCount = useMemo(
    () => papers.filter((p) => p.category === "mains").length,
    [papers],
  );
  const formatByPaperId = useMemo(
    () => new Map(papers.map((p) => [p.id, getObjectiveQuestionFormat(p)])),
    [papers],
  );
  const objectiveCount = useMemo(
    () => papers.filter((p) => p.examType === "objective").length,
    [papers],
  );
  const subjectiveCount = useMemo(
    () => papers.filter((p) => p.examType === "subjective").length,
    [papers],
  );
  const mcqCount = useMemo(
    () =>
      papers.filter((p) => {
        const fmt = formatByPaperId.get(p.id);
        return fmt === "mcq" || fmt === "mixed";
      }).length,
    [papers, formatByPaperId],
  );
  const clozeCount = useMemo(
    () =>
      papers.filter((p) => {
        const fmt = formatByPaperId.get(p.id);
        return fmt === "cloze" || fmt === "mixed";
      }).length,
    [papers, formatByPaperId],
  );

  const attemptsByPaperId = useMemo(() => {
    const map = new Map<string, Attempt[]>();
    attempts.forEach((a) => {
      const list = map.get(a.paperId) || [];
      list.push(a);
      map.set(a.paperId, list);
    });
    return map;
  }, [attempts]);

  const attemptedCount = useMemo(() => {
    return papers.filter((p) => (attemptsByPaperId.get(p.id) || []).length > 0)
      .length;
  }, [papers, attemptsByPaperId]);

  const unattemptedCount = useMemo(() => {
    return papers.filter(
      (p) => (attemptsByPaperId.get(p.id) || []).length === 0,
    ).length;
  }, [papers, attemptsByPaperId]);

  const filteredPapers = papers.filter((p) => {
    // 1. Source filter: Uploaded vs Pre-defined vs Re-Test
    const isUploaded = isUserUploadedPaper(p);
    const isRetest = isRetestPaper(p);

    if (selectedSource === "retest") {
      if (!isRetest) return false;
    } else {
      // In standard repository views, keep generated re-tests in their dedicated tab unless searching
      if (isRetest && !searchQuery.trim()) return false;
      if (selectedSource === "custom" && (!isUploaded || isRetest))
        return false;
      if (selectedSource === "predefined" && (isUploaded || isRetest))
        return false;
    }

    // 2. Category filter: Prelims vs Mains vs All
    if (selectedCategory === "prelims" && p.category !== "prelims")
      return false;
    if (selectedCategory === "mains" && p.category !== "mains") return false;

    // 2a. Exam type filter: Objective vs Subjective
    if (selectedExamType !== "all" && p.examType !== selectedExamType)
      return false;

    // 2b. Objective Question Format filter: MCQ vs Cloze
    if (selectedObjectiveFormat !== "all") {
      const fmt = formatByPaperId.get(p.id) ?? null;
      if (!fmt) return false;
      if (
        selectedObjectiveFormat === "mcq" &&
        fmt !== "mcq" &&
        fmt !== "mixed"
      ) {
        return false;
      }
      if (
        selectedObjectiveFormat === "cloze" &&
        fmt !== "cloze" &&
        fmt !== "mixed"
      ) {
        return false;
      }
    }

    // 3. Date range filter
    if (
      !matchesDateRange(p, selectedDateRange, customStartDate, customEndDate)
    ) {
      return false;
    }

    // 4. Search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchSearch =
        p.label.toLowerCase().includes(q) ||
        p.subject.toLowerCase().includes(q) ||
        p.year.includes(q);
      if (!matchSearch) return false;
    }

    // 5. Attempt filter: Attempted vs Unattempted vs All
    const paperAtts = attemptsByPaperId.get(p.id) || [];
    if (selectedAttemptFilter === "attempted" && paperAtts.length === 0)
      return false;
    if (selectedAttemptFilter === "unattempted" && paperAtts.length > 0)
      return false;
    if (
      selectedAttemptFilter === "mock" &&
      !paperAtts.some((a) => a.mode === "mock")
    )
      return false;
    if (
      selectedAttemptFilter === "practice" &&
      !paperAtts.some((a) => a.mode === "practice")
    )
      return false;

    return true;
  });

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    selectedCategory !== "all" ||
    selectedExamType !== "all" ||
    selectedSource !== "all" ||
    selectedObjectiveFormat !== "all" ||
    selectedDateRange !== "all" ||
    selectedAttemptFilter !== "all";

  const activeFiltersCount =
    (selectedAttemptFilter !== "all" ? 1 : 0) +
    (selectedSource !== "all" ? 1 : 0) +
    (selectedCategory !== "all" ? 1 : 0) +
    (selectedExamType !== "all" ? 1 : 0) +
    (selectedObjectiveFormat !== "all" ? 1 : 0) +
    (selectedDateRange !== "all" ? 1 : 0);

  const handleResetFilters = () => {
    setSearchQuery("");
    setSelectedCategory("all");
    setSelectedExamType("all");
    setSelectedSource("all");
    setSelectedObjectiveFormat("all");
    setSelectedDateRange("all");
    setCustomStartDate("");
    setCustomEndDate("");
    setSelectedAttemptFilter("all");
    setVisibleCount(24);
  };

  const handleExportMarkdownPdf = async (
    paper: QuestionPaper,
    includeSolutions = false,
  ) => {
    setOpenPdfMenuId(null);
    if (paper.parsedQuestions?.length || paper.markdownContent) {
      const { exportQuestionPaperAsPDF } = await import("../lib/exportUtils");
      exportQuestionPaperAsPDF(paper, undefined, { includeSolutions });
      return;
    }

    const pdfWindow = window.open("", "_blank");
    if (pdfWindow) {
      pdfWindow.opener = null;
      pdfWindow.document.title = includeSolutions
        ? "Preparing question paper + solutions PDF"
        : "Preparing question paper PDF";
      pdfWindow.document.body.textContent = "Loading paper & preparing PDF…";
    }

    let hydrated: QuestionPaper | null = null;
    if (currentUser?.id) {
      hydrated = await fetchCustomPaperByIdFromSupabase(
        paper.id,
        currentUser.id,
      );
    }
    if (!hydrated?.parsedQuestions?.length && !hydrated?.markdownContent) {
      try {
        const res = await fetch(`/api/papers/${encodeURIComponent(paper.id)}`);
        if (res.ok) {
          const data = await res.json();
          if (data?.paper) hydrated = data.paper;
        }
      } catch {}
    }

    const { exportQuestionPaperAsPDF } = await import("../lib/exportUtils");
    exportQuestionPaperAsPDF(hydrated || paper, pdfWindow, {
      includeSolutions,
    });
  };

  return (
    <div className="page-container space-y-5">
      <PageHeader
        eyebrow={`UPSC Assessment Repository · ${papers.length} Papers Total`}
        title="Question Papers & Mock Tests"
        description="Comprehensive collection of UPSC Civil Services past exams and imported mock sets. Practice with instant feedback or simulate timed exam conditions."
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setIsRandomModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/90 hover:bg-indigo-600 px-3.5 py-2 text-xs font-bold text-indigo-700 hover:text-white transition-colors shadow-2xs cursor-pointer"
              title="Pull a random topic revision test or matching papers"
            >
              <Shuffle className="h-4 w-4" />
              <span>Random Re-attempt</span>
            </button>
            <button
              type="button"
              onClick={onNavigateUpload}
              className="button-primary cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Upload Paper</span>
            </button>
          </div>
        }
      />

      {/* Search & Multi-Criteria Filter Panel */}
      <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
        {/* Top: Search Bar + View Toggle */}
        <div className="p-3 border-b border-slate-100 bg-white">
          <div className="flex items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search papers by subject, keyword, or year (e.g., GS I, CSAT, Polity)..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50/80 pl-9 pr-8 py-2 text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:border-indigo-500 focus:outline-none transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-2.5 p-0.5 text-slate-400 hover:text-slate-600 rounded cursor-pointer transition-colors"
                  title="Clear search text"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Layout Toggle */}
            <div
              className="inline-flex items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-100 p-0.5 shrink-0"
              aria-label="View layout mode"
            >
              <button
                type="button"
                onClick={() => setPaperViewMode("grid")}
                aria-label="Show papers as grid"
                aria-pressed={paperViewMode === "grid"}
                title="Grid layout"
                className={`cursor-pointer rounded-lg p-1.5 transition-colors ${
                  paperViewMode === "grid"
                    ? "bg-white text-indigo-700 shadow-xs"
                    : "text-slate-500 hover:text-slate-900"
                }`}
              >
                <Grid2X2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPaperViewMode("list")}
                aria-label="Show papers as list"
                aria-pressed={paperViewMode === "list"}
                title="List layout"
                className={`cursor-pointer rounded-lg p-1.5 transition-colors ${
                  paperViewMode === "list"
                    ? "bg-white text-indigo-700 shadow-xs"
                    : "text-slate-500 hover:text-slate-900"
                }`}
              >
                <List className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Separate Top Quick Chip Filters: Type (Objective / Subjective) & Format (MCQ / Cloze) */}
          <div className="flex flex-wrap items-center gap-2 pt-2.5">
            <div
              role="group"
              aria-label="Filter by paper type"
              className="inline-flex flex-wrap items-center gap-1.5"
            >
              {(
                [
                  {
                    id: "objective",
                    label: "Objective",
                    count: objectiveCount,
                    active:
                      "border-indigo-600 bg-indigo-600 text-white shadow-xs",
                    idle: "border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:text-indigo-700",
                    countActive: "bg-indigo-700 text-white",
                    countIdle: "bg-indigo-50 text-indigo-700",
                  },
                  {
                    id: "subjective",
                    label: "Subjective",
                    count: subjectiveCount,
                    active:
                      "border-violet-600 bg-violet-600 text-white shadow-xs",
                    idle: "border-slate-200 bg-white text-slate-700 hover:border-violet-300 hover:text-violet-700",
                    countActive: "bg-violet-700 text-white",
                    countIdle: "bg-violet-50 text-violet-700",
                  },
                ] as const
              ).map((chip) => {
                const isActive = selectedExamType === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => {
                      const next = isActive ? "all" : chip.id;
                      setSelectedExamType(next);
                      if (next === "subjective") {
                        setSelectedObjectiveFormat("all");
                      }
                    }}
                    className={`cursor-pointer inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-all ${
                      isActive ? chip.active : chip.idle
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span
                      className={`text-[10px] font-mono rounded-full px-1.5 py-0.2 ${
                        isActive ? chip.countActive : chip.countIdle
                      }`}
                    >
                      {chip.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div
              className="hidden sm:block h-4 w-px bg-slate-200 mx-0.5"
              aria-hidden="true"
            />

            <div
              role="group"
              aria-label="Filter by question format"
              className="inline-flex flex-wrap items-center gap-1.5"
            >
              {(
                [
                  {
                    id: "mcq",
                    label: "MCQ",
                    count: mcqCount,
                    active: "border-sky-600 bg-sky-600 text-white shadow-xs",
                    idle: "border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:text-sky-700",
                    countActive: "bg-sky-700 text-white",
                    countIdle: "bg-sky-50 text-sky-700",
                  },
                  {
                    id: "cloze",
                    label: "Cloze",
                    count: clozeCount,
                    active: "border-cyan-600 bg-cyan-600 text-white shadow-xs",
                    idle: "border-slate-200 bg-white text-slate-700 hover:border-cyan-300 hover:text-cyan-700",
                    countActive: "bg-cyan-700 text-white",
                    countIdle: "bg-cyan-50 text-cyan-700",
                  },
                ] as const
              ).map((chip) => {
                const isActive = selectedObjectiveFormat === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => {
                      const next = isActive ? "all" : chip.id;
                      setSelectedObjectiveFormat(next);
                      if (next !== "all" && selectedExamType === "subjective") {
                        setSelectedExamType("all");
                      }
                    }}
                    className={`cursor-pointer inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-all ${
                      isActive ? chip.active : chip.idle
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span
                      className={`text-[10px] font-mono rounded-full px-1.5 py-0.2 ${
                        isActive ? chip.countActive : chip.countIdle
                      }`}
                    >
                      {chip.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Current Filtered Criteria in Small Text Right Below Quick Chips */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-2 px-0.5 text-[11px]">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold text-slate-400">
                Current filters:
              </span>
              {hasActiveFilters ? (
                <>
                  {(
                    [
                      selectedAttemptFilter !== "all"
                        ? {
                            key: "attempt",
                            label:
                              selectedAttemptFilter === "attempted"
                                ? "Attempted"
                                : selectedAttemptFilter === "unattempted"
                                  ? "Unattempted"
                                  : selectedAttemptFilter === "mock"
                                    ? "Mock Attempted"
                                    : "Practice Attempted",
                            cls: "bg-emerald-50 text-emerald-800 border-emerald-200",
                          }
                        : null,
                      selectedSource !== "all"
                        ? {
                            key: "source",
                            label:
                              selectedSource === "retest"
                                ? "Re-Tests"
                                : selectedSource === "custom"
                                  ? "Uploaded"
                                  : "Pre-Defined",
                            cls: "bg-purple-50 text-purple-800 border-purple-200",
                          }
                        : null,
                      selectedCategory !== "all"
                        ? {
                            key: "category",
                            label:
                              selectedCategory === "prelims"
                                ? "Prelims"
                                : "Mains",
                            cls: "bg-indigo-50 text-indigo-800 border-indigo-200",
                          }
                        : null,
                      selectedExamType !== "all"
                        ? {
                            key: "examType",
                            label:
                              selectedExamType === "objective"
                                ? "Objective"
                                : "Subjective",
                            cls:
                              selectedExamType === "objective"
                                ? "bg-indigo-50 text-indigo-800 border-indigo-200"
                                : "bg-violet-50 text-violet-800 border-violet-200",
                          }
                        : null,
                      selectedObjectiveFormat !== "all"
                        ? {
                            key: "format",
                            label:
                              selectedObjectiveFormat === "mcq"
                                ? "MCQ"
                                : "Cloze",
                            cls:
                              selectedObjectiveFormat === "mcq"
                                ? "bg-sky-50 text-sky-800 border-sky-200"
                                : "bg-cyan-50 text-cyan-800 border-cyan-200",
                          }
                        : null,
                      selectedDateRange !== "all"
                        ? {
                            key: "date",
                            label:
                              selectedDateRange === "custom"
                                ? `${customStartDate || "Start"} to ${customEndDate || "End"}`
                                : DATE_RANGE_LABELS[selectedDateRange],
                            cls: "bg-amber-50 text-amber-900 border-amber-200",
                            isDate: true,
                          }
                        : null,
                      searchQuery.trim()
                        ? {
                            key: "search",
                            label: `“${searchQuery.trim()}”`,
                            cls: "bg-slate-100 text-slate-700 border-slate-200 font-medium",
                          }
                        : null,
                    ].filter(Boolean) as Array<{
                      key: string;
                      label: string;
                      cls: string;
                      isDate?: boolean;
                    }>
                  ).map((badge, idx) => (
                    <span
                      key={badge.key}
                      className="inline-flex items-center gap-1.5"
                    >
                      {idx > 0 && (
                        <span className="text-[10px] font-bold text-slate-400">
                          AND
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-semibold text-[11px] border ${badge.cls}`}
                      >
                        {badge.isDate && (
                          <Calendar className="h-3 w-3 text-amber-700" />
                        )}
                        {badge.label}
                      </span>
                    </span>
                  ))}
                  <span className="text-slate-400 font-normal">
                    &bull; {filteredPapers.length} of {papers.length}{" "}
                    {filteredPapers.length === 1 ? "paper" : "papers"} shown
                  </span>
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="cursor-pointer font-semibold text-indigo-600 hover:text-indigo-800 hover:underline transition-colors ml-1"
                  >
                    Reset all
                  </button>
                </>
              ) : (
                <span className="text-slate-400">
                  Showing all {papers.length} papers &bull; No active
                  restrictions
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end pt-1 sm:pt-0">
              <button
                type="button"
                onClick={() => setIsMobileFiltersOpen(!isMobileFiltersOpen)}
                className="cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white text-indigo-700 hover:bg-slate-50 border border-indigo-200 transition-colors shadow-2xs shrink-0"
              >
                <Filter className="h-3 w-3 text-indigo-600" />
                <span>
                  {isMobileFiltersOpen ? "Collapse filters" : "Filter options"}
                </span>
                {activeFiltersCount > 0 && (
                  <span className="h-4 w-4 rounded-full bg-indigo-600 text-white font-mono text-[10px] flex items-center justify-center font-bold">
                    {activeFiltersCount}
                  </span>
                )}
                <ChevronDown
                  className={`h-3 w-3 transition-transform ${
                    isMobileFiltersOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
              <div className="text-[11px] text-slate-400 hidden sm:block">
                Combine filters using AND logic
              </div>
            </div>
          </div>
        </div>

        {/* Filter Rows with Small Gap and Distinct Highlighting */}
        <div
          className={`p-2.5 sm:p-3 bg-slate-50/50 space-y-2 ${
            isMobileFiltersOpen ? "block" : "hidden"
          }`}
        >
          {/* Row 1: Attempted, Unattempted */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold text-slate-500 w-24 shrink-0">
              Attempt:
            </span>
            <div className="inline-flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setSelectedAttemptFilter("all")}
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                  selectedAttemptFilter === "all"
                    ? "bg-slate-900 text-white shadow-2xs font-semibold"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                All Papers
                <span
                  className={`text-[10px] font-mono rounded px-1 ${
                    selectedAttemptFilter === "all"
                      ? "bg-white/20 text-white"
                      : "text-slate-400 bg-slate-100"
                  }`}
                >
                  {papers.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setSelectedAttemptFilter(
                    selectedAttemptFilter === "attempted" ? "all" : "attempted",
                  )
                }
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                  selectedAttemptFilter === "attempted"
                    ? "border border-emerald-500 bg-emerald-500 text-white font-semibold shadow-xs ring-1 ring-emerald-500"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-700"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    selectedAttemptFilter === "attempted"
                      ? "bg-white"
                      : "bg-emerald-500"
                  }`}
                />
                Attempted
                <span
                  className={`text-[10px] font-mono rounded px-1 ${
                    selectedAttemptFilter === "attempted"
                      ? "bg-emerald-600 text-white"
                      : "text-emerald-700 bg-emerald-50"
                  }`}
                >
                  {attemptedCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setSelectedAttemptFilter(
                    selectedAttemptFilter === "unattempted"
                      ? "all"
                      : "unattempted",
                  )
                }
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                  selectedAttemptFilter === "unattempted"
                    ? "border border-slate-700 bg-slate-700 text-white font-semibold shadow-xs ring-1 ring-slate-700"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-slate-400 hover:text-slate-800"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    selectedAttemptFilter === "unattempted"
                      ? "bg-white"
                      : "bg-slate-400"
                  }`}
                />
                Unattempted
                <span
                  className={`text-[10px] font-mono rounded px-1 ${
                    selectedAttemptFilter === "unattempted"
                      ? "bg-slate-800 text-white"
                      : "text-slate-600 bg-slate-100"
                  }`}
                >
                  {unattemptedCount}
                </span>
              </button>
            </div>
          </div>

          {/* Row Divider with AND badge */}
          <div className="flex items-center gap-2 pl-4 sm:pl-6">
            <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 bg-slate-200/80 rounded px-1.5 py-0.5">
              AND
            </span>
            <div className="h-px bg-slate-200/80 flex-1" />
          </div>

          {/* Row 2: Uploaded, Pre-Defined */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold text-slate-500 w-24 shrink-0">
              Source:
            </span>
            <div className="inline-flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setSelectedSource("all")}
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                  selectedSource === "all"
                    ? "bg-slate-900 text-white shadow-2xs font-semibold"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                All Sources
                <span
                  className={`text-[10px] font-mono rounded px-1 ${
                    selectedSource === "all"
                      ? "bg-white/20 text-white"
                      : "text-slate-400 bg-slate-100"
                  }`}
                >
                  {papers.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setSelectedSource(
                    selectedSource === "custom" ? "all" : "custom",
                  )
                }
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                  selectedSource === "custom"
                    ? "border border-purple-600 bg-purple-600 text-white font-semibold shadow-xs ring-1 ring-purple-600"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-purple-300 hover:text-purple-700"
                }`}
              >
                <FileUp className="h-3 w-3" />
                Uploaded
                <span
                  className={`text-[10px] font-mono rounded px-1 ${
                    selectedSource === "custom"
                      ? "bg-purple-700 text-white"
                      : "text-purple-700 bg-purple-50"
                  }`}
                >
                  {customPapersCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setSelectedSource(
                    selectedSource === "predefined" ? "all" : "predefined",
                  )
                }
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                  selectedSource === "predefined"
                    ? "border border-blue-600 bg-blue-600 text-white font-semibold shadow-xs ring-1 ring-blue-600"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700"
                }`}
              >
                <BookOpen className="h-3 w-3" />
                Pre-Defined
                <span
                  className={`text-[10px] font-mono rounded px-1 ${
                    selectedSource === "predefined"
                      ? "bg-blue-700 text-white"
                      : "text-blue-700 bg-blue-50"
                  }`}
                >
                  {predefinedPapersCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setSelectedSource(
                    selectedSource === "retest" ? "all" : "retest",
                  )
                }
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                  selectedSource === "retest"
                    ? "border border-amber-600 bg-amber-600 text-white font-semibold shadow-xs ring-1 ring-amber-600"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-amber-300 hover:text-amber-700"
                }`}
              >
                <RotateCcw className="h-3 w-3" />
                Re-Tests
                <span
                  className={`text-[10px] font-mono rounded px-1 ${
                    selectedSource === "retest"
                      ? "bg-amber-700 text-white"
                      : "text-amber-700 bg-amber-50"
                  }`}
                >
                  {retestPapersCount}
                </span>
              </button>

              {selectedSource === "retest" &&
                retestPapersCount > 0 &&
                onDeletePaper && (
                  <button
                    type="button"
                    onClick={handleCleanupRetests}
                    className="cursor-pointer ml-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 border border-rose-200 transition-colors shadow-2xs"
                    title="Purge all generated mistake re-test sessions"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Clean Up All Re-Tests ({retestPapersCount})</span>
                  </button>
                )}
            </div>
          </div>

          {/* Row Divider with AND badge */}
          <div className="flex items-center gap-2 pl-4 sm:pl-6">
            <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 bg-slate-200/80 rounded px-1.5 py-0.5">
              AND
            </span>
            <div className="h-px bg-slate-200/80 flex-1" />
          </div>

          {/* Row 3: All, Prelims, Mains, Date Range */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold text-slate-500 w-24 shrink-0">
              Stage &amp; Date:
            </span>
            <div className="inline-flex items-center gap-1.5 flex-wrap flex-1">
              <button
                type="button"
                onClick={() => setSelectedCategory("all")}
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                  selectedCategory === "all"
                    ? "bg-indigo-600 text-white shadow-2xs font-semibold"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:text-indigo-700"
                }`}
              >
                All Stages
              </button>

              <button
                type="button"
                onClick={() =>
                  setSelectedCategory(
                    selectedCategory === "prelims" ? "all" : "prelims",
                  )
                }
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                  selectedCategory === "prelims"
                    ? "border border-indigo-600 bg-indigo-600 text-white font-semibold shadow-xs ring-1 ring-indigo-600"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-700"
                }`}
              >
                Prelims
                <span
                  className={`text-[10px] font-mono rounded px-1 ${
                    selectedCategory === "prelims"
                      ? "bg-indigo-700 text-white"
                      : "text-slate-400 bg-slate-100"
                  }`}
                >
                  {prelimsCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setSelectedCategory(
                    selectedCategory === "mains" ? "all" : "mains",
                  )
                }
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                  selectedCategory === "mains"
                    ? "border border-indigo-600 bg-indigo-600 text-white font-semibold shadow-xs ring-1 ring-indigo-600"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-700"
                }`}
              >
                Mains
                <span
                  className={`text-[10px] font-mono rounded px-1 ${
                    selectedCategory === "mains"
                      ? "bg-indigo-700 text-white"
                      : "text-slate-400 bg-slate-100"
                  }`}
                >
                  {mainsCount}
                </span>
              </button>

              {/* Vertical Divider */}
              <div className="h-4 w-px bg-slate-300 mx-1" />

              {/* Date Range Selector */}
              <div
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs transition-all ${
                  selectedDateRange !== "all"
                    ? "border border-amber-500 bg-amber-50 text-amber-900 font-semibold shadow-xs ring-1 ring-amber-500"
                    : "border border-slate-200 bg-white text-slate-700 hover:border-amber-300 hover:bg-slate-50"
                }`}
              >
                <Calendar
                  className={`h-3.5 w-3.5 shrink-0 ${
                    selectedDateRange !== "all"
                      ? "text-amber-700"
                      : "text-slate-400"
                  }`}
                />
                <select
                  value={selectedDateRange}
                  onChange={(e) =>
                    setSelectedDateRange(e.target.value as DateRangePreset)
                  }
                  className="bg-transparent font-medium text-xs text-slate-800 focus:outline-hidden cursor-pointer"
                  title="Filter papers by date range"
                >
                  <option value="all">All Dates</option>
                  <option value="last-week">Last week (7 days)</option>
                  <option value="last-2-weeks">Last 2 weeks</option>
                  <option value="last-month">Last month</option>
                  <option value="last-3-months">Last 3 months</option>
                  <option value="last-6-months">Last 6 months</option>
                  <option value="last-9-months">Last 9 months</option>
                  <option value="last-year">Last Year (date-to-date)</option>
                  <option value="ytd">YTD</option>
                  <option value="custom">Custom range...</option>
                </select>

                {selectedDateRange !== "all" && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDateRange("all");
                      setCustomStartDate("");
                      setCustomEndDate("");
                    }}
                    className="text-amber-700 hover:text-amber-900 p-0.5 rounded hover:bg-amber-100 cursor-pointer ml-0.5"
                    title="Clear date filter"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              {/* Custom Date Range Inline Inputs */}
              {selectedDateRange === "custom" && (
                <div className="inline-flex items-center gap-1.5 bg-amber-50/70 border border-amber-200 rounded-lg px-2 py-0.5 text-xs text-slate-700 shadow-2xs animate-in fade-in duration-150">
                  <input
                    type="date"
                    value={customStartDate}
                    onChange={(e) => setCustomStartDate(e.target.value)}
                    className="bg-white border border-slate-200 rounded px-1.5 py-0.5 text-[11px] text-slate-800 font-mono focus:outline-hidden focus:border-amber-500"
                    title="From date"
                  />
                  <span className="text-[10px] text-amber-900 font-bold">
                    to
                  </span>
                  <input
                    type="date"
                    value={customEndDate}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    className="bg-white border border-slate-200 rounded px-1.5 py-0.5 text-[11px] text-slate-800 font-mono focus:outline-hidden focus:border-amber-500"
                    title="To date"
                  />
                  {(customStartDate || customEndDate) && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomStartDate("");
                        setCustomEndDate("");
                      }}
                      className="text-amber-700 hover:text-amber-900 p-0.5 rounded hover:bg-amber-100 cursor-pointer"
                      title="Clear custom dates"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Papers Grid */}
      {isLoading ? (
        <div className="bi-card rounded-2xl p-16 text-center border border-slate-200 bg-white space-y-4 shadow-sm animate-in fade-in duration-200">
          <div className="h-10 w-10 border-3 border-indigo-200 border-t-indigo-600 rounded-full animate-spin mx-auto" />
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-slate-800">
              Loading Question Papers...
            </h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Fetching paper library, mock tests, and question banks.
            </p>
          </div>
        </div>
      ) : filteredPapers.length === 0 ? (
        <div className="bi-card rounded-2xl p-12 text-center border-dashed border-slate-300">
          {selectedSource === "custom" ? (
            <>
              <FileUp className="mx-auto h-12 w-12 text-purple-400 mb-3" />
              <h3 className="text-base font-bold text-slate-800">
                No user-uploaded papers match your filter
              </h3>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                {customPapersCount === 0
                  ? "You haven't uploaded any custom test papers yet. Upload mock test papers with custom question counts and scoring rules anytime."
                  : "No uploaded assessments matched the combined search, attempt, and year filters."}
              </p>
              <div className="mt-4 flex items-center justify-center gap-2">
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors"
                  >
                    Reset filters
                  </button>
                )}
                <button
                  onClick={onNavigateUpload}
                  className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white shadow-xs transition-colors"
                >
                  <Plus className="h-4 w-4" />
                  <span>Upload Custom Paper</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <BookOpen className="mx-auto h-12 w-12 text-slate-400 mb-3" />
              <h3 className="text-base font-bold text-slate-800">
                No question papers match your filters
              </h3>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                No papers found matching the combined criteria. Try clearing the
                search term or resetting some filters.
              </p>
              {hasActiveFilters && (
                <div className="mt-4">
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition-colors"
                  >
                    Reset all filters
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <>
        <div
          className={
            paperViewMode === "grid"
              ? "grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3"
              : "flex flex-col gap-3"
          }
        >
          {filteredPapers.slice(0, visibleCount).map((paper) => {
            const keyPresent = hasAnswerKey(paper);
            const solutionPresent = hasSolution(paper);
            const objFormat = formatByPaperId.get(paper.id) ?? null;
            const keyCount =
              Object.keys(paper.answerKey || {}).length ||
              (keyPresent ? paper.totalQuestions : 0);

            const isLocked = !isPro && !isPaperFree(paper);

            const paperAtts = attemptsByPaperId.get(paper.id) || [];
            const hasAttempt = paperAtts.length > 0;
            const mockAtts = paperAtts.filter((a) => a.mode === "mock");
            const practiceAtts = paperAtts.filter((a) => a.mode === "practice");
            const hasMock = mockAtts.length > 0;
            const hasPractice = practiceAtts.length > 0;
            const finishedAttempts = paperAtts.filter((attempt) =>
              Boolean(attempt.finishedAt),
            );
            const latestAttempt = (
              finishedAttempts.length > 0 ? finishedAttempts : paperAtts
            ).sort(
              (a, b) =>
                new Date(b.finishedAt || b.startedAt).getTime() -
                new Date(a.finishedAt || a.startedAt).getTime(),
            )[0];
            const cutoffStatus =
              hasAttempt && latestAttempt
                ? getPaperCutoffStatus(paper, latestAttempt)
                : null;

            return (
              <div
                key={paper.id}
                className={`flex overflow-hidden bg-white rounded-2xl border border-slate-200/80 p-5 group hover:border-slate-300 hover:shadow-sm transition-all cursor-pointer ${
                  paperViewMode === "grid"
                    ? "flex-col h-full"
                    : "flex-col md:grid md:grid-cols-[minmax(0,1fr)_minmax(260px,340px)] md:gap-5"
                }`}
              >
                <div className="flex flex-col flex-1 min-w-0">
                  {/* Fixed-height Header Bar (Year on left, Attempt & Cutoff badges on right) */}
                  <div className="flex h-7 items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 font-mono">
                        {paper.year}
                      </span>
                      {hasAttempt && (
                        <span
                          role="img"
                          aria-label="Attempted"
                          title="Attempted"
                          className="inline-block h-2 w-2 shrink-0 rounded-full bg-emerald-500 ring-2 ring-emerald-100"
                        />
                      )}
                      {isLocked && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 border border-amber-200">
                          <Lock className="h-2.5 w-2.5 text-amber-600" />
                          <span>PRO</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-1.5 shrink-0 text-[10px] font-semibold">
                      {hasMock && (
                        <span
                          aria-label={`${mockAtts.length} mock ${mockAtts.length === 1 ? "attempt" : "attempts"}`}
                          className="inline-flex items-center justify-center rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-indigo-700"
                        >
                          {mockAtts.length}{" "}
                          {mockAtts.length === 1 ? "mock" : "mocks"}
                        </span>
                      )}

                      {hasPractice && (
                        <span
                          aria-label={`${practiceAtts.length} practice ${practiceAtts.length === 1 ? "session" : "sessions"}`}
                          className="inline-flex items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-700"
                        >
                          {practiceAtts.length}{" "}
                          {practiceAtts.length === 1 ? "practice" : "practices"}
                        </span>
                      )}

                      {cutoffStatus?.hasCutoff && (
                        <span
                          title={
                            cutoffStatus.isCsat &&
                            cutoffStatus.cutoffValue === 33.33
                              ? `UPSC CSAT Qualifying benchmark: 33.3% (${cutoffStatus.cutoffCleared ? "Cleared" : "Below"})`
                              : `Cutoff benchmark: ${cutoffStatus.cutoffValue}${cutoffStatus.cutoffType === "percentage" ? "%" : " marks"} (${cutoffStatus.cutoffCleared ? "Cleared" : "Below"})`
                          }
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 ${
                            cutoffStatus.cutoffCleared
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-rose-200 bg-rose-50 text-rose-700"
                          }`}
                        >
                          {cutoffStatus.cutoffCleared ? (
                            <CheckCircle2 className="h-2.5 w-2.5" />
                          ) : (
                            <AlertTriangle className="h-2.5 w-2.5" />
                          )}
                          <span>{cutoffStatus.badgeText}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Clean Title Container - strictly 44px (h-11) across every card */}
                  <div className="mt-2.5 h-11 flex items-start overflow-hidden">
                    <h3
                      onClick={() => setViewingSummaryPaper(paper)}
                      className="text-sm font-semibold text-slate-900 group-hover:text-indigo-600 transition-colors leading-snug line-clamp-2 cursor-pointer hover:underline underline-offset-2"
                      title={`Click to view paper summary & rules for ${getPaperDisplayTitle(paper)}`}
                    >
                      {getPaperDisplayTitle(paper)}
                    </h3>
                  </div>

                  {/* Meta details row */}
                  <div className="mt-1.5 min-h-5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400 font-normal">
                    <span className="whitespace-nowrap">
                      {paper.totalQuestions} Questions
                    </span>
                    <span aria-hidden="true">•</span>
                    <span className="whitespace-nowrap">
                      {paper.timeMinutes} mins
                    </span>
                    <span aria-hidden="true">•</span>
                    <span className="whitespace-nowrap">
                      {paper.totalMarks} Marks
                    </span>
                    {paper.createdAt && isUserUploadedPaper(paper) && (
                      <>
                        <span aria-hidden="true">•</span>
                        <span
                          className="whitespace-nowrap"
                          title={formatDateTime(paper.createdAt)}
                        >
                          {formatDateTime(new Date(paper.createdAt))}
                        </span>
                      </>
                    )}
                  </div>

                  {/* Status Indicators row */}
                  <div className="mt-2.5 pt-2 border-t border-slate-100 min-h-7 flex flex-wrap items-center gap-1.5 text-[11px]">
                    {paper.examType === "objective" ? (
                      <>
                        {objFormat === "cloze" ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-cyan-50 text-cyan-800 border border-cyan-200/80 shrink-0">
                            Cloze
                          </span>
                        ) : objFormat === "mixed" ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-cyan-50 text-cyan-800 border border-cyan-200/80 shrink-0">
                            MCQ + Cloze
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-sky-50 text-sky-800 border border-sky-200/80 shrink-0">
                            MCQ
                          </span>
                        )}
                        {keyPresent ? (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-50/70 text-emerald-700 border border-emerald-200/60 shrink-0">
                            <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                            <span>Key ({keyCount} Qs)</span>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-50/70 text-amber-700 border border-amber-200/60 shrink-0">
                            <AlertCircle className="h-3 w-3 text-amber-600" />
                            <span>No Key</span>
                          </div>
                        )}
                        {paper.explanations &&
                          Object.keys(paper.explanations).length > 0 && (
                            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-indigo-50/70 text-indigo-700 border border-indigo-200/60 shrink-0">
                              <BookOpen className="h-3 w-3 text-indigo-600" />
                              <span>Explanations</span>
                            </div>
                          )}
                      </>
                    ) : (
                      <>
                        <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-violet-50/70 text-violet-700 border border-violet-200/60 shrink-0">
                          <span>
                            Subjective ·{" "}
                            {getSubjectiveScopeLabel(
                              inferSubjectiveTestScope(paper),
                            )}
                          </span>
                        </div>
                        {paper.includeInSubjectiveDashboard === false && (
                          <div className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200/80 shrink-0">
                            Excluded from overall stats
                          </div>
                        )}
                      </>
                    )}

                    {paper.cutoffEnabled &&
                      typeof paper.cutoffValue === "number" && (
                        <div
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 shrink-0"
                          title={
                            paper.cutoffType === "percentage" &&
                            paper.totalMarks > 0
                              ? `Qualifying target: ${paper.cutoffValue}% (${Math.round((paper.cutoffValue / 100) * paper.totalMarks * 10) / 10}/${paper.totalMarks} marks)`
                              : `Qualifying target: ${paper.cutoffValue}${paper.cutoffType === "percentage" ? "%" : " marks"}`
                          }
                        >
                          <Target className="h-3 w-3 text-amber-600" />
                          <span>
                            Qualifying:{" "}
                            {paper.cutoffType === "percentage"
                              ? `${paper.cutoffValue}%${paper.totalMarks > 0 ? ` (${Math.round((paper.cutoffValue / 100) * paper.totalMarks * 10) / 10})` : ""}`
                              : `${paper.cutoffValue} M`}
                          </span>
                        </div>
                      )}

                    {solutionPresent ? (
                      <button
                        onClick={() => setViewingSolutionPaper(paper)}
                        className="cursor-pointer inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-50 text-slate-600 border border-slate-200 hover:bg-slate-100 hover:text-slate-900 transition-colors shrink-0"
                        title="Click to view attached solution booklet"
                      >
                        <FileText className="h-3 w-3 text-slate-500" />
                        <span>Solution</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400 shrink-0">
                        No Solution
                      </span>
                    )}
                  </div>
                </div>

                {/* Bottom Action Area: Uniformly anchored to bottom */}
                <div
                  className={`space-y-2 ${
                    paperViewMode === "grid"
                      ? "mt-auto pt-3 border-t border-slate-100"
                      : "mt-4 border-t border-slate-100 pt-3 md:mt-0 md:border-l md:border-t-0 md:pl-5 md:pt-0 md:self-stretch md:flex md:flex-col md:justify-center"
                  }`}
                >
                  {/* Primary Test Actions */}
                  <div className="grid grid-cols-2 gap-2">
                    {isLocked ? (
                      <>
                        <button
                          onClick={() => openProUpgradeModal(paper.label)}
                          className="cursor-pointer flex items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/70 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 transition-colors"
                        >
                          <Lock className="h-3.5 w-3.5 text-amber-600" />
                          <span>Practice</span>
                        </button>
                        <button
                          onClick={() => openProUpgradeModal(paper.label)}
                          className="cursor-pointer flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 py-2 text-xs font-semibold text-white transition-all shadow-xs"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          <span>Mock</span>
                        </button>
                      </>
                    ) : (
                      <>
                        {keyPresent || paper.examType === "subjective" ? (
                          <button
                            onClick={() => onStartExam(paper, "practice")}
                            className="cursor-pointer flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 py-2 text-xs font-semibold text-slate-700 transition-colors shadow-2xs"
                          >
                            <Play className="h-3.5 w-3.5 text-slate-500" />
                            <span>Practice</span>
                          </button>
                        ) : (
                          <button
                            onClick={() =>
                              handleOpenAttachModal(paper, "key", true)
                            }
                            title="Practice mode requires an answer key"
                            className="cursor-pointer flex items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 transition-colors"
                          >
                            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                            <span>Add Key</span>
                          </button>
                        )}

                        <button
                          onClick={() => onStartExam(paper, "mock")}
                          className="cursor-pointer flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 py-2 text-xs font-semibold text-white transition-all shadow-xs"
                        >
                          <Clock className="h-3.5 w-3.5" />
                          <span>Mock Exam</span>
                        </button>
                      </>
                    )}
                  </div>

                  {/* Clean Utility Footer */}
                  <div className="flex items-center justify-between text-xs pt-1">
                    <div className="flex items-center gap-2">
                      {paper.qpUrl?.startsWith("local://") ? (
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenPdfMenuId((prev) =>
                                prev === paper.id ? null : paper.id,
                              )
                            }
                            aria-expanded={openPdfMenuId === paper.id}
                            className="cursor-pointer inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-indigo-700 transition-colors"
                            title="Export PDF (Paper only or With Solutions)"
                          >
                            <FileText className="h-3 w-3" />
                            <span>PDF</span>
                            <ChevronDown
                              className={`h-2.5 w-2.5 transition-transform ${
                                openPdfMenuId === paper.id ? "rotate-180" : ""
                              }`}
                            />
                          </button>
                          {openPdfMenuId === paper.id && (
                            <>
                              <div
                                className="fixed inset-0 z-30"
                                onClick={() => setOpenPdfMenuId(null)}
                              />
                              <div className="absolute left-0 bottom-full mb-1.5 z-40 w-48 rounded-xl border border-slate-200 bg-white p-1 shadow-xl space-y-0.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleExportMarkdownPdf(paper, false)
                                  }
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                                >
                                  <FileText className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                  <span>Questions only (PDF)</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleExportMarkdownPdf(paper, true)
                                  }
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 cursor-pointer"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                                  <span>With answers &amp; solutions</span>
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      ) : (
                        <a
                          href={`/api/paper-download?url=${encodeURIComponent(paper.qpUrl)}&filename=${encodeURIComponent(getPaperDownloadFilename(paper))}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="cursor-pointer inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800 transition-colors"
                          title="Open Question Paper PDF in new tab; downloads use the paper name"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span>PDF</span>
                        </a>
                      )}

                      <button
                        onClick={() => handleOpenAttachModal(paper, "key")}
                        className="cursor-pointer inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-indigo-600 transition-colors"
                        title="Attach or replace answer key"
                      >
                        <Key className="h-3 w-3" />
                        <span>{keyPresent ? "Key" : "Add Key"}</span>
                      </button>

                      <button
                        onClick={() => handleOpenAttachModal(paper, "solution")}
                        className="cursor-pointer inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-indigo-600 transition-colors"
                        title="Upload solution booklet"
                      >
                        <FileUp className="h-3 w-3" />
                        <span>Solution</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleOpenEdit(paper)}
                        className="cursor-pointer text-[11px] text-slate-400 hover:text-slate-700 transition-colors"
                        title="Edit question count, marks and duration"
                      >
                        <Settings2 className="h-3 w-3" />
                      </button>

                      {onDeletePaper && (
                        <button
                          onClick={() => onDeletePaper(paper.id)}
                          className="cursor-pointer text-[11px] text-slate-400 hover:text-rose-600 transition-colors"
                          title="Remove this paper"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {filteredPapers.length > visibleCount && (
          <div className="flex justify-center pt-2">
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => prev + 24)}
              className="cursor-pointer rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-5 py-2.5 text-xs font-semibold text-slate-700 shadow-2xs transition-colors"
            >
              Show more ({filteredPapers.length - visibleCount} remaining)
            </button>
          </div>
        )}
        </>
      )}

      {/* Attach Answer Key / Solution Modal */}
      {attachingPaper &&
        mounted &&
        createPortal(
          <div className="fixed inset-0 z-[9999] overflow-y-auto flex min-h-full items-start sm:items-center justify-center p-3 sm:p-6 py-8 sm:py-12 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
            <div className="relative my-auto w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
              <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Upload className="h-4.5 w-4.5 text-indigo-600" />
                    Attach Files for {attachingPaper.label}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Attach answer key or official solution PDF booklet
                  </p>
                </div>
                <button
                  onClick={() => setAttachingPaper(null)}
                  className="cursor-pointer text-slate-400 hover:text-slate-700 p-1 rounded-lg transition-colors"
                >
                  <X className="h-4.5 w-4.5" />
                </button>
              </div>

              {/* Modal Tab Switcher */}
              <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl border border-slate-200/80 text-xs font-semibold">
                {attachingPaper.examType === "objective" && (
                  <button
                    type="button"
                    onClick={() => setModalActiveTab("key")}
                    className={`cursor-pointer flex-1 py-2 rounded-lg flex items-center justify-center gap-1.5 transition-colors ${
                      modalActiveTab === "key"
                        ? "bg-white text-indigo-700 shadow-xs font-bold"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <Key className="h-3.5 w-3.5" />
                    <span>1. Answer Key</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setModalActiveTab("solution")}
                  className={`cursor-pointer flex-1 py-2 rounded-lg flex items-center justify-center gap-1.5 transition-colors ${
                    modalActiveTab === "solution"
                      ? "bg-white text-indigo-700 shadow-xs font-bold"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>2. Solution PDF</span>
                </button>
              </div>

              {attachPromptReason && (
                <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 font-medium">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                  <span>{attachPromptReason}</span>
                </div>
              )}

              {attachError && (
                <div className="flex items-start gap-2 rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 font-medium">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{attachError}</span>
                </div>
              )}

              {/* Tab 1: Answer Key Form */}
              {modalActiveTab === "key" &&
                attachingPaper.examType === "objective" && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800">
                        Answer Key Input
                      </span>
                      <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[11px] font-semibold">
                        <button
                          type="button"
                          onClick={() => setAttachAkMode("paste")}
                          className={`cursor-pointer px-2.5 py-1 rounded-md transition-colors ${
                            attachAkMode === "paste"
                              ? "bg-white text-indigo-700 font-bold shadow-2xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          Paste Text
                        </button>
                        <button
                          type="button"
                          onClick={() => setAttachAkMode("upload")}
                          className={`cursor-pointer px-2.5 py-1 rounded-md transition-colors ${
                            attachAkMode === "upload"
                              ? "bg-white text-indigo-700 font-bold shadow-2xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          Upload .txt
                        </button>
                      </div>
                    </div>

                    {attachAkMode === "upload" ? (
                      <label className="cursor-pointer flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-xs font-medium text-slate-700 hover:border-indigo-500 hover:bg-slate-100/60 transition-colors">
                        <FileUp className="h-7 w-7 text-indigo-600 mb-2" />
                        <span className="font-semibold">
                          {attachAkFile
                            ? attachAkFile.name
                            : "Select .txt answer key file"}
                        </span>
                        <span className="text-[10px] text-slate-400 mt-0.5">
                          Click to browse your device
                        </span>
                        <input
                          type="file"
                          accept=".txt"
                          onChange={(e) =>
                            setAttachAkFile(e.target.files?.[0] || null)
                          }
                          className="hidden"
                        />
                      </label>
                    ) : (
                      <div>
                        <textarea
                          value={attachAkText}
                          onChange={(e) => setAttachAkText(e.target.value)}
                          placeholder={`1. a\n2. c\n3. d\n4. b\n...\n100. a`}
                          rows={6}
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-indigo-500 focus:bg-white"
                        />
                        {(() => {
                          const detailed = parseAnswerKeyDetailed(attachAkText);
                          const ansCount = Object.keys(detailed.answers).length;
                          const expCount = Object.keys(
                            detailed.explanations,
                          ).length;
                          return (
                            <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-500 mt-1 font-mono gap-1">
                              <span>
                                Recognized:{" "}
                                <strong className="text-emerald-700 font-bold">
                                  {ansCount}
                                </strong>{" "}
                                answers
                                {expCount > 0 && (
                                  <span className="ml-1.5 text-indigo-700 font-bold bg-indigo-50 border border-indigo-200 px-1.5 py-0.2 rounded">
                                    💡 {expCount} explanations
                                  </span>
                                )}
                              </span>
                              <span>
                                Target: {attachingPaper.totalQuestions}{" "}
                                Questions
                              </span>
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                )}

              {/* Tab 2: Solution PDF Form */}
              {modalActiveTab === "solution" && (
                <div className="space-y-3">
                  <div>
                    <span className="text-xs font-bold text-slate-800 block">
                      Official Solution Booklet
                    </span>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Upload a PDF containing detailed model answers and
                      explanations.
                    </p>
                  </div>

                  <label className="cursor-pointer flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center hover:border-indigo-500 hover:bg-slate-100/60 transition-colors">
                    <FileUp className="h-7 w-7 text-indigo-600 mb-2" />
                    <span className="text-xs font-bold text-slate-800 truncate max-w-[280px]">
                      {attachExsFile
                        ? attachExsFile.name
                        : attachingPaper.exsUrl
                          ? "Choose new PDF to replace current solution"
                          : "Select solution .pdf document"}
                    </span>
                    <span className="text-[10px] text-slate-400 mt-0.5">
                      PDF format only
                    </span>
                    <input
                      type="file"
                      accept=".pdf"
                      onChange={(e) =>
                        setAttachExsFile(e.target.files?.[0] || null)
                      }
                      className="hidden"
                    />
                  </label>
                </div>
              )}

              {/* Modal Actions */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAttachingPaper(null)}
                  className="cursor-pointer px-4 py-2 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-800 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    isSubmittingAttach ||
                    (modalActiveTab === "key" &&
                      !attachAkText.trim() &&
                      !attachAkFile) ||
                    (modalActiveTab === "solution" && !attachExsFile)
                  }
                  onClick={handleSaveAttachment}
                  className="cursor-pointer px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white disabled:opacity-40 transition-all shadow-xs"
                >
                  {isSubmittingAttach ? "Saving..." : "Save Attachment"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Edit Paper Rules Modal */}
      {editingPaper &&
        mounted &&
        createPortal(
          <div className="fixed inset-0 z-[9999] overflow-y-auto flex min-h-full items-start sm:items-center justify-center p-3 sm:p-6 py-8 sm:py-12 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
            <div className="relative my-auto w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Edit Paper Rules
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingPaper.label}
                </p>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block text-slate-700 mb-1 font-bold">
                    Total Questions
                  </label>
                  <input
                    type="number"
                    value={editTotalQuestions}
                    onChange={(e) =>
                      setEditTotalQuestions(parseInt(e.target.value) || 0)
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-slate-800 text-xs focus:outline-none focus:border-indigo-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 mb-1 font-bold">
                    Total Marks
                  </label>
                  <input
                    type="number"
                    value={editTotalMarks}
                    onChange={(e) =>
                      setEditTotalMarks(parseFloat(e.target.value) || 0)
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-slate-800 text-xs focus:outline-none focus:border-indigo-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 mb-1 font-bold">
                    Time (Minutes)
                  </label>
                  <input
                    type="number"
                    value={editTimeMinutes}
                    onChange={(e) =>
                      setEditTimeMinutes(parseInt(e.target.value) || 0)
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-slate-800 text-xs focus:outline-none focus:border-indigo-500 focus:bg-white"
                  />
                </div>

                {editingPaper.examType === "objective" && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-700 mb-1 font-bold">
                        Correct Marks (+)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        value={editCorrectMarks}
                        onChange={(e) =>
                          setEditCorrectMarks(parseFloat(e.target.value) || 0)
                        }
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-slate-800 text-xs focus:outline-none focus:border-indigo-500 focus:bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-700 mb-1 font-bold">
                        Negative Penalty (-)
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        value={editIncorrectMarks}
                        onChange={(e) =>
                          setEditIncorrectMarks(parseFloat(e.target.value) || 0)
                        }
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-slate-800 text-xs focus:outline-none focus:border-indigo-500 focus:bg-white"
                      />
                    </div>
                  </div>
                )}

                {editingPaper.examType === "subjective" && (
                  <div className="rounded-xl border border-violet-200/80 bg-violet-50/40 p-3 space-y-2.5">
                    <div>
                      <label className="block text-slate-700 mb-1 font-bold">
                        Subjective Test Type
                      </label>
                      <select
                        value={editSubjectiveScope}
                        onChange={(e) =>
                          setEditSubjectiveScope(
                            e.target.value as SubjectiveTestScope,
                          )
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="full">Full-Length Mains (FLT)</option>
                        <option value="sectional">Sectional Test (SLT)</option>
                        <option value="unit">
                          Mini / Topic Unit Test (Clarification)
                        </option>
                      </select>
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="block text-slate-700 font-bold">
                          Per-Question Marks Schedule
                        </label>
                        {editMarksSchedule.trim() &&
                          (() => {
                            const parsed =
                              parseQuestionMarksSchedule(editMarksSchedule);
                            const vals = Object.values(parsed);
                            if (vals.length === 0) return null;
                            const sum =
                              Math.round(
                                vals.reduce((s, v) => s + v, 0) * 100,
                              ) / 100;
                            return (
                              <span className="font-mono text-[10px] font-bold text-violet-700 bg-violet-100 px-1.5 py-0.5 rounded">
                                {vals.length} Qs · {sum} pts
                              </span>
                            );
                          })()}
                      </div>
                      <input
                        type="text"
                        value={editMarksSchedule}
                        onChange={(e) => {
                          const next = e.target.value;
                          setEditMarksSchedule(next);
                          const parsed = parseQuestionMarksSchedule(next);
                          const vals = Object.values(parsed);
                          if (vals.length >= editTotalQuestions) {
                            const sum =
                              Math.round(
                                vals.reduce((s, v) => s + v, 0) * 100,
                              ) / 100;
                            setEditTotalMarks(sum);
                          }
                        }}
                        placeholder="e.g. Q1-7: 1, Q8-11: 2, Q12-14: 5, Q15: 10, Q16: 20"
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 placeholder-slate-400 focus:border-indigo-500 focus:outline-none"
                      />
                      <span className="block text-[10px] text-slate-500 mt-1">
                        Sets prior paper-setter max marks per question before
                        evaluation.
                      </span>
                    </div>
                    <label className="flex items-start gap-2 font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editIncludeInSubjDash}
                        onChange={(e) =>
                          setEditIncludeInSubjDash(e.target.checked)
                        }
                        className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>
                        Count attempts in Overall Subjective Dashboard
                        <span className="block font-normal text-[11px] text-slate-500 mt-0.5">
                          Uncheck for mini or topic-clarification tests you want
                          excluded from overall Mains averages.
                        </span>
                      </span>
                    </label>
                  </div>
                )}

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                  <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editCutoffEnabled}
                      onChange={(e) => setEditCutoffEnabled(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    Set qualifying marks / cutoff
                  </label>
                  {editCutoffEnabled && (
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={editCutoffType}
                        onChange={(e) =>
                          setEditCutoffType(e.target.value as CutoffType)
                        }
                        className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="percentage">Percentage</option>
                        <option value="marks">Marks</option>
                      </select>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={editCutoffValue}
                        onChange={(e) =>
                          setEditCutoffValue(parseFloat(e.target.value) || "")
                        }
                        placeholder={
                          editCutoffType === "percentage"
                            ? "e.g. 40"
                            : "e.g. 66.67"
                        }
                        className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-800 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  )}
                  <p className="text-[10px] text-slate-500">
                    Leave unchecked when this paper has no cutoff.
                  </p>
                </div>
              </div>

              {editError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                  {editError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isSavingEdit}
                  onClick={() => {
                    setEditingPaper(null);
                    setEditError(null);
                  }}
                  className="cursor-pointer px-4 py-2 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-800 transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSavingEdit}
                  onClick={handleSaveEdit}
                  className="cursor-pointer px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white transition-all shadow-xs disabled:opacity-50"
                >
                  {isSavingEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Paper Summary & Examination Rules Modal */}
      {viewingSummaryPaper &&
        mounted &&
        createPortal(
          <div className="fixed inset-0 z-[9999] overflow-y-auto flex min-h-full items-start sm:items-center justify-center p-3 sm:p-6 py-8 sm:py-12 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
            <div className="relative my-auto w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl space-y-4">
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 font-mono">
                      {viewingSummaryPaper.year || "2026"}
                    </span>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200 uppercase font-sans">
                      {viewingSummaryPaper.category === "prelims"
                        ? "Prelims"
                        : "Mains"}{" "}
                      · {viewingSummaryPaper.subject}
                    </span>
                    {viewingSummaryPaper.examType === "objective" ? (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Objective (MCQ)
                      </span>
                    ) : (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-violet-50 text-violet-700 border border-violet-200">
                        Subjective
                      </span>
                    )}
                  </div>
                  <h3 className="text-base font-bold text-slate-900 leading-snug">
                    {getPaperDisplayTitle(viewingSummaryPaper)}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingSummaryPaper(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Paper Metrics Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                <div className="p-2 bg-white rounded-lg border border-slate-200/60 shadow-2xs">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    Questions
                  </span>
                  <span className="text-sm font-black text-slate-900 font-mono mt-0.5 block">
                    {viewingSummaryPaper.totalQuestions}
                  </span>
                </div>
                <div className="p-2 bg-white rounded-lg border border-slate-200/60 shadow-2xs">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    Time Limit
                  </span>
                  <span className="text-sm font-black text-indigo-600 font-mono mt-0.5 block">
                    {viewingSummaryPaper.timeMinutes} mins
                  </span>
                </div>
                <div className="p-2 bg-white rounded-lg border border-slate-200/60 shadow-2xs">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    Total Marks
                  </span>
                  <span className="text-sm font-black text-slate-900 font-mono mt-0.5 block">
                    {viewingSummaryPaper.totalMarks}
                  </span>
                </div>
                <div className="p-2 bg-white rounded-lg border border-slate-200/60 shadow-2xs">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    Pacing Target
                  </span>
                  <span className="text-sm font-black text-slate-700 font-mono mt-0.5 block">
                    ~
                    {Math.round(
                      (viewingSummaryPaper.timeMinutes * 60) /
                        Math.max(1, viewingSummaryPaper.totalQuestions),
                    )}
                    s/q
                  </span>
                </div>
              </div>

              {/* Marking Rules Card */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2">
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <Scale className="h-3.5 w-3.5 text-indigo-600" />
                  <span>Marking Scheme & Negative Penalty</span>
                </h4>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200/80 flex items-center justify-between">
                    <span className="text-emerald-800 font-medium">
                      Correct Answer:
                    </span>
                    <span className="font-mono font-bold text-emerald-700">
                      +{viewingSummaryPaper.correctMarks || 2.0} Marks
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-rose-50/70 border border-rose-200/80 flex items-center justify-between">
                    <span className="text-rose-800 font-medium">
                      Incorrect Penalty:
                    </span>
                    <span className="font-mono font-bold text-rose-700">
                      -{viewingSummaryPaper.incorrectMarks || 0.667} Marks
                    </span>
                  </div>
                </div>

                {/* Cutoff Target if enabled */}
                {viewingSummaryPaper.cutoffEnabled &&
                  viewingSummaryPaper.cutoffValue !== undefined && (
                    <div className="p-2.5 rounded-lg bg-amber-50/70 border border-amber-200/80 text-xs text-amber-900 flex items-center justify-between">
                      <span className="font-medium">
                        Target Qualifying Cutoff:
                      </span>
                      <span className="font-mono font-bold text-amber-700">
                        {viewingSummaryPaper.cutoffValue}
                        {viewingSummaryPaper.cutoffType === "percentage"
                          ? "%"
                          : " Marks"}
                      </span>
                    </div>
                  )}
              </div>

              {/* Instructions & Examination Rules */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <BookOpen className="h-3.5 w-3.5 text-indigo-600" />
                  <span>Paper Rules & Candidate Instructions</span>
                </h4>
                <ul className="space-y-1.5 text-xs text-slate-700 leading-relaxed max-h-48 overflow-y-auto pr-1">
                  {viewingSummaryPaper.instructions &&
                  viewingSummaryPaper.instructions.length > 0 ? (
                    viewingSummaryPaper.instructions.map((inst, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{inst}</span>
                      </li>
                    ))
                  ) : (
                    <>
                      <li className="flex items-start gap-2">
                        <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>
                          Each objective question carries multiple choice
                          options with only one correct response.
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>
                          For every incorrect response, one-third (or designated
                          penalty) of the assigned marks will be deducted.
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>
                          Unattempted questions carry zero penalty and zero
                          marks.
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>
                          In Mock Exam mode, strict exam timing is enforced to
                          benchmark pacing and qualifying cutoffs.
                        </span>
                      </li>
                    </>
                  )}
                </ul>
              </div>

              {/* Actions */}
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 gap-2">
                <button
                  type="button"
                  onClick={() => setViewingSummaryPaper(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Close
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const p = viewingSummaryPaper;
                      setViewingSummaryPaper(null);
                      onStartExam(p, "practice");
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5 text-slate-500" />
                    <span>Practice</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const p = viewingSummaryPaper;
                      setViewingSummaryPaper(null);
                      onStartExam(p, "mock");
                    }}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Clock className="h-3.5 w-3.5" />
                    <span>Mock Exam</span>
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Detailed Solution Modal */}
      <DetailedSolutionModal
        isOpen={!!viewingSolutionPaper}
        onClose={() => setViewingSolutionPaper(null)}
        pdfUrl={viewingSolutionPaper?.exsUrl}
        paperTitle={`${viewingSolutionPaper?.label || ""} - Solution Key`}
      />

      {/* Random Topic Re-attempt Add-on */}
      <RandomTopicReattemptModal
        isOpen={isRandomModalOpen}
        onClose={() => setIsRandomModalOpen(false)}
        papers={papers}
        onStartPaper={onStartExam}
      />
    </div>
  );
}
