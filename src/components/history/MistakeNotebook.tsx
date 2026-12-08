"use client";

import { useEffect, useMemo, useState } from "react";
import { BookX, Play, Search } from "lucide-react";
import { Attempt, ParsedQuestion, QuestionPaper } from "../../lib/types";
import { useApp } from "../../context/AppContext";
import { saveEphemeralPracticePaper } from "../../lib/storage";
import { HtmlExplanation } from "../HtmlExplanation";
import { ReadingLogEntry } from "../../lib/studyTracker";
import { fetchUserReadingLogsFromSupabase } from "../../lib/supabase";

interface MistakeNotebookProps {
  attempts: Attempt[];
}

interface MistakeEntry {
  id: string;
  paperId: string;
  paperLabel: string;
  subject: string;
  questionNo: number;
  questionText: string;
  options: Record<string, string>;
  selected: string | null;
  correctAnswer?: string;
  explanation?: string;
  note?: string;
  evaluationComment?: string;
  parsedQuestion?: ParsedQuestion;
  attemptDate: string;
}

export function MistakeNotebook({ attempts }: MistakeNotebookProps) {
  const { papers, handleStartExam, currentUser } = useApp();
  const [mounted, setMounted] = useState(false);
  const [pinnedReadingLogs, setPinnedReadingLogs] = useState<ReadingLogEntry[]>(
    [],
  );
  const [selectedSubject, setSelectedSubject] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState<string>("");

  useEffect(() => {
    setMounted(true);
    if (!currentUser?.id) {
      setPinnedReadingLogs([]);
      return;
    }
    let cancelled = false;
    fetchUserReadingLogsFromSupabase(currentUser.id).then((logs) => {
      if (cancelled) return;
      setPinnedReadingLogs(logs.filter((r) => r.pinToMistakes));
    });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);

  const mistakes = useMemo(() => {
    const paperMap = new Map(papers.map((p) => [p.id, p]));
    const seen = new Set<string>();
    const list: MistakeEntry[] = [];

    // Include pinned reading-recall gaps from Daily Reading tracker
    if (mounted) {
      for (const r of pinnedReadingLogs) {
        if (!r.pinToMistakes) continue;
        list.push({
          id: `reading::${r.id}`,
          paperId: r.id,
          paperLabel: `Daily Reading · ${r.date}`,
          subject: r.matchedTopics[0] || "Reading & Recall",
          questionNo: 1,
          questionText: r.whatRead,
          options: {},
          selected: null,
          note: r.recallNote,
          attemptDate: r.createdAt,
        });
      }
    }

    const sorted = [...attempts]
      .filter((a) => Boolean(a.finishedAt))
      .sort(
        (a, b) =>
          new Date(b.finishedAt || b.startedAt).getTime() -
          new Date(a.finishedAt || a.startedAt).getTime(),
      );

    for (const att of sorted) {
      const paper = paperMap.get(att.paperId);
      for (const [qNoStr, ans] of Object.entries(att.answers || {})) {
        const qNo = Number(qNoStr);
        const isWrong =
          ans.isCorrect === false || ans.subjectiveAssessment === "needs-work";
        if (!isWrong) continue;

        const key = `${att.paperId}::${qNo}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const parsedQ = paper?.parsedQuestions?.find(
          (q) => q.questionNo === qNo,
        );
        const subject =
          ans.subject ||
          parsedQ?.subject ||
          paper?.subject ||
          "General Studies";

        list.push({
          id: key,
          paperId: att.paperId,
          paperLabel: att.paperLabel || paper?.label || att.paperId,
          subject,
          questionNo: qNo,
          questionText: parsedQ?.text || `Question ${qNo} (${att.paperLabel})`,
          options: parsedQ?.options || {},
          selected: ans.selected,
          correctAnswer:
            ans.correctAnswer || paper?.answerKey?.[qNo] || parsedQ?.answer,
          explanation:
            ans.explanation ||
            paper?.explanations?.[qNo] ||
            parsedQ?.explanation,
          note: ans.note,
          evaluationComment: ans.evaluationComment,
          parsedQuestion: parsedQ,
          attemptDate: att.finishedAt || att.startedAt,
        });
      }
    }
    return list;
  }, [attempts, papers, currentUser?.id, mounted, pinnedReadingLogs]);

  const subjects = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of mistakes) {
      counts.set(m.subject, (counts.get(m.subject) || 0) + 1);
    }
    return [
      { label: "All", count: mistakes.length },
      ...Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([label, count]) => ({ label, count })),
    ];
  }, [mistakes]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mistakes.filter((m) => {
      if (selectedSubject !== "All" && m.subject !== selectedSubject) {
        return false;
      }
      if (!q) return true;
      return (
        m.questionText.toLowerCase().includes(q) ||
        (m.explanation || "").toLowerCase().includes(q) ||
        (m.note || "").toLowerCase().includes(q) ||
        m.paperLabel.toLowerCase().includes(q)
      );
    });
  }, [mistakes, selectedSubject, searchQuery]);

  const practiceable = filtered.filter(
    (m) =>
      m.parsedQuestion &&
      Object.keys(m.parsedQuestion.options || {}).length > 0,
  );

  const handlePracticeMistakes = () => {
    if (practiceable.length === 0) return;
    const batch = practiceable.slice(0, 30);
    const paperId = `retest-notebook-${Date.now()}`;
    const answerKey: Record<number, string> = {};
    const explanations: Record<number, string> = {};
    const parsedQuestions: ParsedQuestion[] = batch.map((m, idx) => {
      const qNo = idx + 1;
      if (m.correctAnswer) answerKey[qNo] = m.correctAnswer;
      if (m.explanation) explanations[qNo] = m.explanation;
      return { ...m.parsedQuestion!, questionNo: qNo };
    });

    const nbPaper: QuestionPaper = {
      id: paperId,
      label: `[Mistake Notebook] ${selectedSubject} (${batch.length}Q)`,
      title: `Mistake Notebook • ${selectedSubject}`,
      year: String(new Date().getFullYear()),
      category: "prelims",
      examType: "objective",
      subject: selectedSubject === "All" ? "Mixed Subjects" : selectedSubject,
      totalQuestions: batch.length,
      totalMarks: batch.length * 2,
      correctMarks: 2.0,
      incorrectMarks: 0.667,
      timeMinutes: Math.max(5, Math.ceil(batch.length * 1.5)),
      qpUrl: `local://${paperId}`,
      answerKey,
      explanations,
      parsedQuestions,
      isCustom: true,
    };

    saveEphemeralPracticePaper(nbPaper);
    handleStartExam(nbPaper, "practice");
  };

  return (
    <div className="space-y-4">
      <div className="surface-card p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BookX className="h-4 w-4 text-rose-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Consolidated Mistake Notebook ({filtered.length})
            </h2>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search mistakes, notes..."
                className="rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-slate-800"
              />
            </div>

            {practiceable.length > 0 && (
              <button
                type="button"
                onClick={handlePracticeMistakes}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Practice ({Math.min(30, practiceable.length)})</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {subjects.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => setSelectedSubject(s.label)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold border transition-colors cursor-pointer ${
                selectedSubject === s.label
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {s.label} ({s.count})
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="surface-card p-10 text-center text-sm text-slate-500">
          No recorded mistakes match this filter.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.slice(0, 60).map((m) => (
            <div key={m.id} className="surface-card p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="rounded-md bg-rose-50 border border-rose-200 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                    {m.subject}
                  </span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                    {m.paperLabel} · Q{m.questionNo}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[11px] font-mono">
                  {m.selected && (
                    <span className="text-rose-600 font-semibold">
                      Your answer: {m.selected}
                    </span>
                  )}
                  {m.correctAnswer && (
                    <span className="text-emerald-700 font-bold">
                      Correct: {m.correctAnswer}
                    </span>
                  )}
                </div>
              </div>

              <p className="text-sm text-slate-800 leading-relaxed font-medium">
                {m.questionText}
              </p>

              {m.note && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-xs text-slate-800">
                  <strong className="text-amber-900 uppercase text-[10px] tracking-wider block mb-0.5">
                    Your Note
                  </strong>
                  {m.note}
                </div>
              )}

              {m.evaluationComment && (
                <div className="rounded-lg bg-sky-50 border border-sky-200 p-2.5 text-xs text-slate-800">
                  <strong className="text-sky-900 uppercase text-[10px] tracking-wider block mb-0.5">
                    Evaluator Feedback
                  </strong>
                  <HtmlExplanation
                    text={m.evaluationComment}
                    className="text-xs text-slate-800 leading-relaxed"
                  />
                </div>
              )}

              {m.explanation && (
                <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200/80">
                  <HtmlExplanation
                    text={m.explanation}
                    className="text-xs text-slate-600 leading-relaxed"
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
