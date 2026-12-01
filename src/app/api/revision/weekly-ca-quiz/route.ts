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

    const todayStr = new Date().toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    const prompt = `Today's date is ${todayStr}. Generate ${count} UPSC Civil Services Prelims-standard multiple choice questions for Current Affairs revision (${weekLabel}).
${topics ? `Focus areas / news themes: ${topics}` : "Cover a balanced mix of recent Polity & Governance, Economy, Environment & Ecology, Science & Tech, and International Relations."}

Requirements:
- Use authentic UPSC statement-based / pair-matching / conceptual Prelims style.
- Exactly 4 options: A, B, C, D.
- Every explanation MUST end with a verifiable citation line in this exact format: "Reference: <Source e.g. PIB / RBI / The Hindu / Indian Express / Supreme Court> (<Month Year>) — <specific policy, report, or event>".
- Return ONLY valid JSON with this exact shape:
{
  "questions": [
    {
      "questionNo": 1,
      "text": "Consider the following statements...",
      "options": { "A": "...", "B": "...", "C": "...", "D": "..." },
      "answer": "A",
      "explanation": "Concise explanation citing facts and why other options are wrong. Reference: PIB (Nov 2026) — ...",
      "referenceQuery": "short 4-7 word search query for PIB or news verification"
    }
  ]
}`;

    const vault =
      body.vault && typeof body.vault === "object"
        ? (body.vault as Record<string, string>)
        : {};
    const candidates: Array<{ prov: string; key: string }> = [];
    if (apiKey) candidates.push({ prov: provider, key: apiKey });
    for (const [p, k] of Object.entries(vault)) {
      if (k && k.trim() && !candidates.some((c) => c.prov === p)) {
        candidates.push({ prov: p, key: k.trim() });
      }
    }

    const fullPrompt = `You are a UPSC Prelims Current Affairs question setter.\n\n${prompt}`;
    let rawText = "";
    let lastError = "";

    for (const cand of candidates) {
      try {
        if (cand.prov === "openai") {
          rawText = await callOpenAIMultimodal({
            apiKey: cand.key,
            prompt: fullPrompt,
          });
        } else if (cand.prov === "anthropic") {
          rawText = await callAnthropicMultimodal({
            apiKey: cand.key,
            systemPrompt:
              "You are a UPSC Prelims Current Affairs question setter.",
            prompt,
          });
        } else if (cand.prov === "groq") {
          rawText = await callGroqMultimodal({
            apiKey: cand.key,
            prompt: fullPrompt,
          });
        } else {
          rawText = await callGeminiMultimodal({
            apiKey: cand.key,
            prompt: fullPrompt,
          });
        }
        if (rawText) break;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    if (!rawText) {
      const conciseError = lastError.toLowerCase().includes("quota")
        ? "AI provider quota exceeded. Add another provider key (Groq / OpenAI / Claude) in AI Settings or retry later."
        : lastError.slice(0, 220) || "All configured AI providers failed.";
      return NextResponse.json(
        { ok: false, error: conciseError },
        { status: 429 },
      );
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
