import { RevisionProviderConfig } from "./types";
import {
  discoverAnthropicModels,
  discoverGeminiModels as discoverActiveGeminiModels,
  discoverGroqModels,
  discoverOpenAIModels,
} from "./aiProviders";

export interface QuestionEvaluationParams {
  questionNo: number;
  questionText: string;
  options?: Record<string, string>;
  correctAnswer?: string | null;
  explanation?: string | null;
  selectedAnswer?: string | null;
  isCorrect?: boolean | null;
  scratchpadNote?: string | null;
  timeSpentSeconds?: number | null;
  confidence?: string | null;
}

export function buildQuestionEvaluationPrompt(params: {
  questionNo: number;
  questionText: string;
  options?: Record<string, string>;
  correctAnswer?: string | null;
  explanation?: string | null;
  selectedAnswer?: string | null;
  isCorrect?: boolean | null;
  scratchpadNote?: string | null;
  timeSpentSeconds?: number | null;
  confidence?: string | null;
}): string {
  const {
    questionNo,
    questionText,
    options,
    correctAnswer,
    explanation,
    selectedAnswer,
    isCorrect,
    scratchpadNote,
    timeSpentSeconds,
    confidence,
  } = params;

  let optionsFormatted = "None (Cloze / Open-ended question)";
  if (options && Object.keys(options).length > 0) {
    optionsFormatted = Object.entries(options)
      .map(([optKey, optVal]) => `  (${optKey.toLowerCase()}) ${optVal}`)
      .join("\n");
  }

  const outcomeStr =
    isCorrect === true
      ? "CORRECT"
      : isCorrect === false
        ? "INCORRECT"
        : selectedAnswer
          ? "ATTEMPTED (Self-Assessed)"
          : "UNATTEMPTED (Skipped)";

  const candidateAnswerStr = selectedAnswer
    ? selectedAnswer.length === 1 && selectedAnswer.match(/[a-zA-Z]/)
      ? `Option (${selectedAnswer.toUpperCase()})`
      : selectedAnswer
    : "None (Skipped)";

  const hasScratchpad = Boolean(scratchpadNote && scratchpadNote.trim().length > 0);

  return `You are a senior UPSC CSE evaluator and mentor analyzing a student's question attempt.
Your role is to give a genuinely useful, exam-ready explanation and error diagnosis — especially clear for CSAT / Quant / LR where students solve fast on pen and paper.

=== QUESTION Q${questionNo} ===
Statement:
${questionText || `Question ${questionNo}`}

Options:
${optionsFormatted}

Official Key / Correct Answer: ${correctAnswer || "Refer to explanation"}
Official Explanation:
${explanation || "No official explanation provided."}

=== CANDIDATE ATTEMPT ===
Marked Answer: ${candidateAnswerStr}
Outcome: ${outcomeStr}
Confidence Tag: ${confidence || "Not tagged"}
Time Spent: ${timeSpentSeconds ? `${timeSpentSeconds} seconds` : "Not recorded"}
Scratchpad Notes / Rough Work:
"${hasScratchpad ? scratchpadNote!.trim() : "(None — solved on pen & paper or mental math)"}"

=== CRITICAL EVALUATION RULES ===
1. FOCUS ON REAL DIAGNOSTIC VALUE:
   - ${hasScratchpad ? "Carefully audit the student's scratchpad notes, formulas, arithmetic, and reasoning. If they are CORRECT with flawed work, call out the coincidence/compensatory error. If INCORRECT, pinpoint the exact step where the calculation or logic slipped." : "Do NOT complain about or mention a missing scratchpad (CSAT and fast mock solving happens on pen & paper). Instead, diagnose the exact trap or reasoning error that leads to the candidate's picked option."}
   - Always explain clearly why the correct answer is right and, if wrong, why the candidate's picked option is a tempting trap.
2. FORMAT (SCANNABLE POINTERS — EASY TO REVISE, ESPECIALLY FOR CSAT):
   - Output concise bullet points using EXACTLY these bold labels (no greetings, no meta preamble, no long paragraphs):
     - ${hasScratchpad ? "**Scratchpad Audit:** 1–2 crisp lines auditing the student's rough work vs the official logic." : "**Trap / Error Analysis:** 1–2 crisp lines explaining why the picked option is tempting or wrong (or why skipping was smart/costly)."}
     - **Concept / Theory:** The core rule, formula, or principle in plain, easy-to-grasp English.
     - **Solution Steps:** Short step-by-step arithmetic, logical deduction, or option elimination (use compact equations like x = 120 / 4 = 30 for CSAT / quant).
     - **Shortcut / Rule:** 1 fast pen-paper shortcut or exam-hall rule so they don't repeat the slip.
   - Keep the total under ~180 words so it is fast to scan during revision.`;
}

async function callGemini(
  apiKey: string,
  prompt: string,
  temperature: number = 0.3,
): Promise<string> {
  const discovered = await discoverActiveGeminiModels(apiKey);
  const candidates = Array.from(
    new Set([
      ...discovered,
      "gemini-2.5-flash",
      "gemini-2.0-flash",
      "gemini-1.5-flash",
    ]),
  ).slice(0, 2);

  let lastError = "";
  for (const rawModel of candidates) {
    const cleanModel = rawModel.replace(/^models\//, "");
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:generateContent?key=${apiKey}`;

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature,
            maxOutputTokens: 900,
          },
        }),
        signal: AbortSignal.timeout(12000),
      });

      if (res.ok) {
        const data = await res.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
        if (text.trim()) return text.trim();
        lastError = "Empty response from Gemini";
      } else {
        const errJson = await res.json().catch(() => ({}));
        lastError = errJson.error?.message || `HTTP ${res.status}`;
        if (
          res.status === 401 ||
          res.status === 403 ||
          lastError.toLowerCase().includes("api key")
        ) {
          throw new Error(`Gemini authentication failed: ${lastError}`);
        }
      }
    } catch (err: any) {
      if (err?.message?.includes("authentication failed")) throw err;
      lastError = err?.message || String(err);
    }
  }

  throw new Error(`Gemini evaluation failed: ${lastError || "Unknown error"}`);
}

async function callOpenAICompatible(
  endpoint: string,
  apiKey: string,
  models: string[],
  prompt: string,
  temperature: number = 0.3,
): Promise<string> {
  let lastError = "";
  for (const model of models.slice(0, 2)) {
    try {
      const res = await fetch(`${endpoint}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: prompt }],
          temperature,
          max_tokens: 900,
        }),
        signal: AbortSignal.timeout(12000),
      });

      if (res.ok) {
        const data = await res.json();
        const text = data.choices?.[0]?.message?.content || "";
        if (text.trim()) return text.trim();
        lastError = "Empty response from model";
      } else {
        const errJson = await res.json().catch(() => ({}));
        lastError = errJson.error?.message || `HTTP ${res.status}`;
        if (res.status === 401 || res.status === 403) {
          throw new Error(`Model authentication failed: ${lastError}`);
        }
      }
    } catch (err: any) {
      if (err?.message?.includes("authentication failed")) throw err;
      lastError = err?.message || String(err);
    }
  }

  throw new Error(`Model evaluation failed: ${lastError || "Unknown error"}`);
}

async function callAnthropic(
  apiKey: string,
  models: string[],
  prompt: string,
  temperature: number = 0.3,
): Promise<string> {
  let lastError = "";
  for (const model of models.slice(0, 2)) {
    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: prompt }],
          temperature,
          max_tokens: 900,
        }),
        signal: AbortSignal.timeout(12000),
      });

      if (res.ok) {
        const data = await res.json();
        const text = data.content?.[0]?.text || "";
        if (text.trim()) return text.trim();
        lastError = "Empty response from Anthropic";
      } else {
        const errJson = await res.json().catch(() => ({}));
        lastError = errJson.error?.message || `HTTP ${res.status}`;
        if (res.status === 401 || res.status === 403) {
          throw new Error(`Anthropic authentication failed: ${lastError}`);
        }
      }
    } catch (err: any) {
      if (err?.message?.includes("authentication failed")) throw err;
      lastError = err?.message || String(err);
    }
  }

  throw new Error(
    `Anthropic evaluation failed: ${lastError || "Unknown error"}`,
  );
}

export async function generateQuestionEvaluationComment(
  params: QuestionEvaluationParams,
  providerConfig?: RevisionProviderConfig | null,
): Promise<string> {
  const prompt = buildQuestionEvaluationPrompt(params);
  const userApiKey = providerConfig?.apiKey?.trim();
  const provider = providerConfig?.provider;

  // 1. User configured provider
  if (userApiKey && provider) {
    if (provider === "gemini") {
      return await callGemini(userApiKey, prompt);
    }
    if (provider === "groq") {
      const discovered = await discoverGroqModels(userApiKey, false);
      const models = Array.from(
        new Set(
          [providerConfig?.model, ...discovered].filter(Boolean) as string[],
        ),
      ).slice(0, 3);
      return await callOpenAICompatible(
        "https://api.groq.com/openai/v1",
        userApiKey,
        models,
        prompt,
      );
    }
    if (provider === "openai") {
      const discovered = await discoverOpenAIModels(userApiKey);
      const models = Array.from(
        new Set(
          [providerConfig?.model, ...discovered].filter(Boolean) as string[],
        ),
      ).slice(0, 3);
      return await callOpenAICompatible(
        "https://api.openai.com/v1",
        userApiKey,
        models,
        prompt,
      );
    }
    if (provider === "anthropic") {
      const discovered = await discoverAnthropicModels(userApiKey);
      const models = Array.from(
        new Set(
          [providerConfig?.model, ...discovered].filter(Boolean) as string[],
        ),
      ).slice(0, 3);
      return await callAnthropic(userApiKey, models, prompt);
    }
    if (provider === "custom") {
      const base = (
        providerConfig?.customEndpoint?.trim() || "https://openrouter.ai/api/v1"
      ).replace(/\/+$/, "");
      const models = [
        providerConfig?.model?.trim() || "openai/gpt-4o-mini",
      ];
      return await callOpenAICompatible(base, userApiKey, models, prompt);
    }
  }

  // 2. Server Gemini Key
  const serverGeminiKey =
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim() ||
    process.env.GOOGLE_AI_KEY?.trim();
  if (serverGeminiKey) {
    return await callGemini(serverGeminiKey, prompt);
  }

  // 3. No API key configured — fail explicitly instead of overwriting with boilerplate
  throw new Error(
    "No AI provider API key configured. Please add a valid key in AI Provider Settings and retry.",
  );
}
