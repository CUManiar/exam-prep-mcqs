"use client";

import { useEffect, useMemo, useState } from "react";
import { Clock3, Flame, Pause, Play, Plus, Save } from "lucide-react";
import { Attempt } from "../../lib/types";
import {
  addStudyLog,
  computeStudyStats,
  loadStudyLogs,
  StudyLogEntry,
} from "../../lib/studyTracker";
import { useApp } from "../../context/AppContext";

interface StudyHoursWidgetProps {
  attempts: Attempt[];
}

function formatMinutes(totalMins: number): string {
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

export function StudyHoursWidget({ attempts }: StudyHoursWidgetProps) {
  const { currentUser } = useApp();
  const [logs, setLogs] = useState<StudyLogEntry[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    setLogs(loadStudyLogs(currentUser?.id));
  }, [currentUser?.id]);

  useEffect(() => {
    if (!isRunning) return;
    const timer = setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isRunning]);

  const stats = useMemo(
    () => computeStudyStats(logs, attempts),
    [logs, attempts],
  );
  const maxDayMins = Math.max(60, ...stats.last7Days.map((d) => d.minutes));

  const handleQuickLog = (mins: number) => {
    const updated = addStudyLog(mins, "Quick study log", currentUser?.id);
    setLogs(updated);
  };

  const handleSaveTimer = () => {
    const mins = Math.max(1, Math.round(elapsedSec / 60));
    const updated = addStudyLog(mins, "Timed study session", currentUser?.id);
    setLogs(updated);
    setIsRunning(false);
    setElapsedSec(0);
  };

  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
  const ss = String(elapsedSec % 60).padStart(2, "0");

  return (
    <section className="surface-card overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-amber-100 text-amber-700 shrink-0">
            <Flame className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Daily Study Hours &amp; Streaks
            </h3>
            <p className="text-xs text-slate-500">
              Today: {formatMinutes(stats.todayMinutes)} · 7-day total:{" "}
              {formatMinutes(stats.weekMinutes)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-mono font-bold text-slate-800">
            <Clock3 className="h-3.5 w-3.5 text-indigo-600" />
            <span>
              {mm}:{ss}
            </span>
            <button
              type="button"
              onClick={() => setIsRunning((r) => !r)}
              className="ml-1 rounded-md p-1 hover:bg-slate-100 text-indigo-600 cursor-pointer"
              title={isRunning ? "Pause timer" : "Start study timer"}
            >
              {isRunning ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
            </button>
            {elapsedSec >= 30 && (
              <button
                type="button"
                onClick={handleSaveTimer}
                className="rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-sans font-bold text-white hover:bg-emerald-700 cursor-pointer inline-flex items-center gap-1"
              >
                <Save className="h-3 w-3" />
                Save
              </button>
            )}
          </div>

          {[30, 60].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => handleQuickLog(m)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <Plus className="h-3 w-3 text-indigo-600" />
              <span>{m === 60 ? "1h" : `${m}m`}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="p-5 grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
        <div className="md:col-span-4 grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-center">
            <p className="text-xl font-extrabold text-amber-900 font-mono">
              {stats.currentStreak}d
            </p>
            <p className="text-[11px] font-semibold text-amber-700 mt-0.5">
              Current Streak
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
            <p className="text-xl font-extrabold text-slate-900 font-mono">
              {stats.longestStreak}d
            </p>
            <p className="text-[11px] font-semibold text-slate-500 mt-0.5">
              Best Streak
            </p>
          </div>
        </div>

        <div className="md:col-span-8">
          <div className="flex items-end justify-between gap-2 h-24 pt-2">
            {stats.last7Days.map((day) => {
              const pct = Math.max(
                day.minutes > 0 ? 10 : 4,
                Math.round((day.minutes / maxDayMins) * 100),
              );
              return (
                <div
                  key={day.date}
                  className="flex-1 flex flex-col items-center gap-1 h-full justify-end"
                  title={`${day.date}: ${formatMinutes(day.minutes)}`}
                >
                  <span className="text-[10px] font-mono text-slate-500">
                    {day.minutes > 0 ? formatMinutes(day.minutes) : "—"}
                  </span>
                  <div className="w-full max-w-[32px] flex-1 flex items-end">
                    <div
                      className={`w-full rounded-t-md transition-all ${
                        day.minutes > 0 ? "bg-indigo-600" : "bg-slate-200"
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-semibold text-slate-500">
                    {day.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
