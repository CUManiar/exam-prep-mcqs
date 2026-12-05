"use client";

import { useState } from "react";
import {
  BookOpen,
  Check,
  Cloud,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  MainsEvaluationSession,
  normalizeSessionAttempts,
} from "@/lib/mainsEvaluation";

interface MainsBookletSidebarProps {
  isSidebarOpen: boolean;
  setIsSidebarOpen: (open: boolean) => void;
  sessions: MainsEvaluationSession[];
  filteredSessions: MainsEvaluationSession[];
  displayedSessions: MainsEvaluationSession[];
  currentSessionId: string;
  isSyncingWithCloud: boolean;
  isAuthenticated: boolean;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  isSearching: boolean;
  visibleCount: number;
  onShowMore: () => void;
  editingSessionId: string | null;
  editingTitleText: string;
  setEditingTitleText: (val: string) => void;
  onNewEvaluation: () => void;
  onSelectSession: (sess: MainsEvaluationSession) => void;
  onStartRename: (id: string, title: string, e: React.MouseEvent) => void;
  onSaveRename: (
    id: string,
    overrideTitle?: string,
    e?: React.FormEvent,
  ) => void;
  onCancelRename: () => void;
  onDeleteSession: (id: string, e: React.MouseEvent) => void;
}

export function MainsBookletSidebar({
  isSidebarOpen,
  setIsSidebarOpen,
  sessions,
  filteredSessions,
  displayedSessions,
  currentSessionId,
  isSyncingWithCloud,
  isAuthenticated,
  searchQuery,
  setSearchQuery,
  isSearching,
  visibleCount,
  onShowMore,
  editingSessionId,
  editingTitleText,
  setEditingTitleText,
  onNewEvaluation,
  onSelectSession,
  onStartRename,
  onSaveRename,
  onCancelRename,
  onDeleteSession,
}: MainsBookletSidebarProps) {
  const [hoveredSession, setHoveredSession] = useState<{
    session: MainsEvaluationSession;
    index: number;
    top: number;
    left: number;
  } | null>(null);

  return (
    <aside
      className={`bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-all duration-200 shrink-0 z-30 ${
        isSidebarOpen
          ? "w-72 sm:w-80 fixed inset-y-16 left-0 sm:static sm:inset-auto shadow-2xl sm:shadow-none"
          : "w-0 overflow-hidden"
      }`}
    >
      {/* Sidebar Header */}
      <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <BookOpen className="h-4 w-4 text-indigo-600 shrink-0" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200 truncate">
            Booklet
          </h2>
          <span className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 shrink-0">
            {filteredSessions.length}
          </span>
          {isAuthenticated && (
            <span
              className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1 shrink-0 ml-auto mr-1"
              title={
                isSyncingWithCloud
                  ? "Syncing with cloud..."
                  : "Synchronized with cloud"
              }
            >
              <Cloud className="h-3 w-3" />
              <span className="hidden xl:inline text-[9px]">
                {isSyncingWithCloud ? "Syncing" : "Synced"}
              </span>
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onNewEvaluation}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs cursor-pointer transition-colors shrink-0"
            title="Start New Practice Question"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New</span>
          </button>
          <button
            type="button"
            onClick={() => setIsSidebarOpen(false)}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 sm:hidden cursor-pointer"
            title="Close Booklet Sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Search Input Bar */}
      <div className="p-2.5 border-b border-slate-100 dark:border-slate-800/80">
        <div className="relative">
          <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search evaluated questions..."
            className="w-full pl-8 pr-7 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 cursor-pointer"
              title="Clear search"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Saved Questions Booklet List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {isSyncingWithCloud && sessions.length === 0 ? (
          <div className="space-y-2 p-1 animate-pulse">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="p-3 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 space-y-2"
              >
                <div className="flex items-center gap-1.5">
                  <div className="h-4 w-7 bg-slate-200 dark:bg-slate-700 rounded" />
                  <div className="h-4 w-12 bg-slate-200 dark:bg-slate-700 rounded" />
                  <div className="h-4 w-14 bg-slate-200 dark:bg-slate-700 rounded" />
                </div>
                <div className="h-3 w-5/6 bg-slate-200 dark:bg-slate-700 rounded" />
                <div className="h-2.5 w-1/2 bg-slate-100 dark:bg-slate-800 rounded" />
              </div>
            ))}
          </div>
        ) : filteredSessions.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            {searchQuery
              ? "No evaluated questions matching your search."
              : "No questions in your booklet yet. Start by entering a Mains question!"}
          </div>
        ) : (
          <>
            {displayedSessions.map((sess, idx) => {
              const isSelected = sess.id === currentSessionId;
              const normalizedAtts = normalizeSessionAttempts(sess);
              const evaluatedAtts = normalizedAtts.filter(
                (a) =>
                  a.evaluation && typeof a.evaluation.marksAwarded === "number",
              );
              const hasEvaluated = evaluatedAtts.length > 0;
              const latestEval = hasEvaluated
                ? evaluatedAtts[evaluatedAtts.length - 1].evaluation
                : null;
              const qText =
                sess.question ||
                latestEval?.question ||
                sess.title ||
                "Untitled Question";

              return (
                <div
                  key={sess.id}
                  onMouseEnter={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setHoveredSession({
                      session: sess,
                      index: idx + 1,
                      top: Math.max(
                        16,
                        Math.min(rect.top, window.innerHeight - 260),
                      ),
                      left: rect.right + 12,
                    });
                  }}
                  onMouseLeave={() => setHoveredSession(null)}
                  onClick={() => {
                    if (editingSessionId === sess.id) return;
                    onSelectSession(sess);
                    if (window.innerWidth < 768) setIsSidebarOpen(false);
                  }}
                  className={`group p-2.5 rounded-xl border text-left cursor-pointer transition-all flex items-start justify-between gap-2 ${
                    isSelected
                      ? "bg-indigo-50/80 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200 shadow-2xs font-medium"
                      : "bg-white dark:bg-slate-900/40 border-slate-200 dark:border-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300"
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono text-[10px] font-black px-1.5 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300">
                        Q{idx + 1}
                      </span>
                      <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                        {sess.paperType === "Optional" && sess.optionalSubject
                          ? `Optional (${sess.optionalSubject.split(" ")[0]})`
                          : sess.paperType}
                      </span>
                      {hasEvaluated ? (
                        <span className="font-bold text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-mono">
                          {latestEval?.marksAwarded} /{" "}
                          {latestEval?.maxMarks || sess.maxMarks || 10}
                        </span>
                      ) : (
                        <span className="text-[10px] font-semibold text-amber-500 font-mono">
                          Draft
                        </span>
                      )}
                      {evaluatedAtts.length > 1 && (
                        <span className="text-[9px] font-semibold px-1.5 py-0.2 rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800">
                          {evaluatedAtts.length} att
                        </span>
                      )}
                    </div>

                    {editingSessionId === sess.id ? (
                      <form
                        onSubmit={(e) => onSaveRename(sess.id, undefined, e)}
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center gap-1 mt-1"
                      >
                        <input
                          type="text"
                          value={editingTitleText}
                          onChange={(e) => setEditingTitleText(e.target.value)}
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === "Escape") onCancelRename();
                          }}
                          className="flex-1 min-w-0 bg-white dark:bg-slate-800 border border-indigo-500 rounded px-1.5 py-0.5 text-xs text-slate-800 dark:text-slate-100 focus:outline-hidden"
                        />
                        <button
                          type="submit"
                          className="text-emerald-600 hover:text-emerald-700 p-0.5 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950 cursor-pointer"
                          title="Save title"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={onCancelRename}
                          className="text-slate-400 hover:text-slate-600 p-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          title="Cancel"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    ) : (
                      <>
                        <p
                          title={qText}
                          className="text-xs font-semibold truncate leading-snug text-slate-900 dark:text-slate-100 cursor-default"
                        >
                          {qText}
                        </p>
                        <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-mono">
                          <span>
                            {new Date(sess.updatedAt).toLocaleDateString(
                              "en-IN",
                              {
                                day: "numeric",
                                month: "short",
                              },
                            )}
                          </span>
                          {latestEval?.verdict && (
                            <>
                              <span>•</span>
                              <span className="truncate max-w-[120px] italic font-sans text-slate-500 dark:text-slate-400">
                                {latestEval.verdict}
                              </span>
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </div>

                  {editingSessionId !== sess.id && (
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                      <button
                        type="button"
                        onClick={(e) => onStartRename(sess.id, sess.title, e)}
                        className="text-slate-400 hover:text-indigo-600 p-1 rounded transition-colors cursor-pointer"
                        title="Rename evaluation"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => onDeleteSession(sess.id, e)}
                        className="text-slate-400 hover:text-rose-600 p-1 rounded transition-colors cursor-pointer"
                        title="Delete question from booklet"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

            {!isSearching && filteredSessions.length > visibleCount && (
              <div className="pt-2 pb-1 text-center">
                <button
                  type="button"
                  onClick={onShowMore}
                  className="w-full py-2 px-3 rounded-xl text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-200/80 dark:border-indigo-800/80 transition-colors cursor-pointer"
                >
                  Show more questions ({filteredSessions.length - visibleCount}{" "}
                  remaining)
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Hover Popover Tooltip */}
      {hoveredSession && (
        <div
          style={{ top: hoveredSession.top, left: hoveredSession.left }}
          className="hidden sm:block fixed z-50 w-84 max-w-sm rounded-2xl bg-slate-900/95 text-slate-100 p-4 shadow-2xl backdrop-blur-md border border-slate-800 text-xs pointer-events-none transition-all duration-150 animate-in fade-in zoom-in-95"
        >
          <div className="space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-xs px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300">
                  Q{hoveredSession.index}
                </span>
                <span className="font-bold text-white text-xs">
                  {hoveredSession.session.paperType}
                  {hoveredSession.session.optionalSubject
                    ? ` (${hoveredSession.session.optionalSubject})`
                    : ""}
                </span>
              </div>
              {hoveredSession.session.attempts?.some((a) => a.evaluation) && (
                <span className="font-mono font-bold text-emerald-400 text-xs">
                  {
                    hoveredSession.session.attempts
                      .filter((a) => a.evaluation)
                      .slice(-1)[0]?.evaluation?.marksAwarded
                  }{" "}
                  / {hoveredSession.session.maxMarks || 10} Marks
                </span>
              )}
            </div>

            <div>
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                Evaluated Question
              </span>
              <p className="text-xs text-slate-200 font-medium leading-relaxed italic">
                &ldquo;
                {hoveredSession.session.question ||
                  hoveredSession.session.title}
                &rdquo;
              </p>
            </div>

            {hoveredSession.session.attempts?.slice(-1)[0]?.evaluation
              ?.verdict && (
              <div className="pt-2 border-t border-slate-800/80">
                <span className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider block mb-0.5">
                  Examiner Verdict
                </span>
                <p className="text-[11px] text-slate-300 leading-snug">
                  {
                    hoveredSession.session.attempts.slice(-1)[0]?.evaluation
                      ?.verdict
                  }
                </p>
              </div>
            )}

            <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[10px] text-slate-400 font-mono">
              <span>
                {hoveredSession.session.attempts?.length || 1} evaluation
                attempt(s)
              </span>
              <span className="text-indigo-400 font-sans font-semibold">
                Click to review &amp; re-evaluate →
              </span>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
