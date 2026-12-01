import { NextRequest, NextResponse } from "next/server";
import {
  callAnthropicMultimodal,
  callGeminiMultimodal,
  callGroqMultimodal,
  callOpenAIMultimodal,
  parseJsonFromText,
} from "@/lib/aiProviders";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const weekLabel = String(body.weekLabel || "This Week").trim();
    const topics = String(body.topics || "").trim();
    const count = Math.max(3, Math.min(15, Number(body.count) || 5));
    const provider = String(body.provider || "gemini");
    const apiKey = String(body.apiKey || "").trim();
    const model = body.model ? String(body.model) : undefined;

    if (!apiKey) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "No AI API key configured. Please add your Gemini/OpenAI/Groq/Claude key in AI Settings.",
        },
        { status: 400 },
      );
    }

    const prompt = `Generate ${count} UPSC Civil Services Prelims-standard multiple choice questions for Current Affairs revision (${weekLabel}).
${topics ? `Focus areas / news themes: ${topics}` : "Cover a balanced mix of Polity & Governance, Economy, Environment & Ecology, Science & Tech, and International Relations."}

Requirements:
- Use authentic UPSC statement-based / pair-matching / conceptual Prelims style.
- Exactly 4 options: A, B, C, D.
- Return ONLY valid JSON with this exact shape:
{
  "questions": [
    {
      "questionNo": 1,
      "text": "Consider the following statements...",
      "options": { "A": "...", "B": "...", "C": "...", "D": "..." },
      "answer": "A",
      "explanation": "Concise explanation citing facts and why other options are wrong."
    }
  ]
}`;

    let rawText = "";
    const fullPrompt = `You are a UPSC Prelims Current Affairs question setter.\n\n${prompt}`;
    if (provider === "openai") {
      rawText = await callOpenAIMultimodal({
        apiKey,
        prompt: fullPrompt,
      });
    } else if (provider === "anthropic") {
      rawText = await callAnthropicMultimodal({
        apiKey,
        systemPrompt: "You are a UPSC Prelims Current Affairs question setter.",
        prompt,
      });
    } else if (provider === "groq") {
      rawText = await callGroqMultimodal({
        apiKey,
        prompt: fullPrompt,
      });
    } else {
      rawText = await callGeminiMultimodal({
        apiKey,
        prompt: fullPrompt,
      });
    }

    const parsed = parseJsonFromText(rawText);
    const questions = Array.isArray(parsed?.questions) ? parsed.questions : [];
    if (questions.length === 0) {
      return NextResponse.json(
        { ok: false, error: "AI returned no questions. Please try again." },
        { status: 502 },
      );
    }

    return NextResponse.json({ ok: true, questions });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to generate current affairs quiz",
      },
      { status: 500 },
    );
  }
}
