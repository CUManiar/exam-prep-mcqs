"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Sparkles,
  BookOpen,
  FilePlus2,
  PenLine,
  Loader2,
  Copy,
  Check,
  ArrowRight,
  Shuffle,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import { useApp } from "@/context/AppContext";
import { parseQuestionnaireMarkdown } from "@/lib/markdownPaperParser";
import { QuestionPaper } from "@/lib/types";
import type { PaperStream } from "@/lib/paperStream";
import type { MainsPyqPaperCode } from "@/lib/mainsSyllabus";

export interface GeneratedMainsPyq {
  index: number;
  id: string;
  paperCode: MainsPyqPaperCode;
  optionalSubject: string | null;
  optionalPaper: string | null;
  year: number | null;
  marks: number;
  wordLimit: number;
  subjectArea: string | null;
  syllabusTopic: string;
  subTopic: string | null;
  questionText: string;
}

interface TopicOption {
  id: string;
  label: string;
  count: number;
}

interface MainsPyqGeneratorProps {
  onStartPractice: (
    questions: GeneratedMainsPyq[],
    paperType: "GS-1" | "GS-2" | "GS-3" | "GS-4" | "Optional",
    optionalSubject: string,
  ) => void;
}

const PAPER_OPTIONS: Array<{
  code: MainsPyqPaperCode;
  label: string;
  sub: string;
  disabled?: boolean;
}> = [
  { code: "GS-1", label: "GS-I", sub: "History, Society & Geography" },
  { code: "GS-2", label: "GS-II", sub: "Polity, Governance & IR" },
  { code: "GS-3", label: "GS-III", sub: "Economy, S&T, Env & Security" },
  { code: "GS-4", label: "GS-IV", sub: "Ethics, Integrity & Case Studies" },
  { code: "Optional", label: "Sociology", sub: "Optional Paper I & II" },
  { code: "Essay", label: "Essay", sub: "Coming Soon", disabled: true },
];

const QUICK_COUNTS = [1, 2, 3, 5, 10, 15, 20];

function toPaperStream(code: MainsPyqPaperCode): PaperStream {
  switch (code) {
    case "GS-1":
      return "GS1";
    case "GS-2":
      return "GS2";
    case "GS-3":
      return "GS3";
    case "GS-4":
      return "GS4";
    case "Optional":
      return "Optional";
    case "Essay":
      return "Essay";
  }
}

export function MainsPyqGenerator({
  onStartPractice,
}: MainsPyqGeneratorProps) {
  const router = useRouter();
  const { handlePaperUploaded, currentUser } = useApp();

  const [paperCode, setPaperCode] = useState<MainsPyqPaperCode>("GS-2");
  const [optionalSubject] = useState<string>("Sociology");
  const [topics, setTopics] = useState<TopicOption[]>([]);
  const [totalAvailable, setTotalAvailable] = useState<number>(0);
  const [selectedTopic, setSelectedTopic] = useState<string>("all");
  const [questionCount, setQuestionCount] = useState<number>(3);
  const [isLoadingTopics, setIsLoadingTopics] = useState<boolean>(false);

  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [generatedQuestions, setGeneratedQuestions] = useState<
    GeneratedMainsPyq[]
  >([]);
  const [copiedAll, setCopiedAll] = useState<boolean>(false);
  const [isConvertingMock, setIsConvertingMock] = useState<boolean>(false);
  const [createdMockPaper, setCreatedMockPaper] =
    useState<QuestionPaper | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadTopics() {
      setIsLoadingTopics(true);
      setSelectedTopic("all");
      try {
        const params = new URLSearchParams({
          paperType: paperCode,
          ...(paperCode === "Optional" ? { optionalSubject } : {}),
        });
        const res = await fetch(`/api/mains/pyqs/topics?${params.toString()}`);
        const data = await res.json();
        if (!cancelled && data.ok) {
          setTopics(data.topics || []);
          setTotalAvailable(data.totalCount || 0);
        }
      } catch {
        if (!cancelled) {
          setTopics([]);
          setTotalAvailable(0);
        }
      } finally {
        if (!cancelled) setIsLoadingTopics(false);
      }
    }
    loadTopics();
    return () => {
      cancelled = true;
    };
  }, [paperCode, optionalSubject]);

  const handleGenerate = async () => {
    setIsGenerating(true);
    setError(null);
    setCreatedMockPaper(null);
    try {
      const res = await fetch("/api/mains/pyqs/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paperType: paperCode,
          optionalSubject: paperCode === "Optional" ? optionalSubject : null,
          topic: selectedTopic === "all" ? null : selectedTopic,
          count: Math.max(1, Math.min(20, questionCount || 1)),
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        setError(data.error || "Failed to generate PYQs.");
        return;
      }
      if (!data.questions || data.questions.length === 0) {
        setError(
          "No PYQs found for this selection. Try another syllabus topic or select All Topics.",
        );
        setGeneratedQuestions([]);
        return;
      }
      setGeneratedQuestions(data.questions);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to generate PYQs.",
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopyAll = async () => {
    if (generatedQuestions.length === 0) return;
    const text = generatedQuestions
      .map(
        (q) =>
          `Q${q.index}. ${q.questionText} [${q.year || "PYQ"} | ${q.marks} Marks | ${q.wordLimit} Words]`,
      )
      .join("\n\n");
    await navigator.clipboard.writeText(text);
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 2000);
  };

  const handleConvertToMockTest = async () => {
    if (generatedQuestions.length === 0) return;
    setIsConvertingMock(true);
    setError(null);
    try {
      const totalMarks = generatedQuestions.reduce(
        (sum, q) => sum + (q.marks || 10),
        0,
      );
      const timeMinutes = Math.max(
        15,
        Math.round((generatedQuestions.length / 20) * 180),
      );
      const subjectDisplay =
        paperCode === "Optional" ? `${optionalSubject} Optional` : paperCode;
      const topicSuffix =
        selectedTopic !== "all" ? ` · ${selectedTopic.split(":")[0]}` : "";
      const label = `${subjectDisplay} PYQ Mock (${generatedQuestions.length}Q)${topicSuffix}`;

      const markdownLines = [
        `# ${label}`,
        ``,
        `- **Category:** Mains`,
        `- **Exam Type:** Subjective`,
        `- **Total Questions:** ${generatedQuestions.length}`,
        `- **Total Marks:** ${totalMarks}`,
        `- **Time Limit:** ${timeMinutes} minutes`,
        ``,
        `---`,
        ``,
        ...generatedQuestions.flatMap((q, idx) => [
          ...(idx > 0 ? [`---`, ``] : []),
          `**Q${q.index}.** [${q.year ? `UPSC ${q.year}` : "UPSC PYQ"} · ${q.syllabusTopic}] ${q.questionText} (${q.wordLimit} words, ${q.marks} marks)`,
          ``,
        ]),
      ];
      const markdownContent = markdownLines.join("\n");
      const parsedQuestions = parseQuestionnaireMarkdown(markdownContent);
      const paperId = `custom_mains_pyq_${Date.now()}`;

      const newPaper: QuestionPaper = {
        id: paperId,
        year: String(new Date().getFullYear()),
        category: "mains",
        examType: "subjective",
        subject: subjectDisplay,
        paperStream: toPaperStream(paperCode),
        optionalName: paperCode === "Optional" ? optionalSubject : undefined,
        label,
        title: label,
        totalQuestions: generatedQuestions.length,
        totalMarks,
        correctMarks: 0,
        incorrectMarks: 0,
        timeMinutes,
        qpUrl: `local://${paperId}`,
        answerKey: {},
        explanations: {},
        isCustom: true,
        userId: currentUser?.id,
        markdownContent,
        parsedQuestions,
        createdAt: new Date().toISOString(),
      };

      await handlePaperUploaded(newPaper);
      setCreatedMockPaper(newPaper);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to convert to mock test.",
      );
    } finally {
      setIsConvertingMock(false);
    }
  };

  return (
    <div className="max-w-5xl w-full mx-auto p-3 sm:p-6 space-y-5">
      {/* Simple Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-indigo-600 shrink-0" />
            <span>Mains PYQ Test Generator</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            UPSC Mains PYQs (2013–2026) ·{" "}
            {isLoadingTopics ? "…" : totalAvailable} questions in{" "}
            {paperCode === "Optional" ? optionalSubject : paperCode}
          </p>
        </div>
      </div>

      {/* Configuration Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-6 shadow-2xs space-y-5">
        {/* Row 1: Single full-width section — Paper / Subject */}
        <div className="space-y-2">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
            1. Select Paper / Subject
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {PAPER_OPTIONS.map((opt) => {
              const isSelected = paperCode === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  disabled={opt.disabled}
                  onClick={() => setPaperCode(opt.code)}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    opt.disabled
                      ? "opacity-50 cursor-not-allowed border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                      : isSelected
                        ? "border-indigo-600 bg-indigo-50/80 dark:bg-indigo-950/60 ring-2 ring-indigo-600/20 cursor-pointer"
                        : "border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 cursor-pointer"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-sm font-bold ${
                        isSelected
                          ? "text-indigo-700 dark:text-indigo-300"
                          : "text-slate-900 dark:text-slate-100"
                      }`}
                    >
                      {opt.label}
                    </span>
                    {opt.disabled && (
                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                        Soon
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {opt.sub}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 2: Two equal columns — Topic (Optional) & Question Count */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label
              htmlFor="pyq-topic-select"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400"
            >
              2. Syllabus Topic (Optional)
            </label>
            <select
              id="pyq-topic-select"
              value={selectedTopic}
              onChange={(e) => setSelectedTopic(e.target.value)}
              disabled={isLoadingTopics}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">
                All Syllabus Topics — Random Mix ({totalAvailable} PYQs)
              </option>
              {topics.map((t) => (
                <option key={t.id} value={t.label} disabled={t.count === 0}>
                  {t.label} ({t.count} PYQs)
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              3. Number of Questions
            </label>
            <div className="flex items-center gap-1.5 flex-wrap">
              {QUICK_COUNTS.map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => setQuestionCount(cnt)}
                  className={`px-2.5 py-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                    questionCount === cnt
                      ? "bg-indigo-600 text-white border-indigo-600"
                      : "bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400"
                  }`}
                >
                  {cnt}
                </button>
              ))}
              <input
                type="number"
                min={1}
                max={20}
                value={questionCount}
                onChange={(e) =>
                  setQuestionCount(
                    Math.max(1, Math.min(20, Number(e.target.value) || 1)),
                  )
                }
                className="w-16 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-bold text-center text-slate-900 dark:text-slate-100"
                aria-label="Custom question count"
              />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              (max 20 generation at a time)
            </p>
          </div>
        </div>

        {/* Generate Action */}
        <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={handleGenerate}
            disabled={isGenerating || paperCode === "Essay"}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-bold shadow-sm transition-colors cursor-pointer shrink-0"
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Extracting PYQs…</span>
              </>
            ) : (
              <>
                <Shuffle className="h-4 w-4" />
                <span>
                  Generate {questionCount}{" "}
                  {questionCount === 1 ? "Question" : "Questions"}
                </span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3.5 flex items-center gap-2.5 text-sm text-rose-800 dark:text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Mock Test Created Banner */}
      {createdMockPaper && (
        <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                Mock Test created in Question Papers!
              </p>
              <p className="text-xs text-emerald-700 dark:text-emerald-300">
                “{createdMockPaper.label}” is now ready in your Question Paper
                section.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => router.push("/papers?tab=custom")}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer shrink-0"
          >
            <span>Open Question Papers</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Generated Questions Result */}
      {generatedQuestions.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden">
          <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/40">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-indigo-600" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Extracted PYQs ({generatedQuestions.length})
              </h3>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleCopyAll}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
              >
                {copiedAll ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy All</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() =>
                  onStartPractice(
                    generatedQuestions,
                    paperCode === "Essay" ? "GS-1" : paperCode,
                    paperCode === "Optional" ? optionalSubject : "",
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 cursor-pointer"
              >
                <PenLine className="h-3.5 w-3.5" />
                <span>Practice Questions Here</span>
              </button>

              <button
                type="button"
                onClick={handleConvertToMockTest}
                disabled={isConvertingMock}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                {isConvertingMock ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FilePlus2 className="h-3.5 w-3.5" />
                )}
                <span>Convert to Mock Test</span>
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {generatedQuestions.map((q) => (
              <div key={q.id} className="p-4 sm:p-5 space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">
                    Q{q.index}
                  </span>
                  {q.year && (
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-mono font-bold text-slate-700 dark:text-slate-300">
                      UPSC {q.year}
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                    {q.marks} Marks · {q.wordLimit} Words
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 text-[11px] font-medium text-sky-800 dark:text-sky-300">
                    {q.syllabusTopic}
                  </span>
                </div>
                <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed font-medium">
                  {q.questionText}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
