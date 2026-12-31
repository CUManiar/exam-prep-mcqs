import { NextRequest, NextResponse } from "next/server";
import { RevisionProviderConfig } from "../../../lib/types";
import { getAuthenticatedUser } from "@/lib/apiSecurity";
import { resolveServerProviderConfig } from "@/lib/serverAiSettings";
import {
  fetchUserVocabCardsFromSupabase,
  saveUserVocabCardsToSupabase,
} from "../../../lib/supabase";
import {
  discoverAnthropicModels,
  discoverGeminiModels,
  discoverGroqModels,
  discoverOpenAIModels,
  extractSuggestedReplacementModel,
  parseJsonFromText,
} from "../../../lib/aiProviders";

export const runtime = "nodejs";

/** Low-level caller for Gemini */
async function callGeminiRaw(
  apiKey: string,
  prompt: string,
  temperature: number = 0.4,
): Promise<string> {
  const discovered = await discoverGeminiModels(apiKey);
  const candidateModels = Array.from(new Set(discovered));

  let lastError = "";

  const geminiQueue = candidateModels.slice(0, 8);
  const triedGemini = new Set<string>();
  while (geminiQueue.length > 0 && triedGemini.size < 8) {
    const rawModel = geminiQueue.shift()!;
    if (triedGemini.has(rawModel)) continue;
    triedGemini.add(rawModel);
    const cleanModel = rawModel.replace(/^models\//, "");
    const endpoints = [
      `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:generateContent?key=${apiKey}`,
      `https://generativelanguage.googleapis.com/v1/models/${cleanModel}:generateContent?key=${apiKey}`,
    ];

    for (const url of endpoints) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              temperature,
              maxOutputTokens: 1000,
              responseMimeType: "application/json",
            },
          }),
          signal: AbortSignal.timeout(30000),
        });

        if (res.ok) {
          const data = await res.json();
          const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
          if (text.trim()) return text;
        } else {
          const errJson = await res.json().catch(() => ({}));
          lastError = errJson.error?.message || `HTTP ${res.status}`;
          const replacement = extractSuggestedReplacementModel(lastError);
          if (replacement && !triedGemini.has(replacement)) {
            geminiQueue.unshift(replacement);
          }

          // If responseMimeType is rejected with 400 Bad Request, retry without it
          if (
            res.status === 400 &&
            (lastError.toLowerCase().includes("responsemimetype") ||
              lastError.toLowerCase().includes("json"))
          ) {
            const retryRes = await fetch(url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [{ role: "user", parts: [{ text: prompt }] }],
                generationConfig: {
                  temperature,
                  maxOutputTokens: 1000,
                },
              }),
              signal: AbortSignal.timeout(30000),
            });
            if (retryRes.ok) {
              const retryData = await retryRes.json();
              const retryText =
                retryData.candidates?.[0]?.content?.parts?.[0]?.text || "";
              if (retryText.trim()) return retryText;
            }
          }
        }
      } catch (e: any) {
        lastError = e?.message || "Gemini connection error";
      }
    }
  }

  throw new Error(
    `Google Gemini Error: ${lastError || "Failed to generate response"}`,
  );
}

/** Low-level caller for OpenAI-compatible providers (Groq, OpenAI) with candidate model fallback */
async function callOpenAICompatibleWithFallback(
  baseUrl: string,
  apiKey: string,
  candidateModels: string[],
  prompt: string,
  temperature: number = 0.4,
): Promise<string> {
  let lastError = "";

  for (const model of candidateModels) {
    try {
      // First try with JSON format
      let res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: prompt }],
          temperature,
          max_tokens: 1000,
          response_format: { type: "json_object" },
        }),
        signal: AbortSignal.timeout(20000),
      });

      // If rejected due to response_format not supported, retry model without response_format
      if (res.status === 400) {
        const errJson = await res
          .clone()
          .json()
          .catch(() => ({}));
        const errMsg = (errJson.error?.message || "").toLowerCase();
        if (
          errMsg.includes("response_format") ||
          errMsg.includes("json_object") ||
          errMsg.includes("json mode")
        ) {
          res = await fetch(`${baseUrl}/chat/completions`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model,
              messages: [{ role: "user", content: prompt }],
              temperature,
              max_tokens: 1000,
            }),
            signal: AbortSignal.timeout(20000),
          });
        }
      }

      if (res.ok) {
        const data = await res.json();
        const content = data.choices?.[0]?.message?.content || "";
        if (content.trim()) return content;
      } else {
        const errData = await res.json().catch(() => ({}));
        lastError = errData.error?.message || `HTTP ${res.status}`;
        console.warn(`Model ${model} on ${baseUrl} failed: ${lastError}`);
      }
    } catch (e: any) {
      lastError = e?.message || "Connection timed out";
    }
  }

  throw new Error(lastError || "All candidate models failed");
}

/** Caller for Anthropic Claude */
async function callAnthropicRaw(
  apiKey: string,
  candidateModels: string[],
  prompt: string,
  temperature: number = 0.4,
): Promise<string> {
  let lastError = "";
  for (const model of candidateModels.slice(0, 8)) {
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
          max_tokens: 1000,
          temperature,
        }),
        signal: AbortSignal.timeout(25000),
      });

      if (res.ok) {
        const data = await res.json();
        const rawText = data.content?.[0]?.text || "";
        if (rawText.trim()) return rawText;
      } else {
        const errData = await res.json().catch(() => ({}));
        lastError = errData.error?.message || `HTTP ${res.status}`;
      }
    } catch (e: any) {
      lastError = e?.message || "Anthropic connection timed out";
    }
  }
  throw new Error(lastError || "Anthropic failed to respond");
}

/** Free Pollinations fallback */
async function callFreePollinations(
  prompt: string,
  temperature: number = 0.4,
): Promise<string> {
  let lastStatus: number | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch("https://text.pollinations.ai/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [
          {
            role: "system",
            content:
              "You are an expert tutor. Always respond ONLY with valid JSON.",
          },
          { role: "user", content: prompt },
        ],
        model: "openai-fast",
        temperature,
      }),
      signal: AbortSignal.timeout(45000),
    });

    lastStatus = res.status;
    const raw = await res.text();
    if (res.ok && raw && raw.trim() && !raw.startsWith("<!DOCTYPE")) {
      return raw;
    }

    const transient =
      res.status === 429 ||
      res.status === 502 ||
      res.status === 503 ||
      res.status === 504;
    if (!transient || attempt === 1) break;
    await new Promise((r) => setTimeout(r, 600));
  }
  const err = new Error(
    `Free AI service is temporarily busy${lastStatus ? ` (HTTP ${lastStatus})` : ""}. Add a Gemini/Groq/OpenAI API key in Profile & Settings for reliable generation.`,
  );
  (err as any).status = 503;
  throw err;
}

async function executePrompt(
  prompt: string,
  providerConfig?: RevisionProviderConfig | null,
  temperature: number = 0.4,
): Promise<string> {
  const userApiKey = providerConfig?.apiKey?.trim();
  const provider = providerConfig?.provider;

  // 1. If user has a configured provider with an API key, use it directly.
  // DO NOT fall back to free/busy AI if the user's connected provider is set!
  if (userApiKey && provider) {
    if (provider === "gemini") {
      return await callGeminiRaw(userApiKey, prompt, temperature);
    }
    if (provider === "groq") {
      const discovered = await discoverGroqModels(userApiKey);
      const candidates = Array.from(
        new Set(
          [providerConfig?.model, ...discovered].filter(Boolean) as string[],
        ),
      );
      return await callOpenAICompatibleWithFallback(
        "https://api.groq.com/openai/v1",
        userApiKey,
        candidates,
        prompt,
        temperature,
      );
    }
    if (provider === "openai") {
      const discovered = await discoverOpenAIModels(userApiKey);
      const candidates = Array.from(
        new Set(
          [providerConfig?.model, ...discovered].filter(Boolean) as string[],
        ),
      );
      return await callOpenAICompatibleWithFallback(
        "https://api.openai.com/v1",
        userApiKey,
        candidates,
        prompt,
        temperature,
      );
    }
    if (provider === "anthropic") {
      const discovered = await discoverAnthropicModels(userApiKey);
      const candidates = Array.from(
        new Set(
          [providerConfig?.model, ...discovered].filter(Boolean) as string[],
        ),
      );
      return await callAnthropicRaw(
        userApiKey,
        candidates,
        prompt,
        temperature,
      );
    }
    if (provider === "custom") {
      const baseUrl = (
        providerConfig?.customEndpoint?.trim() || "https://openrouter.ai/api/v1"
      ).replace(/\/+$/, "");
      const candidates = [providerConfig?.model?.trim() || "gpt-4o-mini"];
      return await callOpenAICompatibleWithFallback(
        baseUrl,
        userApiKey,
        candidates,
        prompt,
        temperature,
      );
    }
  }

  // 2. Server-side Google/Gemini Key
  const serverGeminiKey =
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim() ||
    process.env.GOOGLE_AI_KEY?.trim();
  if (serverGeminiKey) {
    return await callGeminiRaw(serverGeminiKey, prompt, temperature);
  }

  // 3. If user selected a custom provider but no API key was provided
  if (provider && !userApiKey) {
    throw new Error(
      `Your ${provider === "gemini" ? "Google Gemini" : provider.toUpperCase()} API key is missing or not active. Please open Profile & Settings to configure your key.`,
    );
  }

  // 4. Free AI Service (only for guest users with no custom provider or key)
  return await callFreePollinations(prompt, temperature);
}

export async function GET(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401 },
      );
    }
    const cards = await fetchUserVocabCardsFromSupabase(user.id);
    return NextResponse.json({
      ok: true,
      cards,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err.message },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      action,
      word,
      wordsList = [],
      sentence,
      providerConfig: rawProviderConfig,
      meaning = "",
      avoidSentence = "",
      avoidSentences = [],
      theme = "",
    } = body;
    const providerConfig = await resolveServerProviderConfig(
      req,
      rawProviderConfig,
    );

    if (!action) {
      return NextResponse.json({ error: "Missing action." }, { status: 400 });
    }

    // 0. ACTION: SYNC (Save/Update user vocab cards in Supabase)
    if (action === "sync") {
      const user = await getAuthenticatedUser(req);
      if (!user) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      const { cards } = body;
      if (Array.isArray(cards)) {
        await saveUserVocabCardsToSupabase(user.id, cards);
        return NextResponse.json({ success: true, cards });
      }
      return NextResponse.json(
        { error: "Invalid cards array." },
        { status: 400 },
      );
    }

    // 1. ACTION: ENRICH (Student entered ONLY the word -> make flashcard)
    if (action === "enrich") {
      if (!word || !word.trim()) {
        return NextResponse.json(
          { error: "Please provide a word." },
          { status: 400 },
        );
      }

      const prompt = `You are an expert vocabulary coach and cognitive memory specialist for serious students preparing for competitive exams (UPSC CSE, GRE, academic & editorial writing).
The student has provided the word: "${word.trim()}".
Make it practical, visually structured, and unforgettable using Dual Coding (vivid mental imagery) and Etymology/Root clues. NEVER write generic filler like "Link X with core root to recall" or "The policy paper underscored the significance of X".

Respond ONLY with a JSON object in this exact format:
{
  "word": "${word.trim()}",
  "partOfSpeech": "noun | verb | adjective | adverb",
  "phonetic": "Clear syllable pronunciation guide, e.g. 'hi-JEM-uh-nee' or 'uh-FEM-er-ul'",
  "meaning": "Start with a 2-5 word simple everyday meaning, then a dash and a plain, relatable explanation as if explaining to a friend (e.g. 'Bubbly energy or fizz — like a freshly opened soda fizzing up, or a person or room buzzing with lively excitement.').",
  "memoryHook": "A vivid, concrete visual scene, wordplay, or sound-alike story that locks the meaning in memory.",
  "rootBreakdown": "Concise etymology or word parts, e.g. 'Greek ephēmeros (epi = on + hēmera = day → lasting only a day)'",
  "example": "A natural, authentic sentence demonstrating how the word is actually used in a high-scoring editorial or GS essay.",
  "synonyms": ["synonym1", "synonym2", "synonym3"],
  "antonyms": ["antonym1", "antonym2"],
  "collocations": ["natural phrase 1", "natural phrase 2"],
  "nuanceTip": "1 short sentence on register/tone or common usage pitfall (e.g. 'Formal; usually carries a critical tone')."
}`;

      const raw = await executePrompt(prompt, providerConfig);
      const parsed = parseJsonFromText(raw);
      return NextResponse.json({ success: true, data: parsed });
    }

    // 2. ACTION: GENERATE PRACTICE (Statement with blank for word identification)
    if (action === "generate_practice") {
      if (!word || !word.trim()) {
        return NextResponse.json(
          { error: "Please provide a word." },
          { status: 400 },
        );
      }

      const DOMAINS = [
        "Public Policy, Bureaucracy & Governance",
        "Judicial Precedents & Constitutional Rulings",
        "Geopolitical Strategy, Bilateral Diplomacy & Treaties",
        "Macroeconomic Reforms, Fiscal Policy & Markets",
        "Societal Transformation, Civil Rights & Ethical Debates",
        "Environmental Governance, Biodiversity & Climate Crises",
        "Scientific Innovation, Research Rigor & Bioethics",
        "Historical Statecraft, Reform Movements & Independence",
        "Philosophical Ethics, Epistemology & Public Morality",
        "Editorial Commentary, Investigative Journalism & Analysis",
      ];

      const STYLES = [
        "analytical editorial critique",
        "academic and scholarly prose",
        "civil services policy briefing style",
        "parliamentary debate discourse",
        "socio-historical inquiry",
      ];

      const selectedDomain =
        theme && theme.trim()
          ? theme.trim()
          : DOMAINS[Math.floor(Math.random() * DOMAINS.length)];
      const selectedStyle = STYLES[Math.floor(Math.random() * STYLES.length)];

      const allAvoidSentences = Array.from(
        new Set([avoidSentence, ...avoidSentences].filter(Boolean)),
      );

      const avoidBlock =
        allAvoidSentences.length > 0
          ? `\nCRITICAL VARIATION MANDATE:\nDo NOT use, repeat, or paraphrase any of these previously generated sentences or their specific scenarios:\n${allAvoidSentences
              .map((s) => `- "${s}"`)
              .join(
                "\n",
              )}\nYou MUST generate an entirely fresh, original, and distinct scenario.`
          : "";

      const prompt = `You are a distinguished vocabulary test examiner for competitive examinations (UPSC CSE, GRE, Advanced English).
Target word: "${word.trim()}"
${meaning ? `Meaning: "${meaning.trim()}"` : ""}
Context Domain: ${selectedDomain}
Stylistic Tone: ${selectedStyle}
Pool of student's other vocabulary words: ${JSON.stringify(wordsList.slice(0, 20))}
${avoidBlock}

TASK REQUIREMENTS:
1. Compose a sophisticated, context-rich sentence set in "${selectedDomain}" (${selectedStyle}).
2. The sentence MUST have a single blank represented as "_____" where "${word.trim()}" fits naturally, accurately, and uniquely.
3. The sentence must provide subtle, intelligent contextual clues (such as contrasting ideas, causality, or descriptive precision) allowing a sharp student to deduce the correct word.
4. Provide 4 multiple choice options: exactly 1 correct answer ("${word.trim()}") and 3 believable, high-level distractors of the same part of speech.
5. Provide a subtle 1-sentence hint pointing to the tonal or thematic nuance required without stating the word itself.

Respond ONLY with a JSON object in this exact format:
{
  "word": "${word.trim()}",
  "statementWithBlank": "A sophisticated sentence with _____ where the target word belongs.",
  "options": ["Option 1", "Option 2", "Option 3", "Option 4"],
  "hint": "A subtle context hint about the tone or nuance needed."
}`;

      const raw = await executePrompt(prompt, providerConfig, 0.85);
      const parsed = parseJsonFromText(raw);
      if (!parsed) {
        throw new Error("Could not parse structured response from AI.");
      }

      if (Array.isArray(parsed.options)) {
        // Ensure the target word is included
        const hasWord = parsed.options.some(
          (o: string) => o.toLowerCase() === word.toLowerCase(),
        );
        let finalOptions = [...parsed.options];
        if (!hasWord) {
          finalOptions[0] = word;
        }

        // Deduplicate case-insensitively
        const seenWords = new Set<string>();
        finalOptions = finalOptions.filter((opt: string) => {
          const lower = opt.toLowerCase();
          if (seenWords.has(lower)) return false;
          seenWords.add(lower);
          return true;
        });

        // Fill up to 4 options from wordsList if needed
        const pool = wordsList.filter(
          (w: string) =>
            w.toLowerCase() !== word.toLowerCase() &&
            !seenWords.has(w.toLowerCase()),
        );
        for (const distractor of pool) {
          if (finalOptions.length >= 4) break;
          finalOptions.push(distractor);
          seenWords.add(distractor.toLowerCase());
        }

        // Shuffle options with Fisher-Yates so target word is not predictably positioned
        for (let i = finalOptions.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [finalOptions[i], finalOptions[j]] = [
            finalOptions[j],
            finalOptions[i],
          ];
        }
        parsed.options = finalOptions.slice(0, 4);
      }

      return NextResponse.json({ success: true, data: parsed });
    }

    // 3. ACTION: EVALUATE SENTENCE (Student wrote a sentence from their word)
    if (action === "evaluate_sentence") {
      if (!word || !sentence) {
        return NextResponse.json(
          { error: "Missing word or sentence." },
          { status: 400 },
        );
      }

      const prompt = `The student was challenged to form an original sentence using the word "${word.trim()}".
Student's submitted sentence:
"${sentence.trim()}"

Evaluate the student's sentence kindly and constructively:
1. Is it used naturally and accurately? (isNatural: boolean)
2. Friendly 1-2 sentence feedback explaining what was good or what nuance was missed.
3. A polished, elegant version of their sentence (improvedSentence).

Respond ONLY with a JSON object in this exact format:
{
  "isNatural": true,
  "feedback": "Great usage! You used it accurately to convey...",
  "improvedSentence": "A refined version of their sentence with enhanced vocabulary or phrasing."
}`;

      const raw = await executePrompt(prompt, providerConfig);
      const parsed = parseJsonFromText(raw);
      return NextResponse.json({ success: true, data: parsed });
    }

    // 4. ACTION: EVALUATE MASTERY CHECK (Cross-check meaning, example sentences, synonyms, antonyms)
    if (action === "evaluate_mastery_check") {
      const {
        meaningAnswer = "",
        exampleSentence = "",
        exampleSentences = [],
        synonymAntonymAnswer = "",
        synonymsAnswer = "",
        antonymsAnswer = "",
        cardMeaning = "",
      } = body;

      const sentencesList = Array.isArray(exampleSentences)
        ? exampleSentences.map((s: any) => String(s).trim()).filter(Boolean)
        : [];
      const formattedSentences =
        sentencesList.length > 0
          ? sentencesList
              .map((s: string, i: number) => `${i + 1}. ${s}`)
              .join("\n")
          : String(exampleSentence).trim();

      const synStr = String(synonymsAnswer).trim();
      const antStr = String(antonymsAnswer).trim();
      const formattedSynAnt =
        synStr || antStr
          ? `Synonyms: ${synStr || "None"} | Antonyms: ${antStr || "None"}`
          : String(synonymAntonymAnswer).trim();

      if (
        !word ||
        (!String(meaningAnswer).trim() &&
          !formattedSentences &&
          !formattedSynAnt)
      ) {
        return NextResponse.json(
          { error: "Please fill in your responses before submitting." },
          { status: 400 },
        );
      }

      const prompt = `Evaluate whether a student has truly mastered the vocabulary word "${word.trim()}"${cardMeaning ? ` (Reference meaning: ${String(cardMeaning).trim()})` : ""}.

Student's responses:
1. Meaning in own words: "${String(meaningAnswer).trim()}"
2. Original example sentences:
${formattedSentences}
3. Synonyms & Antonyms: "${formattedSynAnt}"

Assess strictly but fairly:
- Did they state the core meaning accurately?
- Did they use the word naturally and contextually across their example sentences?
- Did they provide valid synonyms and antonyms?
Set "passed": true ONLY if all parts demonstrate genuine understanding (scorePct >= 70).

Respond ONLY with a JSON object in this exact format:
{
  "passed": true,
  "scorePct": 85,
  "feedback": "Concise 2-3 sentence evaluation covering meaning, sentence usage, synonyms, and antonyms.",
  "corrections": "Optional tip if anything was imprecise or missing."
}`;

      const raw = await executePrompt(prompt, providerConfig);
      const parsed = parseJsonFromText(raw);
      return NextResponse.json({ success: true, data: parsed });
    }

    // Instant search-only meaning lookup (does NOT create a card).
    // Uses free Dictionary API first for speed and zero-key reliability.
    if (action === "quick_meaning") {
      const targetWord = String(word || "").trim();
      if (!targetWord) {
        return NextResponse.json(
          { error: "Please enter a word to look up." },
          { status: 400 },
        );
      }

      try {
        const dictRes = await fetch(
          `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(targetWord.toLowerCase())}`,
          { signal: AbortSignal.timeout(5000) },
        );
        if (dictRes.ok) {
          const dictJson = await dictRes.json();
          const entry = Array.isArray(dictJson) ? dictJson[0] : null;
          const firstMeaning = entry?.meanings?.[0];
          const firstDef = firstMeaning?.definitions?.[0];
          if (firstDef?.definition) {
            const syns = Array.from(
              new Set([
                ...(firstMeaning?.synonyms || []),
                ...(firstDef?.synonyms || []),
              ]),
            ).slice(0, 2);
            const ants = Array.from(
              new Set([
                ...(firstMeaning?.antonyms || []),
                ...(firstDef?.antonyms || []),
              ]),
            ).slice(0, 2);
            return NextResponse.json({
              success: true,
              data: {
                word: entry?.word || targetWord,
                oneWord: syns[0] || firstMeaning?.partOfSpeech || "",
                meaning: String(firstDef.definition),
                partOfSpeech: firstMeaning?.partOfSpeech || "",
                phonetic: entry?.phonetic || "",
                example: firstDef?.example || "",
                synonyms: syns,
                antonyms: ants,
              },
            });
          }
        }
      } catch {
        // Fall through to AI fallback
      }

      const prompt = `Explain the word or phrase "${targetWord}" so someone understands it instantly.
Respond ONLY with valid JSON:
{
  "word": "${targetWord}",
  "oneWord": "single closest everyday synonym",
  "meaning": "one short, plain everyday sentence",
  "partOfSpeech": "noun/verb/adj/etc",
  "example": "one short natural sentence",
  "synonyms": ["synonym1", "synonym2"],
  "antonyms": ["antonym1", "antonym2"]
}`;
      const raw = await executePrompt(prompt, providerConfig, 0.2);
      const parsed = parseJsonFromText(raw);
      if (!parsed?.meaning) {
        return NextResponse.json(
          { error: `Could not find a meaning for "${targetWord}".` },
          { status: 404 },
        );
      }
      return NextResponse.json({ success: true, data: parsed });
    }

    return NextResponse.json({ error: "Invalid action." }, { status: 400 });
  } catch (err: any) {
    const status =
      typeof err?.status === "number" && err.status >= 400 && err.status < 600
        ? err.status
        : 500;
    console.error("Vocab API error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to process vocabulary request." },
      { status },
    );
  }
}
