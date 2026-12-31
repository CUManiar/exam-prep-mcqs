import type { ReactNode } from "react";
import { Lightbulb } from "lucide-react";

interface SolutionPanelProps {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  compact?: boolean;
}

export function SolutionPanel({
  title,
  action,
  children,
  compact,
}: SolutionPanelProps) {
  return (
    <section
      data-solution-panel=""
      aria-label={title}
      className={`rounded-xl border border-violet-200 bg-violet-50 text-slate-900 [overflow-wrap:anywhere] ${compact ? "space-y-1.5 p-3" : "space-y-2.5 p-3 sm:p-4"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          className={`flex items-center gap-1.5 font-bold uppercase tracking-wider text-violet-900 ${compact ? "text-[11px]" : "text-[13px]"}`}
        >
          <Lightbulb
            size={compact ? 14 : 16}
            className="shrink-0"
            aria-hidden="true"
          />
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}
