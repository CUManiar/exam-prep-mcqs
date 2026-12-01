"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import Link from "next/link";
import {
  X,
  BookOpen,
  CheckCircle2,
  XCircle,
  Sparkles,
  ExternalLink,
  Play,
  RotateCcw,
  Layers,
  ChevronLeft,
  ChevronRight,
  PenLine,
  Loader2,
} from "lucide-react";
import { SyllabusItem, QuestionPaper, ParsedQuestion } from "../../lib/types";
import { findQuestionsForSyllabusTopic } from "../../lib/syllabusQuestionIndex";
import { inferPaperStream, PaperStream } from "../../lib/paperStream";
import { cleanPreviousYears } from "../../lib/markdownPaperParser";
import { useApp } from "../../context/AppContext";
import { saveEphemeralPracticePaper } from "../../lib/storage";
import { HtmlExplanation } from "../HtmlExplanation";

interface SyllabusMatchingQuestionsModalProps {
  topic: SyllabusItem;
  papers: QuestionPaper[];
  allTopics?: SyllabusItem[];
  onClose: () => void;
  onNavigatePaper?: (paperId: string) => void;
}

function getQuestionPyqYear(q: {
  paperTitle: string;
  paperYear: string;
  previousYears?: string;
}): string | undefined {
  if (q.previousYears && q.previousYears.trim()) {
    return cleanPreviousYears(q.previousYears);
  }
  const title = (q.paperTitle || "").toLowerCase();
  const isMock = title.includes("mock") || title.includes("practice set");
  if (
    q.paperYear &&
    /^(19[89]\d|20[0-2]\d)$/.test(q.paperYear) &&
    q.paperYear !== "2026" &&
    !isMock
  ) {
    return cleanPreviousYears(q.paperYear);
  }
  return undefined;
}

function getAllDescendantTopicTitles(
  rootId: string,
  allTopics: SyllabusItem[],
): string[] {
  const titles: string[] = [];
  const queue = [rootId];
  const visited = new Set<string>([rootId]);

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    for (const item of allTopics) {
      if (item.parentId === currentId && !visited.has(item.id)) {
        visited.add(item.id);
        if (item.title && item.title.trim()) {
          titles.push(item.title.trim());
        }
        queue.push(item.id);
      }
    }
  }
  return titles;
}

export function SyllabusMatchingQuestionsModal({
  topic,
  papers,
  allTopics,
  onClose,
  onNavigatePaper,
}: SyllabusMatchingQuestionsModalProps) {
  const { handleStartExam } = useApp();

  // Selected option per question for interactive practice: question index -> selected option key ('A', 'B', etc.)
  const [selectedOptions, setSelectedOptions] = useState<
    Record<number, string>
  >({});
  const [revealedAnswers, setRevealedAnswers] = useState<Set<number>>(
    new Set(),
  );
  const PAGE_SIZE = 50;
  const [currentPage, setCurrentPage] = useState(1);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const [activeTab, setActiveTab] = useState<"prelims" | "mains">("prelims");
  const [mainsPyqs, setMainsPyqs] = useState<
    Array<{
      id: string;
      paperCode: string;
      optionalSubject: string | null;
      year: number | null;
      marks: number;
      wordLimit: number;
      syllabusTopic: string;
      questionText: string;
    }>
  >([]);
  const [isLoadingMains, setIsLoadingMains] = useState(false);

  useEffect(() => {
    setCurrentPage(1);
    setActiveTab("prelims");
  }, [topic.id]);

  useEffect(() => {
    let cancelled = false;
    async function loadMainsPyqs() {
      setIsLoadingMains(true);
      try {
        const res = await fetch(
          `/api/mains/pyqs/search?q=${encodeURIComponent(topic.title)}&limit=25`,
        );
        const data = await res.json();
        if (!cancelled && data.ok) {
          setMainsPyqs(data.questions || []);
        }
      } catch {
        if (!cancelled) setMainsPyqs([]);
      } finally {
        if (!cancelled) setIsLoadingMains(false);
      }
    }
    loadMainsPyqs();
    return () => {
      cancelled = true;
    };
  }, [topic.title]);

  // Close modal when Escape key is pressed
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  // Compute all child/descendant subtopics if this is a parent topic
  const childTitles = useMemo(() => {
    return allTopics ? getAllDescendantTopicTitles(topic.id, allTopics) : [];
  }, [topic.id, allTopics]);

  // Walk ancestor chain (from root paper heading down to active topic) to infer paper stream
  const topicFilterOptions = useMemo(() => {
    const chain: string[] = [topic.title];
    if (allTopics && topic.parentId) {
      const byId = new Map(allTopics.map((t) => [t.id, t]));
      let curParent = topic.parentId;
      let depth = 0;
      while (curParent && depth < 12) {
        const parentNode = byId.get(curParent);
        if (!parentNode) break;
        chain.unshift(parentNode.title);
        curParent = parentNode.parentId || "";
        depth++;
      }
    }
    const pathText = chain.join(" ");
    const lowerPath = pathText.toLowerCase();

    if (
      /\boptional\b|\bsociology\b|\bpsir\b|\banthropology\b|\bpublic administration\b/i.test(
        lowerPath,
      )
    ) {
      return { allowedStreams: ["Optional"] as PaperStream[] };
    }
    if (/\bessay\b/i.test(lowerPath)) {
      return {
        allowedStreams: ["Essay"] as PaperStream[],
        examType: "subjective" as const,
      };
    }
    if (/\bgujarati\b/i.test(lowerPath)) {
      return { allowedStreams: ["Gujarati"] as PaperStream[] };
    }
    if (
      /\benglish\b/i.test(lowerPath) &&
      /\bcompulsory\b|\bmains\b|\bpaper\b/i.test(lowerPath)
    ) {
      return { allowedStreams: ["English"] as PaperStream[] };
    }
    if (/\bcsat\b|\bpaper[\s-]*(ii|2)\b/i.test(lowerPath)) {
      return { allowedStreams: ["CSAT"] as PaperStream[] };
    }
    const isMainsPath = /\bmains\b/i.test(lowerPath);
    if (isMainsPath) {
      const inferred = inferPaperStream({
        category: "mains",
        examType: "subjective",
        title: pathText,
        subject: pathText,
      });
      return {
        allowedStreams: [inferred.paperStream] as PaperStream[],
        examType: "subjective" as const,
      };
    }
    if (/\bprelims\b/i.test(lowerPath)) {
      return { allowedStreams: ["GS"] as PaperStream[] };
    }
    return undefined;
  }, [topic, allTopics]);

  // Lazily compute indexed matching questions (aggregating child topics if parent)
  // Sort PYQs top to non-PYQs bottom, with newest PYQs first
  const matchingQuestions = useMemo(() => {
    const searchQueries =
      childTitles.length > 0 ? [topic.title, ...childTitles] : topic.title;
    const raw = findQuestionsForSyllabusTopic(
      searchQueries,
      papers,
      0,
      topicFilterOptions,
    );

    return [...raw].sort((a, b) => {
      const pyqA = getQuestionPyqYear(a);
      const pyqB = getQuestionPyqYear(b);
      const isPyqA = Boolean(pyqA);
      const isPyqB = Boolean(pyqB);

      // PYQs always at the top
      if (isPyqA && !isPyqB) return -1;
      if (!isPyqA && isPyqB) return 1;

      // When both are PYQs, sort by year descending (newest first)
      if (isPyqA && isPyqB) {
        const yearNumA = parseInt(pyqA!.replace(/\D+/g, "") || "0", 10);
        const yearNumB = parseInt(pyqB!.replace(/\D+/g, "") || "0", 10);
        if (yearNumA !== yearNumB) return yearNumB - yearNumA;
      }

      // Maintain relevance score order for ties
      return (b.relevanceScore || 0) - (a.relevanceScore || 0);
    });
  }, [topic.title, childTitles, papers, topicFilterOptions]);

  const totalPages = Math.max(
    1,
    Math.ceil(matchingQuestions.length / PAGE_SIZE),
  );
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const paginatedQuestions = useMemo(
    () => matchingQuestions.slice(pageStart, pageStart + PAGE_SIZE),
    [matchingQuestions, pageStart],
  );

  const handlePageChange = (nextPage: number) => {
    setCurrentPage(nextPage);
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSelectOption = (index: number, optionKey: string) => {
    // Record selection and automatically reveal answer & solution
    setSelectedOptions((prev) => ({ ...prev, [index]: optionKey }));
    setRevealedAnswers((prev) => new Set(prev).add(index));
  };

  const handleReattempt = (index: number) => {
    setSelectedOptions((prev) => {
      const next = { ...prev };
      delete next[index];
      return next;
    });
    setRevealedAnswers((prev) => {
      const next = new Set(prev);
      next.delete(index);
      return next;
    });
  };

  const toggleRevealAnswer = (index: number) => {
    setRevealedAnswers((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  // Launch a full dedicated exam practice session for these questions
  const handleStartPracticeSession = () => {
    if (matchingQuestions.length === 0) return;

    const paperId = `topic-practice-${topic.id}-${Date.now().toString(36)}`;
    const answerKey: Record<number, string> = {};
    const explanations: Record<number, string> = {};
    const parsedQuestions: ParsedQuestion[] = [];
    const markdownLines: string[] = [
      `# [Topic Practice] ${topic.title}`,
      `Subject: ${matchingQuestions[0]?.paperSubject || "General Studies"} | Mode: Targeted Topic Practice`,
      "",
      "---",
      "",
    ];

    matchingQuestions.forEach((q, idx) => {
      const qNo = idx + 1;
      if (q.correctAnswer) {
        answerKey[qNo] = q.correctAnswer;
      }
      if (q.explanation) {
        explanations[qNo] = q.explanation;
      }

      const pq: ParsedQuestion = {
        questionNo: qNo,
        text: q.text,
        options: q.options || {},
        answer: q.correctAnswer,
        explanation: q.explanation,
        topic: topic.title,
        previousYears: q.previousYears,
      };
      parsedQuestions.push(pq);

      markdownLines.push(`### Question ${qNo}`);
      if (q.previousYears) {
        markdownLines.push(`[Year: ${q.previousYears}]`);
      }
      markdownLines.push("");
      markdownLines.push(q.text);
      markdownLines.push("");
      if (q.options && Object.keys(q.options).length > 0) {
        Object.entries(q.options).forEach(([k, v]) => {
          markdownLines.push(`- (${k}) ${v}`);
        });
        markdownLines.push("");
      }
      if (q.correctAnswer) {
        markdownLines.push(`**Answer:** ${q.correctAnswer}`);
      }
      if (q.explanation) {
        markdownLines.push(`**Explanation:** ${q.explanation}`);
      }
      markdownLines.push("");
      markdownLines.push("---");
      markdownLines.push("");
    });

    const timeMinutes = Math.max(5, Math.ceil(matchingQuestions.length * 1.5));
    const topicPracticePaper: QuestionPaper = {
      id: paperId,
      label: `[Topic] ${topic.title}`,
      title: `Targeted Practice • ${topic.title}`,
      year: new Date().getFullYear().toString(),
      category: "prelims",
      examType: "objective",
      subject: matchingQuestions[0]?.paperSubject || "General Studies",
      totalQuestions: matchingQuestions.length,
      totalMarks: Math.round(matchingQuestions.length * 2.0 * 10) / 10,
      timeMinutes,
      correctMarks: 2.0,
      incorrectMarks: 0.667,
      qpUrl: `local://${paperId}`,
      answerKey,
      explanations,
      parsedQuestions,
      markdownContent: markdownLines.join("\n"),
      isCustom: true,
    };

    saveEphemeralPracticePaper(topicPracticePaper);
    onClose();
    handleStartExam(topicPracticePaper, "practice");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4 md:p-6 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
    >
      <div
        className="w-full max-w-4xl lg:max-w-5xl h-full sm:h-auto sm:max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-none sm:rounded-2xl shadow-2xl border-0 sm:border border-slate-200 dark:border-slate-800 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-3 sm:px-6 sm:py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/90 shrink-0 gap-2 sm:gap-3">
          <div className="space-y-0.5 sm:space-y-1 min-w-0 flex-1">
            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-md font-bold text-[9px] sm:text-[10px] uppercase tracking-wider bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                <BookOpen className="h-3 w-3" />
                Syllabus Topic
              </span>
              <span className="text-[11px] sm:text-xs text-slate-500 font-mono">
                {matchingQuestions.length} Qs
                {childTitles.length > 0
                  ? ` (${childTitles.length} subtopics)`
                  : ""}
              </span>
            </div>
            <h3
              className="text-sm sm:text-base md:text-lg font-bold text-slate-900 dark:text-white truncate"
              title={topic.title}
            >
              {topic.title}
            </h3>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {matchingQuestions.length > 0 && (
              <button
                type="button"
                onClick={handleStartPracticeSession}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer"
                title={`Launch dedicated practice mode for these ${matchingQuestions.length} questions`}
              >
                <Play className="h-3.5 w-3.5 fill-white" />
                <span>Practice ({matchingQuestions.length} Qs)</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Close modal"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Prelims / Mains PYQ Tab Switcher */}
        <div className="flex items-center gap-2 px-3 sm:px-6 py-2 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab("prelims")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              activeTab === "prelims"
                ? "bg-indigo-600 text-white"
                : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            Prelims Questions ({matchingQuestions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("mains")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              activeTab === "mains"
                ? "bg-indigo-600 text-white"
                : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            <PenLine className="h-3.5 w-3.5" />
            <span>Mains PYQs ({isLoadingMains ? "…" : mainsPyqs.length})</span>
          </button>
        </div>

        {/* Content Body */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto p-3 sm:p-5 md:p-6 space-y-3 sm:space-y-4"
        >
          {activeTab === "mains" ? (
            isLoadingMains ? (
              <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                <span>Searching Mains PYQs…</span>
              </div>
            ) : mainsPyqs.length === 0 ? (
              <div className="py-12 text-center space-y-2 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/50 dark:bg-slate-900/30">
                <Layers className="h-8 w-8 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  No matching Mains PYQs found
                </p>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Try opening the Mains PYQ Generator to browse by official
                  syllabus topic.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {mainsPyqs.map((mq, idx) => (
                  <div
                    key={mq.id}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">
                          Q{idx + 1}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-mono font-bold text-slate-700 dark:text-slate-300">
                          {mq.paperCode}
                          {mq.optionalSubject ? ` (${mq.optionalSubject})` : ""}
                        </span>
                        {mq.year && (
                          <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-[11px] font-mono font-bold text-indigo-700 dark:text-indigo-300">
                            UPSC {mq.year}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                          {mq.marks}M · {mq.wordLimit}W
                        </span>
                      </div>
                      <Link
                        href={`/mains?q=${encodeURIComponent(mq.questionText)}&paper=${encodeURIComponent(mq.paperCode)}&marks=${mq.marks}`}
                        onClick={onClose}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold transition-colors"
                      >
                        <PenLine className="h-3 w-3" />
                        <span>Practice in Mains Desk</span>
                      </Link>
                    </div>
                    <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                      {mq.questionText}
                    </p>
                  </div>
                ))}
              </div>
            )
          ) : matchingQuestions.length === 0 ? (
            <div className="py-12 text-center space-y-2 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/50 dark:bg-slate-900/30">
              <Layers className="h-8 w-8 text-slate-400 mx-auto" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No matching questions found in current papers
              </p>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Upload mock papers or PYQs covering &ldquo;{topic.title}&rdquo;
                to practice topic-targeted questions here.
              </p>
            </div>
          ) : (
            paginatedQuestions.map((q, localIdx) => {
              const idx = pageStart + localIdx;
              const isAnswerRevealed = revealedAnswers.has(idx);
              const userSelected = selectedOptions[idx];
              const hasAttempted = Boolean(userSelected);
              const isUserCorrect =
                hasAttempted &&
                q.correctAnswer &&
                userSelected.trim().toUpperCase() ===
                  q.correctAnswer.trim().toUpperCase();

              // Resolve PYQ year label: either explicit q.previousYears or official paper year (1979-2025)
              const pyqYears = getQuestionPyqYear(q);

              const optionKeys = Object.keys(q.options || {}).sort();

              return (
                <div
                  key={`${q.paperId}-${q.questionNo}-${idx}`}
                  className="rounded-xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 hover:border-indigo-200 dark:hover:border-indigo-800 transition-all p-3 sm:p-4 space-y-2.5 sm:space-y-3 shadow-2xs"
                >
                  {/* Top Metadata */}
                  <div className="flex items-center justify-between gap-1.5 sm:gap-2 text-xs">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-wrap">
                      {/* Practice sequence index: #1, #2, etc. */}
                      <span className="font-bold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-0.5 rounded-md font-mono text-[10px] sm:text-[11px] shrink-0">
                        #{idx + 1}
                      </span>

                      {/* Prominent PYQ Badge */}
                      {pyqYears && (
                        <span className="inline-flex items-center gap-1 font-mono font-bold text-[9px] sm:text-[10px] text-amber-900 dark:text-amber-200 bg-amber-100/90 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-700 px-1.5 sm:px-2 py-0.5 rounded-md shadow-2xs shrink-0">
                          PYQ {pyqYears}
                        </span>
                      )}

                      {/* Paper source & Paper Question Number */}
                      <div
                        className="flex items-center gap-1 text-[11px] sm:text-xs truncate max-w-[160px] sm:max-w-[420px]"
                        title={`${q.paperTitle} (Question ${q.questionNo})`}
                      >
                        <span className="font-semibold text-indigo-700 dark:text-indigo-400 truncate">
                          {q.paperTitle}
                        </span>
                        <span className="text-[10px] sm:text-[11px] font-mono text-slate-400 dark:text-slate-500 shrink-0">
                          (Q{q.questionNo})
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                      {hasAttempted && (
                        <span
                          className={`inline-flex items-center gap-1 text-[9px] sm:text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded-md border ${
                            isUserCorrect
                              ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300"
                              : "bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-300"
                          }`}
                        >
                          {isUserCorrect ? (
                            <>
                              <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                              <span>Correct (+2)</span>
                            </>
                          ) : (
                            <>
                              <XCircle className="h-3 w-3 text-rose-600" />
                              <span>Incorrect (-0.67)</span>
                            </>
                          )}
                        </span>
                      )}

                      {onNavigatePaper && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onNavigatePaper(q.paperId);
                          }}
                          className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-indigo-600 transition-colors cursor-pointer"
                          title="View full paper in Papers vault"
                        >
                          <span>Open Paper</span>
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Question Stem */}
                  <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 font-medium leading-relaxed whitespace-pre-wrap">
                    {q.text}
                  </p>

                  {/* Options (Interactive Practice: Click to Answer!) */}
                  {optionKeys.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-2 pt-0.5 sm:pt-1">
                      {optionKeys.map((key) => {
                        const isSelected = userSelected === key;
                        const isCorrectOption =
                          q.correctAnswer &&
                          q.correctAnswer.trim().toUpperCase() ===
                            key.toUpperCase();

                        let optionStyle =
                          "bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-300 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30";

                        if (hasAttempted) {
                          if (isSelected) {
                            if (isCorrectOption) {
                              optionStyle =
                                "bg-emerald-600 border-emerald-600 text-white font-bold ring-2 ring-emerald-300";
                            } else {
                              optionStyle =
                                "bg-rose-600 border-rose-600 text-white font-bold ring-2 ring-rose-300";
                            }
                          } else if (isCorrectOption) {
                            optionStyle =
                              "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-400 text-emerald-900 dark:text-emerald-200 font-bold";
                          }
                        } else if (isAnswerRevealed && isCorrectOption) {
                          optionStyle =
                            "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 text-emerald-900 dark:text-emerald-200 font-semibold";
                        }

                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => handleSelectOption(idx, key)}
                            className={`flex items-start gap-2 p-2 sm:p-2.5 rounded-lg sm:rounded-xl border text-xs text-left transition-all cursor-pointer ${optionStyle}`}
                          >
                            <span
                              className={`font-bold font-mono uppercase shrink-0 px-1.5 py-0.5 rounded text-[10px] sm:text-xs ${
                                isSelected
                                  ? "bg-white/20 text-white"
                                  : "text-slate-500 bg-slate-200/60 dark:bg-slate-700"
                              }`}
                            >
                              ({key})
                            </span>
                            <span className="leading-snug flex-1">
                              {q.options[key]}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Actions Bar: Re-attempt & Reveal Answer */}
                  <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => toggleRevealAnswer(idx)}
                      className="cursor-pointer inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 transition-colors"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>
                        {isAnswerRevealed
                          ? "Hide Solution"
                          : "Reveal Answer & Notes"}
                      </span>
                    </button>

                    {hasAttempted && (
                      <button
                        type="button"
                        onClick={() => handleReattempt(idx)}
                        className="cursor-pointer inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-slate-500 hover:text-indigo-600 transition-colors"
                        title="Reset your answer to re-attempt this question"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Re-attempt</span>
                      </button>
                    )}
                  </div>

                  {/* Solution & Explanation Disclosure */}
                  {isAnswerRevealed && (
                    <div className="p-3 sm:p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-800/60 space-y-2 text-xs animate-in fade-in duration-150">
                      <div className="font-bold text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5 text-xs sm:text-sm">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>
                          Official Answer: ({q.correctAnswer || "Not specified"}
                          )
                        </span>
                      </div>
                      {q.explanation && (
                        <div className="pt-1 border-t border-emerald-200/50 dark:border-emerald-800/40">
                          <HtmlExplanation
                            text={q.explanation}
                            className="text-slate-700 dark:text-slate-300 text-xs sm:text-[13px] leading-relaxed"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-2.5 sm:p-3.5 sm:px-6 border-t border-slate-100 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/90 flex flex-wrap items-center justify-between text-xs text-slate-500 shrink-0 gap-2 sm:gap-3">
          {matchingQuestions.length > PAGE_SIZE ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => handlePageChange(safePage - 1)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-default"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Prev</span>
              </button>
              <span className="font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300 px-1.5">
                {pageStart + 1}–
                {Math.min(pageStart + PAGE_SIZE, matchingQuestions.length)} of{" "}
                {matchingQuestions.length}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => handlePageChange(safePage + 1)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-default"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <span className="hidden md:inline">
              Targeted practice powered by syllabus inverted indexing.
            </span>
          )}
          <div className="flex items-center gap-2 w-full md:w-auto justify-between md:justify-end ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer text-xs"
            >
              Close
            </button>
            {matchingQuestions.length > 0 && (
              <button
                type="button"
                onClick={handleStartPracticeSession}
                className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-1.5 rounded-lg font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors shadow-xs cursor-pointer text-xs"
              >
                <Play className="h-3.5 w-3.5 fill-white shrink-0" />
                <span className="hidden sm:inline">
                  Practice in Exam Simulator ({matchingQuestions.length} Qs)
                </span>
                <span className="sm:hidden">
                  Practice Simulator ({matchingQuestions.length} Qs)
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
