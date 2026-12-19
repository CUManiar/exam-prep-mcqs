import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export const field =
  "w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 shadow-sm min-h-10 focus:outline-none focus:ring-2 focus:ring-indigo-400";
export function StudyPanel({
  icon: Icon,
  title,
  description,
  action,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="surface-card overflow-hidden min-w-0 text-slate-800">
      <header className="flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 border-b border-slate-100 px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-indigo-100 text-indigo-700">
            <Icon size={18} />
          </span>
          <div>
            <h3 className="text-sm font-bold text-slate-900">{title}</h3>
            <p className="mt-0.5 text-xs text-slate-500">{description}</p>
          </div>
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}
export function Switcher({
  values,
  value,
  onChange,
  label,
}: {
  values: string[];
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <div
      className="flex items-stretch bg-slate-100 p-1 rounded-xl text-xs font-semibold"
      role="group"
      aria-label={label}
    >
      {values.map((v) => (
        <button
          type="button"
          key={v}
          aria-pressed={v === value}
          onClick={() => onChange(v)}
          className={
            "rounded-lg flex-1 px-3 py-2 whitespace-nowrap transition-colors " +
            (v === value
              ? "bg-white shadow-sm text-indigo-700"
              : "text-slate-500 hover:text-slate-900")
          }
        >
          {v}
        </button>
      ))}
    </div>
  );
}
