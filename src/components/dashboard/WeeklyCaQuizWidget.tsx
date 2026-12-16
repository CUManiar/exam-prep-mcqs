"use client";

import { formatCalendarDate, formatDateTime } from "@/lib/defaults";
import { useState } from "react";
import { Loader2, Newspaper, Play, Sparkles } from "lucide-react";
import { ParsedQuestion, QuestionPaper } from "../../lib/types";
import { getProviderVault, getRevisionConfig } from "../../lib/revisionAi";
import { prelimsSyllabus } from "../../lib/caQuiz";
import { recentCaQuestions } from "../../lib/storage";

interface WeeklyCaQuizWidgetProps {
  onStartExam: (paper: QuestionPaper, mode: "practice" | "mock") => void;
}

export function WeeklyCaQuizWidget({ onStartExam }: WeeklyCaQuizWidgetProps) {
  const [weekLabel, setWeekLabel] = useState("This Week");
  const [specificDate, setSpecificDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate(),
    ).padStart(2, "0")}`;
  });
  const [topics, setTopics] = useState("");
  const [count, setCount] = useState(5);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectivePeriodLabel = (() => {
    if (weekLabel === "Today") {
      return `Today (${formatCalendarDate(new Date())})`;
    }
    if (weekLabel === "Specific Date" && specificDate) {
      const parsed = new Date(`${specificDate}T00:00:00`);
      if (!Number.isNaN(parsed.getTime())) {
        return formatCalendarDate(parsed);
      }
      return specificDate;
    }
    return weekLabel;
  })();

  const handleGenerate = async () => {
    setError(null);
    const cfg = getRevisionConfig();
    if (!cfg?.apiKey) {
      setError(
        "Configure an AI API key in Mains or Revision AI Settings first.",
      );
      return;
    }

    setIsGenerating(true);
    try {
      const res = await fetch("/api/revision/weekly-ca-quiz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          weekLabel,
          specificDate,
          topics,
          count,
          provider: cfg.provider,
          apiKey: cfg.apiKey,
          recentQuestions: recentCaQuestions(),
          vault: getProviderVault(),
        }),
      });
      const data = await res.json();
      if (
        !data.ok ||
        !Array.isArray(data.questions) ||
        data.questions.length === 0
      ) {
        setError(data.error || "Failed to generate weekly quiz.");
        return;
      }

      const paperId = `retest-ca-${Date.now()}`;
      const answerKey: Record<number, string> = {};
      const explanations: Record<number, string> = {};
      const escape = (text: string) =>
        text
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;")
          .replaceAll('"', "&quot;");
      const parsedQuestions: ParsedQuestion[] = data.questions.map(
        (q: ParsedQuestion & { referenceQuery?: string }, idx: number) => {
          const qNo = idx + 1;
          if (q.answer) answerKey[qNo] = String(q.answer).trim().toUpperCase();
          const source = q.citation;
          if (source && /^https?:\/\//i.test(source.url)) {
            explanations[qNo] =
              `<p>${escape(q.explanation || "")}</p><p>“${escape(source.evidence)}”</p><p><a href="${escape(source.url)}" target="_blank" rel="noopener noreferrer">${escape(source.publisher)} · ${escape(formatDateTime(source.date))} — ${escape(source.title)}</a></p><p><a href="${prelimsSyllabus}" target="_blank" rel="noopener noreferrer">Prelims GS I</a> · ${escape(source.relevance)}</p>`;
          } else {
            const refQuery = String(
              q.referenceQuery || q.text || topics || effectivePeriodLabel,
            )
              .slice(0, 100)
              .trim();
            const verifyHref = `https://www.google.com/search?q=${encodeURIComponent(
              `${refQuery} UPSC PIB`,
            )}`;
            const rawExp = String(q.explanation || "").trim();
            explanations[qNo] = rawExp
              ? `<p>${escape(rawExp)}</p><p><a href="${verifyHref}" target="_blank" rel="noopener noreferrer">Verify Citation (PIB / News) ↗</a></p>`
              : `<p><a href="${verifyHref}" target="_blank" rel="noopener noreferrer">Verify Citation (PIB / News) ↗</a></p>`;
          }
          return {
            questionNo: qNo,
            text: String(q.text || ""),
            options: q.options || {},
            answer: answerKey[qNo],
            ...(source ? { citation: source } : {}),
            explanation: q.explanation,
            subject: "Current Affairs",
          };
        },
      );

      const caPaper: QuestionPaper = {
        id: paperId,
        label: `[CA] Revision (${effectivePeriodLabel} · ${parsedQuestions.length}Q)`,
        title: `Current Affairs Quiz • ${effectivePeriodLabel}`,
        year: String(new Date().getFullYear()),
        category: "prelims",
        examType: "objective",
        subject: "Current Affairs",
        totalQuestions: parsedQuestions.length,
        totalMarks: parsedQuestions.length * 2,
        correctMarks: 2.0,
        incorrectMarks: 0.667,
        timeMinutes: Math.max(5, Math.ceil(parsedQuestions.length * 1.5)),
        qpUrl: `local://${paperId}`,
        answerKey,
        explanations,
        parsedQuestions,
        isCustom: true,
      };

      onStartExam(caPaper, "practice");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to generate weekly quiz.",
      );
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <section className="surface-card overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-sky-100 text-sky-700 shrink-0">
            <Newspaper className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Weekly Current Affairs Revision Quiz
            </h3>
            <p className="text-xs text-slate-500">
              Generate UPSC-style Prelims MCQs for weekly current affairs
            </p>
          </div>
        </div>
      </div>

      <div className="p-5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div
            className={`${
              weekLabel === "Specific Date" ? "sm:col-span-4" : "sm:col-span-3"
            } flex items-center gap-2`}
          >
            <select
              value={weekLabel}
              onChange={(e) => setWeekLabel(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800"
            >
              <option value="Today">Today</option>
              <option value="Specific Date">Specific Date</option>
              <option value="This Week">This Week</option>
              <option value="Last Week">Last Week</option>
              <option value="Last 2 Weeks">Last 2 Weeks</option>
              <option value="Monthly Roundup">Monthly Roundup</option>
            </select>
            {weekLabel === "Specific Date" && (
              <input
                type="date"
                value={specificDate}
                onChange={(e) => setSpecificDate(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 shrink-0"
              />
            )}
          </div>

          <input
            type="text"
            value={topics}
            onChange={(e) => setTopics(e.target.value)}
            placeholder="Optional focus themes (e.g., RBI MPC, COP, SC verdicts)..."
            className={`${
              weekLabel === "Specific Date" ? "sm:col-span-5" : "sm:col-span-6"
            } rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400`}
          />

          <div className="sm:col-span-3 flex items-center gap-2">
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="w-20 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-bold text-slate-800"
            >
              <option value={5}>5 Qs</option>
              <option value={10}>10 Qs</option>
              <option value={15}>15 Qs</option>
            </select>
            <button
              type="button"
              onClick={handleGenerate}
              disabled={isGenerating}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 px-3 py-2 text-xs font-bold text-white shadow-xs cursor-pointer"
            >
              {isGenerating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  <Play className="h-3 w-3" />
                </>
              )}
              <span>{isGenerating ? "Building…" : "Start"}</span>
            </button>
          </div>
        </div>

        {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
      </div>
    </section>
  );
}
