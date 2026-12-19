"use client";
import { SubjectiveAssessment } from "../../lib/types";
import { Sparkles } from "lucide-react";

interface SubjectiveAssessmentWidgetProps {
  value?: SubjectiveAssessment;
  isAnswered: boolean;
  isSubjective?: boolean;
  partialMarks?: number;
  maxPartialMarks: number;
  explicitMaxMarks?: number;
  penaltyMarks?: number;
  onChange: (assessment: SubjectiveAssessment) => void;
  onPartialMarksChange: (marks: number) => void;
  compact?: boolean;
}

export function SubjectiveAssessmentWidget({
  value,
  isAnswered,
  isSubjective = false,
  partialMarks,
  maxPartialMarks,
  explicitMaxMarks,
  penaltyMarks,
  onChange,
  onPartialMarksChange,
  compact = false,
}: SubjectiveAssessmentWidgetProps) {
  const hasExplicitMax = !isSubjective || explicitMaxMarks !== undefined;
  const effectiveMax = explicitMaxMarks ?? maxPartialMarks;
  const currentPartialMarks =
    partialMarks !== undefined
      ? partialMarks
      : value === "needs-work" && isSubjective
        ? 0
        : effectiveMax * 0.5;

  const options = [
    {
      value: "strong" as const,
      label: isSubjective ? "Strong" : "Exact / Strong",
      points: hasExplicitMax
        ? `+${effectiveMax.toFixed(2)} pts`
        : value === "strong" && partialMarks !== undefined && partialMarks > 0
          ? `+${partialMarks.toFixed(2)} pts`
          : "Set paper max",
      description: hasExplicitMax
        ? "Full marks awarded"
        : "Set per-Q marks in Papers",
      active: "border-emerald-600 bg-emerald-600 text-white shadow-xs",
      idle: "border-emerald-200 text-emerald-800 hover:bg-emerald-50",
    },
    {
      value: "partial" as const,
      label: "Partial",
      points: `+${currentPartialMarks.toFixed(2)} pts`,
      description: "Partial marks / Custom",
      active: "border-amber-500 bg-amber-500 text-white shadow-xs",
      idle: "border-amber-200 text-amber-800 hover:bg-amber-50",
    },
    {
      value: "needs-work" as const,
      label: "Needs Work",
      points: isSubjective
        ? `+${(value === "needs-work" && partialMarks !== undefined ? partialMarks : 0).toFixed(2)} pts`
        : penaltyMarks
          ? `-${penaltyMarks.toFixed(2)} pts`
          : "0.00 pts",
      description: isSubjective
        ? "Low score / Custom marks"
        : penaltyMarks
          ? "Penalty applied"
          : "0 marks",
      active: "border-rose-600 bg-rose-600 text-white shadow-xs",
      idle: "border-rose-200 text-rose-800 hover:bg-rose-50",
    },
    {
      value: "no-attempt" as const,
      label: "No attempt",
      points: "0.00 pts",
      description: "Skipped response",
      active: "border-slate-600 bg-slate-600 text-white shadow-xs",
      idle: "border-slate-200 text-slate-700 hover:bg-slate-50",
    },
  ];

  const showCustomMarksEditor =
    value === "partial" || (isSubjective && value === "needs-work");

  return (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 sm:p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <div>
          <p className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
            Self-Assessment / Response Evaluation
          </p>
          <p className="text-[11px] text-indigo-900/70">
            {isSubjective
              ? "Assessment tag is qualitative feedback; entered marks count toward your score:"
              : "Compare candidate response with model solution and grade:"}
          </p>
        </div>
        {value && (
          <span className="text-[10px] font-bold text-indigo-800 bg-white px-2 py-0.5 rounded-full border border-indigo-200 shadow-2xs">
            Assessed:{" "}
            {value === "strong"
              ? isSubjective
                ? "Strong"
                : "Exact Match"
              : value === "partial"
                ? "Partial"
                : value === "needs-work"
                  ? "Needs Work"
                  : "No Attempt"}
          </span>
        )}
      </div>

      <div
        className={`grid gap-2 ${
          compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4"
        }`}
      >
        {options.map((option) => {
          const isSelected = value === option.value;
          const disabled =
            !isSubjective && !isAnswered && option.value !== "no-attempt";
          return (
            <button
              key={option.value}
              type="button"
              disabled={disabled}
              onClick={(e) => {
                e.stopPropagation();
                onChange(option.value);
              }}
              className={`rounded-lg border px-2.5 py-2 text-left transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
                isSelected ? option.active : `bg-white ${option.idle}`
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-bold leading-tight">
                  {option.label}
                </span>
                <span
                  className={`text-[10px] font-mono font-bold shrink-0 ${
                    isSelected ? "text-white" : "text-slate-600"
                  }`}
                >
                  {option.points}
                </span>
              </div>
              <span
                className={`mt-0.5 block text-[10px] leading-tight ${
                  isSelected ? "text-white/85" : "text-slate-500"
                }`}
              >
                {option.description}
              </span>
            </button>
          );
        })}
      </div>

      {/* Custom Marks Editor (Partial, or Needs Work on Subjective) */}
      {showCustomMarksEditor && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="rounded-lg border border-amber-300 bg-amber-50/90 p-2 sm:p-2.5 flex items-center justify-between gap-2 shadow-2xs animate-in fade-in slide-in-from-top-1"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0" />
            <span className="text-xs font-semibold text-amber-950 truncate">
              {value === "needs-work"
                ? "Adjust Awarded Marks:"
                : "Adjust Partial Score:"}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="font-bold text-amber-900 text-xs">+</span>
            <input
              type="number"
              min={0}
              max={hasExplicitMax ? effectiveMax : undefined}
              step="0.25"
              value={currentPartialMarks}
              onChange={(event) => {
                event.stopPropagation();
                const raw = Math.max(0, Number(event.target.value) || 0);
                onPartialMarksChange(
                  hasExplicitMax ? Math.min(effectiveMax, raw) : raw,
                );
              }}
              className="w-16 rounded-md border border-amber-300 bg-white px-1.5 py-0.5 text-center font-mono text-xs font-bold text-amber-950 shadow-2xs focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
            />
            <span className="text-[11px] font-mono font-semibold text-amber-900">
              {hasExplicitMax ? `/ ${effectiveMax.toFixed(2)} pts` : "pts"}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
