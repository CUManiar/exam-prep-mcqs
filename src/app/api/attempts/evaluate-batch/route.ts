import { NextRequest, NextResponse } from "next/server";
import {
  generateQuestionEvaluationComment,
  QuestionEvaluationParams,
} from "@/lib/questionEvaluation";
import { RevisionProviderConfig } from "@/lib/types";
import { resolveServerProviderConfig } from "@/lib/serverAiSettings";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const questions = body.questions as QuestionEvaluationParams[] | undefined;
    const providerConfig = await resolveServerProviderConfig(
      req,
      body.providerConfig as RevisionProviderConfig | undefined,
    );

    if (!Array.isArray(questions) || questions.length === 0) {
      return NextResponse.json(
        { ok: false, error: "Questions array cannot be empty." },
        { status: 400 },
      );
    }

    // Process questions with concurrency of 2 to avoid provider rate-limits
    const results: Array<{ questionNo: number; comment: string }> = [];
    const errors: string[] = [];
    const queue = [...questions];
    const concurrency = Math.min(2, queue.length);

    async function worker() {
      while (queue.length > 0) {
        const item = queue.shift();
        if (!item) break;
        try {
          const comment = await generateQuestionEvaluationComment(
            item,
            providerConfig,
          );
          if (!comment || !comment.trim()) {
            throw new Error("AI provider returned an empty evaluation.");
          }
          results.push({
            questionNo: item.questionNo,
            comment: comment.trim(),
          });
        } catch (err: any) {
          const msg = err?.message || String(err);
          console.warn(
            `Failed evaluating question ${item.questionNo} in batch:`,
            msg,
          );
          errors.push(`Q${item.questionNo}: ${msg}`);
        }
      }
    }

    const workers = Array.from({ length: concurrency }, () => worker());
    await Promise.all(workers);

    if (results.length === 0 && errors.length > 0) {
      return NextResponse.json(
        {
          ok: false,
          error: errors[0],
          evaluatedCount: 0,
          failedCount: errors.length,
          errors: errors.slice(0, 5),
          results: [],
        },
        { status: 502 },
      );
    }

    return NextResponse.json({
      ok: true,
      evaluatedCount: results.length,
      failedCount: errors.length,
      errors: errors.slice(0, 5),
      results: results.sort((a, b) => a.questionNo - b.questionNo),
    });
  } catch (error: any) {
    console.error("Batch evaluation error:", error);
    return NextResponse.json(
      {
        ok: false,
        error: error?.message || "Failed to process batch evaluation.",
      },
      { status: 500 },
    );
  }
}
