import { NextRequest, NextResponse } from "next/server";
import { resolveServerProviderConfig } from "@/lib/serverAiSettings";
import { RevisionProviderConfig } from "@/lib/types";
import {
  MediaAttachment,
  normalizeMediaMime,
  parseJsonFromText,
  callGeminiMultimodal,
  callOpenAIMultimodal,
  callAnthropicMultimodal,
  callGroqMultimodal,
} from "@/lib/aiProviders";
import { parseQuestionnaireMarkdown } from "@/lib/markdownPaperParser";
import {
  getMarksScaleRubricNote,
  getSubjectiveScopeLabel,
  inferSubjectiveTestScope,
  SubjectiveTestScope,
} from "@/lib/subjective";

export const runtime = "nodejs";
export const maxDuration = 120;

interface QuestionSummaryInput {
  questionNo: number;
  text: string;
  maxMarks?: number;
  wordLimit?: number;
  referenceAnswer?: string;
}

async function fetchPdfAsAttachment(
  qpUrl: string,
  origin: string,
): Promise<MediaAttachment | null> {
  if (!qpUrl || qpUrl.startsWith("local://")) return null;
  const resolvedUrl = qpUrl.startsWith("http")
    ? qpUrl
    : `${origin}${qpUrl.startsWith("/") ? "" : "/"}${qpUrl}`;
  try {
    const res = await fetch(resolvedUrl, {
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return null;
    const arrayBuffer = await res.arrayBuffer();
    if (
      arrayBuffer.byteLength === 0 ||
      arrayBuffer.byteLength > 20 * 1024 * 1024
    ) {
      return null;
    }
    const base64 = Buffer.from(arrayBuffer).toString("base64");
    return {
      mimeType: "application/pdf",
      data: base64,
      name: "question_paper.pdf",
    };
  } catch (err) {
    console.warn("Failed fetching question paper PDF:", err);
    return null;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const paperTitle = String(body.paperTitle || "UPSC Mains Paper");
    const totalQuestions = Math.max(1, Number(body.totalQuestions) || 1);
    const totalMarks = Math.max(1, Number(body.totalMarks) || 250);
    const rawScope = body.subjectiveScope;
    const subjectiveScope: SubjectiveTestScope =
      rawScope === "unit" || rawScope === "sectional" || rawScope === "full"
        ? rawScope
        : inferSubjectiveTestScope({
            title: paperTitle,
            totalQuestions,
            totalMarks,
          });
    const qpUrl = typeof body.qpUrl === "string" ? body.qpUrl : "";
    const markdownContent =
      typeof body.markdownContent === "string" ? body.markdownContent : "";
    const rawParsedQuestions: QuestionSummaryInput[] = Array.isArray(
      body.parsedQuestions,
    )
      ? body.parsedQuestions
      : markdownContent.trim()
        ? parseQuestionnaireMarkdown(markdownContent).map((q) => ({
            questionNo: q.questionNo,
            text: q.text,
            maxMarks: q.maxMarks,
            wordLimit: q.wordLimit,
          }))
        : [];
    const parsedQuestions: QuestionSummaryInput[] = rawParsedQuestions.map(
      (q) => ({
        questionNo: Number(q.questionNo),
        text: String(q.text || ""),
        ...(q.maxMarks !== undefined && Number(q.maxMarks) > 0
          ? { maxMarks: Number(q.maxMarks) }
          : {}),
        ...(q.wordLimit !== undefined && Number(q.wordLimit) > 0
          ? { wordLimit: Number(q.wordLimit) }
          : {}),
        ...(q.referenceAnswer
          ? { referenceAnswer: String(q.referenceAnswer) }
          : {}),
      }),
    );
    const questionMetaMap = new Map<number, QuestionSummaryInput>(
      parsedQuestions
        .filter((q) => Number.isFinite(q.questionNo) && q.questionNo >= 1)
        .map((q) => [q.questionNo, q]),
    );
    const typedNotes =
      typeof body.typedNotes === "string" ? body.typedNotes.trim() : "";
    const answerAttachments: MediaAttachment[] = Array.isArray(body.attachments)
      ? body.attachments
      : [];
    const providerConfig = await resolveServerProviderConfig(
      req,
      body.providerConfig as RevisionProviderConfig | undefined,
    );

    if (answerAttachments.length === 0 && !typedNotes) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Please upload your answer booklet (PDF or page images) or provide written notes before evaluating.",
        },
        { status: 400 },
      );
    }

    const provider = providerConfig?.provider || "gemini";
    const apiKey =
      providerConfig?.apiKey?.trim() ||
      (provider === "gemini" ? process.env.GEMINI_API_KEY?.trim() : "") ||
      "";

    if (!apiKey) {
      return NextResponse.json(
        {
          ok: false,
          error: `No API key found for ${provider}. Please add an API key in AI Settings first.`,
        },
        { status: 400 },
      );
    }

    const hasPdfAnswer = answerAttachments.some(
      (att) => normalizeMediaMime(att.mimeType) === "application/pdf",
    );
    if (provider === "groq" && hasPdfAnswer) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Groq does not support PDF answer booklets. Please upload JPG/PNG/WebP page images, provide typed notes, or switch to Gemini, OpenAI, or Claude.",
        },
        { status: 400 },
      );
    }

    // Build question reference (Markdown/parsedQuestions text OR Question Paper PDF)
    const allMedia: MediaAttachment[] = [];
    let questionContextBlock = "";

    const defaultPerQMarks =
      Math.round((totalMarks / totalQuestions) * 100) / 100;

    if (parsedQuestions.length > 0) {
      questionContextBlock = parsedQuestions
        .map((q) => {
          const effectiveMax = q.maxMarks ?? defaultPerQMarks;
          const tags = [
            `${effectiveMax} marks`,
            ...(q.wordLimit ? [`${q.wordLimit} words`] : []),
          ].join(" · ");
          const rubricNote = getMarksScaleRubricNote(effectiveMax, q.wordLimit);
          return `Q${q.questionNo} [${tags}]: ${q.text}\nGrading scale for Q${q.questionNo}: ${rubricNote}${
            q.referenceAnswer
              ? `\nReference key / points: ${q.referenceAnswer.slice(0, 600)}`
              : ""
          }`;
        })
        .join("\n\n");
    } else if (markdownContent.trim()) {
      questionContextBlock = markdownContent.slice(0, 12000);
    } else if (qpUrl && provider !== "groq") {
      const qpPdf = await fetchPdfAsAttachment(qpUrl, req.nextUrl.origin);
      if (qpPdf) {
        allMedia.push(qpPdf);
      }
    }

    allMedia.push(...answerAttachments);

    const hasQpPdf =
      parsedQuestions.length === 0 &&
      !markdownContent.trim() &&
      allMedia.length > answerAttachments.length;

    const scopeLabel = getSubjectiveScopeLabel(subjectiveScope);
    const hasSmallMarkers = parsedQuestions.some(
      (q) => (q.maxMarks ?? defaultPerQMarks) <= 5,
    );

    const prompt = `You are a strict, accurate UPSC Civil Services Examiner evaluating a candidate's subjective answer booklet for "${paperTitle}".
Test Type: ${scopeLabel} | Total Questions: ${totalQuestions} | Total Paper Marks: ${totalMarks} (use exact per-question maxMarks specified below; fallback ${defaultPerQMarks} marks only if unspecified for a question).

${
  questionContextBlock
    ? `QUESTION PAPER CONTENT & PER-QUESTION MARKING SCALE:\n${questionContextBlock}\n`
    : hasQpPdf
      ? "NOTE: The FIRST attached PDF is the official Question Paper. The SUBSEQUENT attached PDF/images are the candidate's handwritten Answer Booklet. Read each question's exact printed marks from the Question Paper.\n"
      : "NOTE: Evaluate the candidate's attached Answer Booklet against questions 1.." +
        totalQuestions +
        ".\n"
}
${typedNotes ? `CANDIDATE TYPED NOTES / ANSWERS:\n${typedNotes}\n` : ""}

CRITICAL EVALUATION RULES:
1. Question Matching: Match each written answer in the candidate's Answer Booklet to its question number (1 to ${totalQuestions}). If a question has sub-parts like 1(a), 1(b), evaluate them together under that parent question number and sum their marks up to that question's exact maxMarks.
2. Respect Paper Setter Marks Strictly: NEVER invent, standardize, or change a question's maxMarks (e.g. a 1, 2, 5, 10, 15, or 20 mark question MUST keep its exact paper maxMarks in your JSON).
3. Realistic UPSC Mains Calibration (Subjective questions only): Score on a realistic UPSC Mains scale where an average passable answer gets 4.5/10 (45%), a good structured answer with thinkers/data gets 5.5–6/10 (55%–60%), and 6.5+/10 (65%+) is topper-level. Scale proportionally to each question's maxMarks.
3. Calibrate Depth to Marks & Word Limit:
   ${
     hasSmallMarkers || subjectiveScope === "unit"
       ? "- For 1–2 mark / short word-limit questions: A single exact word, term, formula, thinker name, or one concise sentence may completely satisfy the prompt. Award FULL marks (e.g., 1/1 or 2/2) whenever the core definition/fact is right—do NOT demand Mains essay structure, intro/conclusion paragraphs, or diagrams on short markers."
       : "- Match depth strictly to the question's marks allocation and word limit."
   }
   - For 3–6 mark short analytical questions: Grade concise accuracy and key conceptual points without penalizing for omitting essay length.
   - For 7–20 mark analytical questions: Decode directive (Discuss, Examine, Critically, etc.), split marks across sub-parts, and grade Demand, Content, Structure, and Presentation. Any unanswered sub-part loses its full share.
4. Factual Accuracy: Quote any wrong/invented fact (Articles, Judgments, Data, Committees, Thinkers) -> state correction and deduct; mark unverifiable claims as "⚠️ VERIFY".
5. Anti-Drift & Evidence Rules:
   - Quote a brief verbatim phrase from the candidate's written answer before praising or deducting.
   - Use increments appropriate to the question marks (e.g. 0.5 marks allowed; never give 30%-40% ceiling caps on accurate 1-2 mark factual answers!).
   - Verify marksAwarded is between 0 and that question's exact maxMarks, and verify deductions match the question asked.
6. Unattempted Questions: If a question was not answered anywhere in the uploaded pages/notes, set marksAwarded to 0, assessment to "needs-work", and comment "Not attempted in the uploaded answer booklet."
7. Return ONLY valid JSON matching this exact schema:
{
  "overallFeedback": "Verdict line first, followed by 2-3 concise sentences covering conceptual accuracy, coverage relative to the paper's marks scale, and the single highest-priority improvement.",
  "questionResults": [
    {
      "questionNo": 1,
      "marksAwarded": 1.5,
      "maxMarks": 2,
      "assessment": "strong",
      "comment": "Quoted phrase from candidate answer -> evaluation proportional to maxMarks, missing points ranked by marks lost (if any), and 1 actionable fix."
    }
  ]
}
Allowed values for "assessment": "strong", "partial", "needs-work".`;

    let rawText = "";
    if (provider === "gemini") {
      rawText = await callGeminiMultimodal({
        apiKey,
        prompt,
        attachments: allMedia,
      });
    } else if (provider === "openai") {
      rawText = await callOpenAIMultimodal({
        apiKey,
        prompt,
        attachments: allMedia,
      });
    } else if (provider === "anthropic") {
      rawText = await callAnthropicMultimodal({
        apiKey,
        prompt,
        attachments: allMedia,
        systemPrompt:
          "You are a strict UPSC Civil Services Mains Examiner. Output ONLY valid JSON matching the requested schema, with no markdown fences or extra text.",
      });
    } else if (provider === "groq") {
      rawText = await callGroqMultimodal({
        apiKey,
        prompt,
        attachments: allMedia,
      });
    } else {
      return NextResponse.json(
        {
          ok: false,
          error: `Provider "${provider}" is not supported for paper booklet evaluation.`,
        },
        { status: 400 },
      );
    }

    const parsed = parseJsonFromText(rawText);
    if (!parsed || !Array.isArray(parsed.questionResults)) {
      console.warn(
        "Mains paper evaluation JSON parse failed:",
        rawText.slice(0, 300),
      );
      return NextResponse.json(
        {
          ok: false,
          error:
            "The AI evaluator returned an unformatted response. Please retry the evaluation.",
        },
        { status: 502 },
      );
    }

    const rawResults = parsed.questionResults;

    const questionResults = rawResults
      .map((item: any) => {
        const qNo = Number(item.questionNo);
        const setterMax = questionMetaMap.get(qNo)?.maxMarks;
        const maxM =
          setterMax !== undefined && setterMax > 0
            ? setterMax
            : Number(item.maxMarks) > 0
              ? Number(item.maxMarks)
              : defaultPerQMarks;
        const awarded = Math.max(
          0,
          Math.min(maxM, Number(item.marksAwarded) || 0),
        );
        const isSmallMarker = maxM <= 2;
        const assessment =
          item.assessment === "strong" ||
          item.assessment === "partial" ||
          item.assessment === "needs-work"
            ? item.assessment
            : awarded >= maxM * (isSmallMarker ? 0.75 : 0.55)
              ? "strong"
              : awarded >= maxM * 0.35
                ? "partial"
                : "needs-work";
        return {
          questionNo: qNo,
          marksAwarded: Math.round(awarded * 100) / 100,
          maxMarks: Math.round(maxM * 100) / 100,
          assessment,
          comment: String(item.comment || "").trim(),
        };
      })
      .filter((r: any) => Number.isFinite(r.questionNo) && r.questionNo >= 1);

    const computedTotalScore =
      Math.round(
        questionResults.reduce(
          (sum: number, r: any) => sum + r.marksAwarded,
          0,
        ) * 100,
      ) / 100;

    return NextResponse.json({
      ok: true,
      evaluatedByProvider: provider,
      subjectiveScope,
      totalScore: computedTotalScore,
      maxScore: totalMarks,
      overallFeedback: String(parsed?.overallFeedback || "").trim(),
      questionResults,
    });
  } catch (error: any) {
    console.error("Mains paper evaluation error:", error);
    return NextResponse.json(
      {
        ok: false,
        error: error?.message || "Failed to evaluate subjective paper.",
      },
      { status: 500 },
    );
  }
}
