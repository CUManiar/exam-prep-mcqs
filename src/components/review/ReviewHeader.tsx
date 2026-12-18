"use client";

import { useState, useRef, useEffect } from "react";
import { Attempt, QuestionPaper } from "../../lib/types";
import { formatDateTime } from "../../lib/defaults";
import {
  ArrowLeft,
  Columns,
  BookOpen,
  Download,
  ChevronDown,
  FileText,
  Printer,
  Copy,
  RotateCcw,
  Trash2,
  AlertTriangle,
  Bookmark,
  Check,
  Sparkles,
  Target,
  RefreshCw,
  UploadCloud,
} from "lucide-react";
import { getAttempts, saveAttempt } from "../../lib/storage";
import {
  exportAttemptAsPrintPDF,
  exportMistakesAsPrintPDF,
  exportAttemptWithQuestionPaperAsPrintPDF,
  exportAttemptAsMarkdown,
  exportAttemptAsJSON,
  copyAttemptSummaryToClipboard,
} from "../../lib/exportUtils";

interface ReviewHeaderProps {
  filterControl: React.ReactNode;
  attempt: Attempt;
  displayPaperTitle: string;
  matchedPaper?: QuestionPaper;
  paperDeleted: boolean;
  canPreviewPaper: boolean;
  showPaperSplit: boolean;
  onTogglePaperSplit: () => void;
  onBack: () => void;
  onDelete: (id: string) => void;
  onReattempt?: () => void;
  onOpenBatchEvaluation?: () => void;
  onOpenMistakeReTest?: () => void;
  mistakeCount?: number;
  onOpenSolutionModal?: () => void;
  onOpenSubmissionModal?: () => void;
  onUploadSubmission?: (files: FileList) => Promise<void> | void;
  isUploadingSubmission?: boolean;
  effectiveMaxScore: number;
  onRefresh?: () => Promise<void> | void;
  isRefreshing?: boolean;
}

export function ReviewHeader({
  filterControl,
  attempt,
  displayPaperTitle,
  matchedPaper,
  paperDeleted,
  canPreviewPaper,
  showPaperSplit,
  onTogglePaperSplit,
  onBack,
  onDelete,
  onReattempt,
  onOpenBatchEvaluation,
  onOpenMistakeReTest,
  mistakeCount = 0,
  onOpenSolutionModal,
  onOpenSubmissionModal,
  onUploadSubmission,
  isUploadingSubmission = false,
  effectiveMaxScore,
  onRefresh,
  isRefreshing = false,
}: ReviewHeaderProps) {
  const [expanded, setExpanded] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [copiedToast, setCopiedToast] = useState(false);
  const [isExportingPacket, setIsExportingPacket] = useState(false);
  const exportContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showExportMenu && !expanded) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (!showExportMenu) setExpanded(false);
        setShowExportMenu(false);
      }
    };

    const handleClickOutside = (e: MouseEvent) => {
      if (
        exportContainerRef.current &&
        !exportContainerRef.current.contains(e.target as Node)
      ) {
        setShowExportMenu(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [showExportMenu, expanded]);

  const handleCopySummary = async () => {
    const success = await copyAttemptSummaryToClipboard(attempt);
    if (success) {
      setCopiedToast(true);
      setTimeout(() => setCopiedToast(false), 2500);
    }
  };

  const handlePrint = () => {
    exportAttemptAsPrintPDF(
      attempt,
      matchedPaper?.explanations,
      displayPaperTitle,
      effectiveMaxScore,
    );
  };

  const handlePrintMistakesOnly = () => {
    exportMistakesAsPrintPDF(
      attempt,
      matchedPaper?.explanations,
      `Mistakes & Review: ${displayPaperTitle}`,
      effectiveMaxScore,
    );
  };

  const handlePrintQuestionPaperAndSummary = async () => {
    if (!matchedPaper) return;
    setIsExportingPacket(true);
    try {
      await exportAttemptWithQuestionPaperAsPrintPDF(
        attempt,
        matchedPaper,
        matchedPaper.explanations,
        displayPaperTitle,
        effectiveMaxScore,
      );
    } finally {
      setIsExportingPacket(false);
    }
  };

  return (
    <header className="screen-only flex flex-col xl:flex-row xl:items-center xl:justify-between gap-2 xl:gap-4 shrink-0 border-b border-slate-200/90 bg-white/90 backdrop-blur-md px-3 sm:px-6 py-2.5 sm:py-3 sticky top-0 z-30 shadow-2xs">
      {/* Title & Metadata */}
      <div className="grid min-w-0 xl:flex-1 grid-cols-[minmax(0,1fr)_auto_auto] xl:flex xl:items-center items-center gap-2 sm:gap-3">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <button
            onClick={onBack}
            aria-label="Go back"
            title="Return to tests history"
            className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors shadow-2xs cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 sm:gap-2 text-[10px] sm:text-[11px] text-slate-500 flex-wrap">
              <span className="font-semibold text-slate-700 uppercase tracking-wider text-[9px] sm:text-[10px] bg-slate-100 px-1.5 py-0.2 rounded-md">
                {attempt.mode === "mock" ? "Timed Mock" : "Practice"}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                •
              </span>
              <span>{formatDateTime(attempt.startedAt)}</span>
            </div>
            <h1 className="text-sm sm:text-base lg:text-lg font-bold text-slate-900 tracking-tight truncate leading-tight mt-0.5">
              {displayPaperTitle}
            </h1>
            {attempt.paperId.startsWith("retest-ca-") ? (
              <div className="mt-1 flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                  <Sparkles className="h-3 w-3" />
                  AI Generated · Not stored in DB
                </span>
                <SaveLocalAiAttemptButton attempt={attempt} />
              </div>
            ) : (
              paperDeleted && (
                <span
                  className="mt-0.5 inline-flex items-center gap-1.5 text-[10px] font-semibold text-amber-700"
                  title="Original paper record was modified or removed, but local results are fully preserved."
                >
                  <AlertTriangle className="h-3 w-3" />
                  Original paper detached
                </span>
              )
            )}
          </div>
        </div>
        <div className="xl:hidden">{filterControl}</div>
        <button
          type="button"
          className="xl:hidden justify-self-end min-h-10 px-3 text-sm font-semibold rounded-xl bg-slate-100 text-slate-800"
          aria-expanded={expanded}
          aria-controls="review-actions"
          onClick={() => {
            setExpanded(!expanded);
            setShowExportMenu(false);
          }}
        >
          {expanded ? "Close" : "Actions"}
        </button>
      </div>
      <div
        id="review-actions"
        className={`${expanded ? "flex" : "hidden"} xl:flex shrink-0 items-center justify-end gap-2 flex-wrap w-full xl:w-auto max-xl:max-h-[40dvh] max-xl:overflow-auto`}
        onClick={(event) => {
          if (
            (event.target as Element).closest("button") &&
            !exportContainerRef.current?.contains(event.target as Node)
          )
            setExpanded(false);
        }}
      >
        <div className="hidden xl:contents">{filterControl}</div>
        {/* Sync / Refresh button */}
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-all cursor-pointer shadow-2xs shrink-0 disabled:opacity-60"
            title="Sync latest attempt & paper data"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin text-indigo-600" : ""}`}
            />
            <span className="hidden md:inline">
              {isRefreshing ? "Syncing..." : "Sync"}
            </span>
          </button>
        )}

        {/* Paper split toggle (desktop & tablet) */}
        {canPreviewPaper && (
          <button
            onClick={onTogglePaperSplit}
            className={`flex items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer shadow-2xs shrink-0 ${
              showPaperSplit
                ? "border-slate-900 bg-slate-900 text-white"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900"
            }`}
            title="Toggle original Question Paper preview"
          >
            <Columns className="h-3.5 w-3.5" />
            <span>{showPaperSplit ? "Hide paper" : "View paper"}</span>
          </button>
        )}

        {/* Model Solution PDF modal trigger */}
        {matchedPaper?.exsUrl && onOpenSolutionModal && (
          <button
            onClick={onOpenSolutionModal}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors shadow-2xs cursor-pointer shrink-0"
          >
            <BookOpen className="h-3.5 w-3.5 text-indigo-600" />
            <span>Solution Key</span>
          </button>
        )}

        {/* Scanned booklet modal trigger */}
        {attempt.userSubmissionPdfUrl && onOpenSubmissionModal && (
          <button
            onClick={onOpenSubmissionModal}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors shadow-2xs cursor-pointer shrink-0"
          >
            <FileText className="h-3.5 w-3.5 text-violet-600" />
            <span>Answer Copy</span>
          </button>
        )}

        {/* Attach / Replace Subjective Answer Booklet PDF or Photos */}
        {(attempt.examType === "subjective" || attempt.category === "mains") &&
          onUploadSubmission && (
            <label
              className={`flex items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-colors shadow-2xs cursor-pointer shrink-0 ${
                isUploadingSubmission
                  ? "opacity-60 pointer-events-none border-violet-200 bg-violet-50 text-violet-700"
                  : attempt.userSubmissionPdfUrl
                    ? "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    : "border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100"
              }`}
              title="Upload or replace handwritten answer booklet (PDF or page images)"
            >
              <UploadCloud className="h-3.5 w-3.5 text-violet-600" />
              <span>
                {isUploadingSubmission
                  ? "Uploading..."
                  : attempt.userSubmissionPdfUrl
                    ? "Replace PDF"
                    : "Attach Answer PDF"}
              </span>
              <input
                type="file"
                accept="application/pdf,image/*"
                multiple
                disabled={isUploadingSubmission}
                onChange={(e) => {
                  const files = e.target.files;
                  if (files && files.length > 0) {
                    void onUploadSubmission(files);
                  }
                  e.target.value = "";
                }}
                className="hidden"
              />
            </label>
          )}

        {/* Batch AI Evaluation button */}
        {onOpenBatchEvaluation && (
          <button
            onClick={onOpenBatchEvaluation}
            className="flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white hover:bg-indigo-50 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-indigo-700 transition-all cursor-pointer shadow-2xs shrink-0"
            title="Batch evaluate questions and audit scratchpad calculations with AI"
          >
            <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
            <span>AI Audit</span>
          </button>
        )}

        {/* Re-Test Mistakes button */}
        {onOpenMistakeReTest && mistakeCount > 0 && (
          <button
            onClick={onOpenMistakeReTest}
            className="flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/80 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-600 hover:text-white transition-all cursor-pointer shadow-2xs shrink-0"
            title={`Launch targeted practice session for the ${mistakeCount} questions missed in this attempt`}
          >
            <Target className="h-3.5 w-3.5 text-rose-600" />
            <span>Re-Test Mistakes ({mistakeCount})</span>
          </button>
        )}

        {/* Re-attempt test button */}
        {onReattempt && (
          <button
            onClick={onReattempt}
            className="flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/80 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-600 hover:text-white transition-all cursor-pointer shadow-2xs shrink-0"
            title="Start a fresh attempt for this paper"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Re-attempt</span>
          </button>
        )}

        {/* Export dropdown */}
        <div className="relative shrink-0" ref={exportContainerRef}>
          <button
            onClick={() => setShowExportMenu((prev) => !prev)}
            className="flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-white transition-all cursor-pointer shadow-xs"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export</span>
            <ChevronDown
              className={`h-3 w-3 transition-transform ${showExportMenu ? "rotate-180" : ""}`}
            />
          </button>

          {showExportMenu && (
            <>
              <div
                className="hidden xl:block fixed inset-0 z-40"
                onClick={() => setShowExportMenu(false)}
              />
              <div className="static xl:absolute right-0 top-full mt-2 z-50 min-w-[260px] w-max max-w-[min(20rem,85vw)] rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xl space-y-0.5 animate-in fade-in zoom-in-95">
                {matchedPaper && canPreviewPaper && (
                  <button
                    onClick={() => {
                      void handlePrintQuestionPaperAndSummary();
                      setShowExportMenu(false);
                    }}
                    disabled={isExportingPacket}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap disabled:cursor-wait disabled:opacity-60"
                  >
                    <FileText className="h-4 w-4 text-slate-500 shrink-0" />
                    <span>
                      {isExportingPacket
                        ? "Preparing complete packet..."
                        : "Question paper & summary (PDF)"}
                    </span>
                  </button>
                )}

                <button
                  onClick={() => {
                    handlePrint();
                    setShowExportMenu(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Printer className="h-4 w-4 text-slate-500 shrink-0" />
                  <span>Download assessment summary (PDF)</span>
                </button>

                <button
                  onClick={() => {
                    handlePrintMistakesOnly();
                    setShowExportMenu(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Target className="h-4 w-4 text-rose-600 shrink-0" />
                  <span>Mistakes &amp; flagged questions only (PDF)</span>
                </button>

                <button
                  onClick={() => {
                    void handleCopySummary();
                    setShowExportMenu(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Copy className="h-4 w-4 text-slate-500 shrink-0" />
                  <span>Copy assessment summary (Markdown)</span>
                </button>

                <button
                  onClick={() => {
                    exportAttemptAsMarkdown(attempt);
                    setShowExportMenu(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileText className="h-4 w-4 text-slate-500 shrink-0" />
                  <span>Download report (Markdown)</span>
                </button>

                <button
                  onClick={() => {
                    exportAttemptAsJSON(attempt);
                    setShowExportMenu(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-4 w-4 text-slate-500 shrink-0" />
                  <span>Download raw attempt (JSON)</span>
                </button>
              </div>
            </>
          )}
        </div>

        {/* Delete attempt */}
        <button
          onClick={() => onDelete(attempt.id)}
          className="flex shrink-0 items-center justify-center h-8 w-8 rounded-xl border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer shadow-2xs mr-1 sm:mr-2"
          title="Delete this evaluation attempt"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {copiedToast && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-2xl animate-in fade-in slide-in-from-bottom-2">
          <Check className="h-4 w-4 text-emerald-400" />
          Assessment summary copied to clipboard!
        </div>
      )}
    </header>
  );
}

function SaveLocalAiAttemptButton({ attempt }: { attempt: Attempt }) {
  const [savedLocally, setSavedLocally] = useState<boolean>(() =>
    getAttempts().some((a) => a.id === attempt.id),
  );

  if (savedLocally) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
        <Check className="h-3 w-3" />
        Saved Locally
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        saveAttempt(attempt);
        setSavedLocally(true);
      }}
      className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700 transition-colors cursor-pointer"
      title="Save this AI-generated attempt in your browser only (not stored in DB)"
    >
      <Bookmark className="h-3 w-3" />
      Save Locally (AI Generated)
    </button>
  );
}
