"use client";

import { useEffect, useMemo, useState } from "react";
import { Gauge, ShieldCheck } from "lucide-react";
import { Attempt } from "../../lib/types";
import { useApp } from "../../context/AppContext";
import { getAttemptPercentage } from "../../lib/defaults";
import { getSyllabusProgress } from "../../lib/syllabusMarkdown";
import { loadMainsSessions } from "../../lib/mainsEvaluation";

interface ReadinessScoreWidgetProps {
  attempts: Attempt[];
}

function getTierLabel(score: number): { label: string; badgeClass: string } {
  if (score >= 75) {
    return {
      label: "Exam Ready",
      badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
    };
  }
  if (score >= 50) {
    return {
      label: "Strong Momentum",
      badgeClass: "border-blue-200 bg-blue-50 text-blue-700",
    };
  }
  if (score >= 25) {
    return {
      label: "Building Base",
      badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
    };
  }
  return {
    label: "Getting Started",
    badgeClass: "border-slate-200 bg-slate-100 text-slate-600",
  };
}

export function ReadinessScoreWidget({ attempts }: ReadinessScoreWidgetProps) {
  const { syllabusItems = [] } = useApp();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const metrics = useMemo(() => {
    const syllabusPct = getSyllabusProgress(syllabusItems).percentage;

    const prelimsCompleted = attempts.filter(
      (a) => a.examType === "objective" && Boolean(a.finishedAt),
    );
    const recentPrelims = prelimsCompleted.slice(0, 10);
    const avgPrelimsPct =
      recentPrelims.length > 0
        ? recentPrelims.reduce((sum, a) => sum + getAttemptPercentage(a), 0) /
          recentPrelims.length
        : 0;
    const prelimsVolumePct = Math.min(
      100,
      (prelimsCompleted.length / 10) * 100,
    );
    const prelimsReadiness = Math.round(
      syllabusPct * 0.35 + avgPrelimsPct * 0.45 + prelimsVolumePct * 0.2,
    );

    const mainsSessions = mounted ? loadMainsSessions() : [];
    const evaluatedMains = mainsSessions.flatMap((s) =>
      (s.attempts || [])
        .filter((att) => att.evaluation && att.evaluation.maxMarks > 0)
        .map(
          (att) =>
            (att.evaluation!.marksAwarded / att.evaluation!.maxMarks) * 100,
        ),
    );
    const subjAttempts = attempts
      .filter((a) => a.examType === "subjective" && Boolean(a.finishedAt))
      .map((a) => getAttemptPercentage(a));
    const allMainsPcts = [...evaluatedMains, ...subjAttempts];

    const avgMainsPct =
      allMainsPcts.length > 0
        ? allMainsPcts.reduce((sum, v) => sum + v, 0) / allMainsPcts.length
        : 0;
    const mainsVolumePct = Math.min(100, (allMainsPcts.length / 15) * 100);
    const mainsReadiness = Math.round(
      syllabusPct * 0.35 + avgMainsPct * 0.45 + mainsVolumePct * 0.2,
    );

    const overall = Math.round((prelimsReadiness + mainsReadiness) / 2);

    return {
      syllabusPct,
      prelimsReadiness,
      mainsReadiness,
      overall,
      prelimsCount: prelimsCompleted.length,
      mainsCount: allMainsPcts.length,
    };
  }, [attempts, syllabusItems, mounted]);

  const tier = getTierLabel(metrics.overall);

  return (
    <section className="surface-card overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-100 text-emerald-700 shrink-0">
            <Gauge className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Prelims &amp; Mains Readiness Score
            </h3>
            <p className="text-xs text-slate-500">
              Composite of syllabus coverage ({metrics.syllabusPct}%), accuracy,
              and practice volume
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold ${tier.badgeClass}`}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>
            {metrics.overall}% · {tier.label}
          </span>
        </span>
      </div>

      <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-slate-700">
            <span>Prelims Readiness</span>
            <span className="font-mono text-indigo-700">
              {metrics.prelimsReadiness}%
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
            <div
              className="h-full rounded-full bg-indigo-600 transition-all"
              style={{ width: `${metrics.prelimsReadiness}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-500">
            Based on {metrics.prelimsCount} completed Prelims{" "}
            {metrics.prelimsCount === 1 ? "test" : "tests"} &amp; syllabus
            progress
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-slate-700">
            <span>Mains Readiness</span>
            <span className="font-mono text-emerald-700">
              {metrics.mainsReadiness}%
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all"
              style={{ width: `${metrics.mainsReadiness}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-500">
            Based on {metrics.mainsCount} evaluated Mains{" "}
            {metrics.mainsCount === 1 ? "answer" : "answers"} &amp; syllabus
            progress
          </p>
        </div>
      </div>
    </section>
  );
}
