import { NextRequest, NextResponse } from "next/server";
import {
  formatFriendlyAiError,
  getUpscRevisionSystemPrompt,
  cleanMarkdownContent,
} from "../../../../lib/revisionAi";
import { resolveServerProviderConfig } from "@/lib/serverAiSettings";
import {
  RevisionContext,
  RevisionMessage,
  RevisionProviderConfig,
} from "../../../../lib/types";
import { generatePaperPerformanceReport } from "../../../../lib/revisionDossiers";
import {
  discoverAnthropicModels,
  discoverGeminiModels,
  discoverGroqModels,
  discoverOpenAIModels,
  extractSuggestedReplacementModel,
} from "../../../../lib/aiProviders";

export const runtime = "nodejs";

/** Generic chat execution on OpenAI-compatible providers using discovered models */
async function callOpenAICompatible(
  baseUrl: string,
  apiKey: string,
  models: string[],
  systemPrompt: string,
  messages: RevisionMessage[],
): Promise<{ text?: string; error?: string }> {
  const formattedMessages = [
    { role: "system" as const, content: systemPrompt },
    ...messages.map((m) => ({
      role: (m.role === "assistant" ? "assistant" : "user") as
        "assistant" | "user",
      content: m.content,
    })),
  ];

  let lastError = "";

  for (const model of models.slice(0, 8)) {
    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: formattedMessages,
          temperature: 0.6,
          max_tokens: 3500,
          frequency_penalty: 0.3,
        }),
        signal: AbortSignal.timeout(35000),
      });

      if (res.ok) {
        const data = await res.json();
        const rawText = data.choices?.[0]?.message?.content || "";
        if (rawText.trim()) {
          return { text: cleanMarkdownContent(rawText) };
        }
      } else {
        const errData = await res.json().catch(() => ({}));
        lastError =
          errData.error?.message || `HTTP ${res.status}: ${res.statusText}`;
        if (res.status === 401 || res.status === 403) {
          return { error: `Authentication failed: ${lastError}` };
        }
      }
    } catch (e: any) {
      lastError = e?.message || "Connection timed out.";
    }
  }

  return { error: lastError || "Failed to reach AI service." };
}

/** Anthropic chat execution using discovered models */
async function callAnthropic(
  apiKey: string,
  models: string[],
  systemPrompt: string,
  messages: RevisionMessage[],
): Promise<{ text?: string; error?: string }> {
  const formattedMessages = messages.map((m) => ({
    role: (m.role === "assistant" ? "assistant" : "user") as
      "assistant" | "user",
    content: m.content,
  }));

  let lastError = "";

  for (const model of models.slice(0, 8)) {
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
          system: systemPrompt,
          messages: formattedMessages,
          max_tokens: 3500,
          temperature: 0.6,
        }),
        signal: AbortSignal.timeout(35000),
      });

      if (res.ok) {
        const data = await res.json();
        const rawText = data.content?.[0]?.text || "";
        if (rawText.trim()) {
          return { text: cleanMarkdownContent(rawText) };
        }
      } else {
        const errData = await res.json().catch(() => ({}));
        lastError =
          errData.error?.message || `HTTP ${res.status}: ${res.statusText}`;
        if (res.status === 401 || res.status === 403) {
          return { error: `Anthropic authentication failed: ${lastError}` };
        }
      }
    } catch (e: any) {
      lastError = e?.message || "Connection timed out.";
    }
  }

  return { error: lastError || "Failed to reach Anthropic Claude API." };
}

/** Gemini chat execution using discovered models */
async function callGemini(
  apiKey: string,
  systemPrompt: string,
  messages: RevisionMessage[],
): Promise<{ text?: string; error?: string }> {
  const candidateModels = await discoverGeminiModels(apiKey);

  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

  let lastError = "";

  const geminiQueue = candidateModels.slice(0, 8);
  const triedGemini = new Set<string>();
  while (geminiQueue.length > 0 && triedGemini.size < 8) {
    const model = geminiQueue.shift()!;
    if (triedGemini.has(model)) continue;
    triedGemini.add(model);
    try {
      const cleanModel = model.replace(/^models\//, "");
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:generateContent?key=${apiKey}`;

      let res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents,
          systemInstruction: { parts: [{ text: systemPrompt }] },
          generationConfig: {
            temperature: 0.6,
            maxOutputTokens: 3500,
          },
        }),
        signal: AbortSignal.timeout(30000),
      });

      if (res.status === 400) {
        const errJson = await res.json().catch(() => ({}));
        const errMsg = errJson.error?.message || "";
        const replacement = extractSuggestedReplacementModel(errMsg);
        if (replacement && !triedGemini.has(replacement)) {
          geminiQueue.unshift(replacement);
        }
        if (
          errMsg.toLowerCase().includes("systeminstruction") ||
          errMsg.toLowerCase().includes("system_instruction")
        ) {
          const contentsWithSystem = [
            {
              role: "user",
              parts: [
                {
                  text: `[SYSTEM INSTRUCTIONS]:\n${systemPrompt}\n\n[USER QUERY]:\n${
                    messages[0]?.content || ""
                  }`,
                },
              ],
            },
            ...contents.slice(1),
          ];
          res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: contentsWithSystem,
              generationConfig: {
                temperature: 0.6,
                maxOutputTokens: 3500,
              },
            }),
            signal: AbortSignal.timeout(30000),
          });
        } else {
          lastError = errMsg;
          if (errMsg.toLowerCase().includes("api key not valid")) {
            return { error: errMsg };
          }
        }
      }

      if (res.ok) {
        const data = await res.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
        if (text.trim()) {
          return { text: cleanMarkdownContent(text) };
        }
      } else {
        const errData = await res.json().catch(() => ({}));
        lastError =
          errData.error?.message || `HTTP ${res.status}: ${res.statusText}`;
      }
    } catch (e: any) {
      lastError = e?.message || "Gemini connection timed out.";
    }
  }

  return {
    error: lastError || "Failed to generate content from Google Gemini.",
  };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      messages = [],
      context = { mode: "open" } as RevisionContext,
      providerConfig,
    }: {
      messages: RevisionMessage[];
      context: RevisionContext;
      providerConfig?: RevisionProviderConfig | null;
    } = body;

    if (!messages.length) {
      return NextResponse.json(
        { error: "No messages provided." },
        { status: 400 },
      );
    }

    const latestUserMsg =
      messages.filter((m) => m.role === "user").pop()?.content || "";

    // ── SPECIALIZED ROUTING: Factual Attempt / Score Calculation in Paper Mode ──
    const isScoreInquiry =
      context.mode === "paper" &&
      /\b(score|marks|result|how did i do|how much score|my performance|wrong questions|mistakes|accuracy|how many correct)\b/i.test(
        latestUserMsg,
      );

    if (isScoreInquiry) {
      const performanceText = generatePaperPerformanceReport(context);
      return NextResponse.json({
        text: cleanMarkdownContent(performanceText),
      });
    }

    const systemPrompt = getUpscRevisionSystemPrompt(context);
    const resolvedProviderConfig = await resolveServerProviderConfig(
      req,
      providerConfig,
    );
    const userApiKey = resolvedProviderConfig?.apiKey?.trim();
    const provider = resolvedProviderConfig?.provider || providerConfig?.provider;

    // ── BRANCH 1: User Provided Dedicated API Key ──
    if (userApiKey && provider) {
      let result: { text?: string; error?: string } = {};

      switch (provider) {
        case "gemini":
          result = await callGemini(userApiKey, systemPrompt, messages);
          break;

        case "groq": {
          const groqModels = await discoverGroqModels(userApiKey);
          result = await callOpenAICompatible(
            "https://api.groq.com/openai/v1",
            userApiKey,
            groqModels,
            systemPrompt,
            messages,
          );
          break;
        }

        case "openai": {
          const openaiModels = await discoverOpenAIModels(userApiKey);
          result = await callOpenAICompatible(
            "https://api.openai.com/v1",
            userApiKey,
            openaiModels,
            systemPrompt,
            messages,
          );
          break;
        }

        case "anthropic": {
          const anthropicModels = await discoverAnthropicModels(userApiKey);
          result = await callAnthropic(
            userApiKey,
            anthropicModels,
            systemPrompt,
            messages,
          );
          break;
        }

        case "custom": {
          const baseUrl = (
            providerConfig?.customEndpoint?.trim() ||
            "https://openrouter.ai/api/v1"
          ).replace(/\/+$/, "");
          const customModels = [providerConfig?.model?.trim() || "gpt-4o-mini"];
          result = await callOpenAICompatible(
            baseUrl,
            userApiKey,
            customModels,
            systemPrompt,
            messages,
          );
          break;
        }
      }

      if (result.text) {
        return NextResponse.json({
          text: result.text,
        });
      }

      return NextResponse.json(
        {
          error: formatFriendlyAiError(result.error, provider),
          needsApiKey: true,
        },
        { status: 400 },
      );
    }

    // ── BRANCH 2: Server-side Gemini Key ──
    const serverGeminiKey = process.env.GEMINI_API_KEY?.trim();
    if (!userApiKey && serverGeminiKey) {
      const serverResult = await callGemini(
        serverGeminiKey,
        systemPrompt,
        messages,
      );
      if (serverResult.text) {
        return NextResponse.json({
          text: serverResult.text,
        });
      }
    }

    // ── BRANCH 3: Built-in Free Live AI Service (Pollinations) ──
    const formattedMessages = [
      { role: "system", content: systemPrompt },
      ...messages.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.content,
      })),
    ];

    try {
      const polRes = await fetch("https://text.pollinations.ai/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: formattedMessages,
          model: "openai-fast",
          temperature: 0.6,
        }),
        signal: AbortSignal.timeout(75000),
      });

      const raw = await polRes.text();

      if (
        polRes.status === 402 ||
        raw.includes("Free limit reached") ||
        raw.includes("1 reply every 45 seconds")
      ) {
        return NextResponse.json({
          text: cleanMarkdownContent(
            `> ⏳ **Free AI Cooldown Active**\n>\n> The shared free AI tier allows **1 reply every 45 seconds per IP** to prevent server overload.\n>\n> **How to continue**:\n> - Please wait ~30 seconds and click **Retry** below.\n> - Or connect a free API key (Google Gemini, OpenAI, Groq, or Claude) in **AI Settings** for instantaneous, zero-delay responses.`,
          ),
        });
      }

      if (
        polRes.ok &&
        raw &&
        raw.trim() &&
        !raw.startsWith("<!DOCTYPE") &&
        raw.length > 20
      ) {
        return NextResponse.json({
          text: cleanMarkdownContent(raw),
        });
      }
    } catch (pollinationErr: any) {
      console.warn("Free AI service request failed:", pollinationErr?.message);
    }

    return NextResponse.json(
      {
        error:
          "The free AI revision service timed out or is temporarily overloaded. Please wait a few seconds and click Retry, or add an API key (Google Gemini, OpenAI, Claude, or Groq) in AI Settings for instantaneous replies.",
      },
      { status: 503 },
    );
  } catch (err: any) {
    console.error("Revision chat error:", err);
    return NextResponse.json(
      {
        error:
          err.message ||
          "Unable to complete revision query. Please check your network connection or try again.",
      },
      { status: 500 },
    );
  }
}
