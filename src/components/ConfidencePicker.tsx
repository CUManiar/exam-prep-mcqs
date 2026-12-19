import type { ConfidenceLevel } from "../lib/types";

const choices = [
  ["sure", "🎯", "Sure"],
  ["50-50", "⚖️", "50/50"],
  ["elimination", "✂️", "Elimination"],
  ["guess", "🎲", "Guess"],
] as const;

export function ConfidencePicker({
  value,
  onSelect,
}: {
  value?: ConfidenceLevel;
  onSelect: (level: ConfidenceLevel) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Answer confidence"
      className="grid grid-cols-[1fr_1fr_1.35fr_1fr] gap-1.5"
    >
      {choices.map(([id, icon, label]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onSelect(id)}
          className={`flex min-h-12 flex-col items-center justify-center rounded-xl border py-1 text-[11px] font-semibold sm:text-xs transition-colors ${
            value === id
              ? "border-indigo-600 bg-indigo-600 text-white ring-2 ring-indigo-300"
              : "border-slate-200 bg-white text-slate-700 hover:border-indigo-400"
          }`}
        >
          <span aria-hidden="true" className="text-base leading-5">
            {icon}
          </span>
          {label}
        </button>
      ))}
    </div>
  );
}
