"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  FileText,
  History,
  LayoutDashboard,
  ListChecks,
  PenTool,
  Search,
  Sparkles,
  Upload,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import { isEphemeralPracticePaper } from "../lib/retestUtils";
import { ShortcutBar } from "./ui/ShortcutBar";

interface PaletteItem {
  id: string;
  label: string;
  hint: string;
  group: "Pages" | "Papers";
  icon: typeof LayoutDashboard;
  onSelect: () => void;
}

const NAV_ITEMS = [
  {
    id: "nav-dashboard",
    label: "Dashboard",
    hint: "Insights, overview & daily prep",
    href: "/",
    icon: LayoutDashboard,
  },
  {
    id: "nav-papers",
    label: "Question Papers",
    hint: "Browse, filter & launch mocks",
    href: "/papers",
    icon: BookOpen,
  },
  {
    id: "nav-history",
    label: "History & Analytics",
    hint: "Past attempts & mistake notebook",
    href: "/history",
    icon: History,
  },
  {
    id: "nav-mains",
    label: "Mains Practice",
    hint: "Subjective writing & evaluation",
    href: "/mains",
    icon: PenTool,
  },
  {
    id: "nav-revision",
    label: "AI Revision",
    hint: "Concept chat & study notes",
    href: "/revision",
    icon: Sparkles,
  },
  {
    id: "nav-syllabus",
    label: "Syllabus Tracker",
    hint: "Progress & linked questions",
    href: "/syllabus",
    icon: ListChecks,
  },
  {
    id: "nav-upload",
    label: "Upload Paper",
    hint: "Import Markdown or PDF tests",
    href: "/papers?view=upload",
    icon: Upload,
  },
];

export function CommandPalette() {
  const router = useRouter();
  const { papers, handleStartExam } = useApp();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedPaper, setSelectedPaper] = useState<(typeof papers)[number] | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsOpen((prev) => {
          const next = !prev;
          if (next) {
            setQuery("");
            setActiveIndex(0);
            setSelectedPaper(null);
          }
          return next;
        });
      } else if (e.key === "Escape" && isOpen) {
        e.preventDefault();
        if (selectedPaper) {
          setSelectedPaper(null);
        } else {
          setIsOpen(false);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, selectedPaper]);

  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isOpen]);

  const items = useMemo<PaletteItem[]>(() => {
    if (!isOpen) return [];
    const q = query.trim().toLowerCase();

    const navMatches: PaletteItem[] = NAV_ITEMS.filter(
      (item) =>
        !q ||
        item.label.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q),
    ).map((item) => ({
      id: item.id,
      label: item.label,
      hint: item.hint,
      group: "Pages",
      icon: item.icon,
      onSelect: () => {
        setIsOpen(false);
        router.push(item.href);
      },
    }));

    const paperMatches: PaletteItem[] = q
      ? papers
          .filter(
            (p) =>
              !isEphemeralPracticePaper(p) &&
              (p.label.toLowerCase().includes(q) ||
                p.subject.toLowerCase().includes(q) ||
                p.year.toLowerCase().includes(q)),
          )
          .slice(0, 8)
          .map((p) => ({
            id: `paper-${p.id}`,
            label: p.label,
            hint: `${p.subject} · ${p.totalQuestions} Qs`,
            group: "Papers",
            icon: FileText,
            onSelect: () => {
              setSelectedPaper(p);
            },
          }))
      : [];

    return [...navMatches, ...paperMatches];
  }, [isOpen, query, papers, router, handleStartExam]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center pt-[12vh] p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-100"
      role="dialog"
      aria-modal="true"
      aria-label="Quick command palette"
      onClick={() => setIsOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {selectedPaper ? (
          <div className="p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Choose mode
                </p>
                <h3 className="text-sm font-bold text-slate-900 truncate">
                  {selectedPaper.label}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {selectedPaper.subject} · {selectedPaper.totalQuestions} Qs ·{" "}
                  {selectedPaper.timeMinutes}m
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPaper(null)}
                className="rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600 cursor-pointer shrink-0"
              >
                Back
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const target = selectedPaper;
                  setSelectedPaper(null);
                  setIsOpen(false);
                  handleStartExam(target, "practice");
                }}
                className="rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-600 hover:text-white p-3 text-left transition-colors cursor-pointer group"
              >
                <span className="block text-xs font-bold text-emerald-900 group-hover:text-white">
                  Practice Mode
                </span>
                <span className="block text-[11px] text-emerald-700/80 group-hover:text-emerald-50 mt-0.5">
                  Instant feedback &amp; solutions
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = selectedPaper;
                  setSelectedPaper(null);
                  setIsOpen(false);
                  handleStartExam(target, "mock");
                }}
                className="rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-600 hover:text-white p-3 text-left transition-colors cursor-pointer group"
              >
                <span className="block text-xs font-bold text-indigo-900 group-hover:text-white">
                  Mock Exam
                </span>
                <span className="block text-[11px] text-indigo-700/80 group-hover:text-indigo-50 mt-0.5">
                  Timed test &amp; full report
                </span>
              </button>
            </div>
          </div>
        ) : (
        <>
        <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3">
          <Search className="h-4 w-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIndex((prev) =>
                  items.length > 0 ? (prev + 1) % items.length : 0,
                );
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIndex((prev) =>
                  items.length > 0
                    ? (prev - 1 + items.length) % items.length
                    : 0,
                );
              } else if (e.key === "Enter" && items[activeIndex]) {
                e.preventDefault();
                items[activeIndex].onSelect();
              }
            }}
            placeholder="Jump to page or search papers…"
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder-slate-400 outline-none"
          />
          <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500">
            Esc
          </kbd>
        </div>

        <div className="max-h-72 overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-slate-500">
              No matching pages or papers found.
            </p>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const isActive = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.onSelect}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors cursor-pointer ${
                    isActive
                      ? "bg-indigo-50 text-indigo-900"
                      : "text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? "text-indigo-600" : "text-slate-400"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold truncate">
                      {item.label}
                    </span>
                    <span className="block text-[11px] text-slate-500 truncate">
                      {item.hint}
                    </span>
                  </div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 shrink-0">
                    {item.group}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <ShortcutBar
          items={[
            { keys: ["↑", "↓"], label: "navigate" },
            { keys: ["Enter"], label: "open" },
            { keys: ["Esc"], label: "close" },
          ]}
          rightText="⌘K / Ctrl+K"
        />
        </>
        )}
      </div>
    </div>
  );
}
