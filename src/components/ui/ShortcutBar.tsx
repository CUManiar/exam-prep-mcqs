"use client";

export interface ShortcutHint {
  keys: string[];
  label: string;
}

interface ShortcutBarProps {
  items: ShortcutHint[];
  rightText?: string;
  className?: string;
}

/**
 * Shared compact keyboard shortcut hint bar used across modals,
 * review views, and command palette for consistent keycap styling.
 */
export function ShortcutBar({
  items,
  rightText,
  className = "",
}: ShortcutBarProps) {
  return (
    <div
      className={`flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/70 px-4 py-2 text-[10px] text-slate-500 ${className}`}
    >
      <div className="flex items-center gap-3 flex-wrap">
        {items.map((item) => (
          <span key={item.label} className="inline-flex items-center gap-1">
            {item.keys.map((key) => (
              <kbd
                key={key}
                className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-slate-600 shadow-2xs"
              >
                {key}
              </kbd>
            ))}
            <span>{item.label}</span>
          </span>
        ))}
      </div>
      {rightText && <span className="shrink-0 text-slate-400">{rightText}</span>}
    </div>
  );
}
