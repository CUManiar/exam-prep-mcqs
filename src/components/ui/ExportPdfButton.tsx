"use client";

import { FileText } from "lucide-react";
import type { Attempt, QuestionPaper } from "../../lib/types";

interface ExportPdfButtonProps {
  attempt: Attempt;
  paper?: QuestionPaper;
  label?: string;
  compact?: boolean;
  className?: string;
}

/**
 * Shared PDF export button for attempted assessments.
 * Dynamically imports exportUtils/jsPDF only on click so list views stay light.
 */
export function ExportPdfButton({
  attempt,
  paper,
  label,
  compact = false,
  className = "",
}: ExportPdfButtonProps) {
  const displayLabel = label || attempt.paperLabel;

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    void import("../../lib/exportUtils").then(({ exportAttemptAsPrintPDF }) =>
      exportAttemptAsPrintPDF(
        attempt,
        paper?.explanations,
        displayLabel,
        attempt.maxScore,
        "",
        {
          parsedQuestions: paper?.parsedQuestions,
          answerKey: paper?.answerKey,
        },
      ),
    );
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      className={
        compact
          ? `cursor-pointer p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 hover:border-indigo-200 transition-colors ${className}`
          : `cursor-pointer inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-indigo-50 hover:border-indigo-200 text-slate-600 hover:text-indigo-700 text-xs font-medium transition-colors ${className}`
      }
      title="Export full report PDF (analytics, overall feedback, Q&A, solutions)"
      aria-label={`Export ${displayLabel} report PDF`}
    >
      <FileText className={compact ? "h-4 w-4" : "h-3 w-3"} />
      {!compact && <span>PDF</span>}
    </button>
  );
}
