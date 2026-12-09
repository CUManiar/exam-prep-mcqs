import {
  RevisionContext,
  RevisionMessage,
  RevisionProvider,
  RevisionProviderConfig,
} from "./types";

export type { RevisionProvider, RevisionProviderConfig };

const REVISION_CONFIG_KEY = "upsc_revision_llm_config";
const REVISION_VAULT_KEY = "upsc_revision_keys_vault";
const LAST_PROVIDER_KEY = "upsc_revision_last_provider";
const CUSTOM_META_KEY = "upsc_revision_custom_meta";

/** Provider display metadata for the settings UI */
export const PROVIDER_INFO: Record<
  string,
  {
    label: string;
    description: string;
    icon: string;
    keyPlaceholder: string;
    keyGetUrl: string;
    keyGetLabel: string;
  }
> = {
  gemini: {
    label: "Google Gemini",
    description:
      "Free tier available. High-yield syllabus analysis & case laws.",
    icon: "✦",
    keyPlaceholder: "Paste AIzaSy... here",
    keyGetUrl: "https://aistudio.google.com/app/apikey",
    keyGetLabel: "Google AI Studio",
  },
  groq: {
    label: "Groq Cloud",
    description: "Free tier available. Blazing fast inference (300+ tok/s).",
    icon: "⚡",
    keyPlaceholder: "Paste gsk_... here",
    keyGetUrl: "https://console.groq.com/keys",
    keyGetLabel: "Groq Console",
  },
  openai: {
    label: "OpenAI (ChatGPT)",
    description: "Deep reasoning & multi-dimensional conceptual analysis.",
    icon: "◎",
    keyPlaceholder: "Paste sk-... here",
    keyGetUrl: "https://platform.openai.com/api-keys",
    keyGetLabel: "OpenAI Platform",
  },
  anthropic: {
    label: "Anthropic (Claude)",
    description: "Nuanced, articulate long-form UPSC answer frameworks.",
    icon: "◈",
    keyPlaceholder: "Paste sk-ant-... here",
    keyGetUrl: "https://console.anthropic.com/settings/keys",
    keyGetLabel: "Anthropic Console",
  },
  custom: {
    label: "Custom / General",
    description:
      "Any OpenAI-compatible provider (OpenRouter, DeepSeek, Mistral, local).",
    icon: "⚙",
    keyPlaceholder: "Paste your API key here",
    keyGetUrl: "https://openrouter.ai/keys",
    keyGetLabel: "OpenRouter / Provider Console",
  },
};

import { buildAdaptiveSystemPrompt } from "./revision/promptBuilder";

export function getUpscRevisionSystemPrompt(context?: RevisionContext): string {
  return buildAdaptiveSystemPrompt(context);
}

const STORAGE_VAULT_SALT = "upsc_candidate_priv_vault_v1";

/** Obfuscates any JSON-serializable payload so plain API keys are never stored in localStorage */
function obfuscatePayload(payload: unknown): string {
  const raw = JSON.stringify(payload);
  let str = "";
  for (let i = 0; i < raw.length; i++) {
    str += String.fromCharCode(
      raw.charCodeAt(i) ^
        STORAGE_VAULT_SALT.charCodeAt(i % STORAGE_VAULT_SALT.length),
    );
  }
  return "sec_v1:" + btoa(encodeURIComponent(str));
}

/** Decodes obfuscated payload from localStorage (supports legacy formats for seamless migration) */
function deobfuscatePayload<T>(data: string): {
  value: T | null;
  wasLegacy: boolean;
} {
  try {
    if (data.startsWith("sec_v1:")) {
      const b64 = data.slice(7);
      const str = decodeURIComponent(atob(b64));
      let raw = "";
      for (let i = 0; i < str.length; i++) {
        raw += String.fromCharCode(
          str.charCodeAt(i) ^
            STORAGE_VAULT_SALT.charCodeAt(i % STORAGE_VAULT_SALT.length),
        );
      }
      return { value: JSON.parse(raw) as T, wasLegacy: false };
    }
    // Migrate legacy unencrypted JSON or plain base64-encoded JSON
    try {
      return { value: JSON.parse(data) as T, wasLegacy: true };
    } catch {
      return { value: JSON.parse(atob(data)) as T, wasLegacy: true };
    }
  } catch {
    return { value: null, wasLegacy: false };
  }
}

function getCustomMetaFromStorage(): {
  customName?: string;
  customEndpoint?: string;
  model?: string;
} {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(CUSTOM_META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return {
      customName: parsed?.customName || undefined,
      customEndpoint: parsed?.customEndpoint || undefined,
      model: parsed?.model || undefined,
    };
  } catch {
    return {};
  }
}

export function getLastSelectedProvider(): RevisionProvider {
  if (typeof window === "undefined") return "gemini";
  try {
    const saved = localStorage.getItem(LAST_PROVIDER_KEY);
    if (
      saved === "gemini" ||
      saved === "groq" ||
      saved === "openai" ||
      saved === "anthropic" ||
      saved === "custom"
    ) {
      return saved;
    }
  } catch {}
  return "gemini";
}

function setLastSelectedProvider(provider: RevisionProvider): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LAST_PROVIDER_KEY, provider);
  } catch {}
}

function buildConfigForProvider(
  provider: RevisionProvider,
  apiKey: string,
): RevisionProviderConfig {
  if (provider === "custom") {
    const meta = getCustomMetaFromStorage();
    return {
      provider: "custom",
      apiKey,
      customName: meta.customName || "Custom",
      customEndpoint: meta.customEndpoint,
      model: meta.model,
    };
  }
  return { provider, apiKey };
}

export function getRevisionConfig(): RevisionProviderConfig | null {
  if (typeof window === "undefined") return null;
  try {
    let config: RevisionProviderConfig | null = null;
    const raw = localStorage.getItem(REVISION_CONFIG_KEY);
    if (raw) {
      const decoded = deobfuscatePayload<RevisionProviderConfig>(raw);
      config = decoded.value;
      if (config && decoded.wasLegacy) {
        localStorage.setItem(REVISION_CONFIG_KEY, obfuscatePayload(config));
      }
    }

    // If active config is valid and has an apiKey, return it immediately
    if (config?.apiKey?.trim() && config?.provider) {
      setLastSelectedProvider(config.provider);
      return config;
    }

    // Fallback: Hydrate from obfuscated vault using the last selected provider first
    const vault = getProviderVault();
    const preferred = config?.provider || getLastSelectedProvider();
    if (vault[preferred]?.trim()) {
      const hydrated = buildConfigForProvider(
        preferred,
        vault[preferred].trim(),
      );
      localStorage.setItem(REVISION_CONFIG_KEY, obfuscatePayload(hydrated));
      return hydrated;
    }

    const fallbackOrder: RevisionProvider[] = [
      "gemini",
      "groq",
      "openai",
      "anthropic",
      "custom",
    ];
    for (const p of fallbackOrder) {
      if (vault[p]?.trim()) {
        const hydrated = buildConfigForProvider(p, vault[p].trim());
        localStorage.setItem(REVISION_CONFIG_KEY, obfuscatePayload(hydrated));
        setLastSelectedProvider(p);
        return hydrated;
      }
    }

    return config;
  } catch {
    return null;
  }
}

export function getProviderVault(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(REVISION_VAULT_KEY);
    const vault: Record<string, string> = {};
    let needsMigration = false;
    if (raw) {
      const decoded = deobfuscatePayload<Record<string, string>>(raw);
      if (decoded.value && typeof decoded.value === "object") {
        Object.assign(vault, decoded.value);
        needsMigration = decoded.wasLegacy;
      }
    }
    const rawConfig = localStorage.getItem(REVISION_CONFIG_KEY);
    if (rawConfig) {
      const decodedConfig =
        deobfuscatePayload<RevisionProviderConfig>(rawConfig);
      const active = decodedConfig.value;
      if (active?.provider && active?.apiKey) {
        vault[active.provider] = active.apiKey;
      }
    }
    if (needsMigration && Object.keys(vault).length > 0) {
      localStorage.setItem(REVISION_VAULT_KEY, obfuscatePayload(vault));
    }
    return vault;
  } catch {
    return {};
  }
}

export function saveProviderKey(provider: string, apiKey: string): void {
  if (typeof window === "undefined") return;
  try {
    const vault = getProviderVault();
    vault[provider] = apiKey;
    localStorage.setItem(REVISION_VAULT_KEY, obfuscatePayload(vault));
  } catch (e) {
    console.warn("Failed to save provider key to vault:", e);
  }
}

export function removeProviderKey(provider: string): void {
  if (typeof window === "undefined") return;
  try {
    const vault = getProviderVault();
    delete vault[provider];
    localStorage.setItem(REVISION_VAULT_KEY, obfuscatePayload(vault));
  } catch (e) {
    console.warn("Failed to remove provider key from vault:", e);
  }
}

export function switchActiveProvider(
  newProvider: RevisionProvider | string,
): RevisionProviderConfig | null {
  if (typeof window === "undefined") return null;
  const target = newProvider as RevisionProvider;
  setLastSelectedProvider(target);
  const vault = getProviderVault();
  const key = vault[target];
  if (!key) return null;
  const config = buildConfigForProvider(target, key);
  saveRevisionConfig(config);
  return config;
}

export function saveRevisionConfig(config: RevisionProviderConfig): void {
  if (typeof window === "undefined") return;
  try {
    const secured = obfuscatePayload(config);
    localStorage.setItem(REVISION_CONFIG_KEY, secured);
    setLastSelectedProvider(config.provider);
    saveProviderKey(config.provider, config.apiKey);
    window.dispatchEvent(
      new CustomEvent("upsc-ai-config-changed", { detail: config }),
    );
  } catch (e) {
    console.warn("Failed to securely store revision config:", e);
  }
}

export function clearRevisionConfig(providerToClear?: string): void {
  if (typeof window === "undefined") return;
  if (providerToClear) {
    removeProviderKey(providerToClear);
    const raw = localStorage.getItem(REVISION_CONFIG_KEY);
    if (raw) {
      const current = deobfuscatePayload<RevisionProviderConfig>(raw).value;
      if (current?.provider === providerToClear) {
        localStorage.removeItem(REVISION_CONFIG_KEY);
      }
    }
  } else {
    localStorage.removeItem(REVISION_CONFIG_KEY);
  }
  window.dispatchEvent(
    new CustomEvent("upsc-ai-config-changed", { detail: getRevisionConfig() }),
  );
}

export function formatFriendlyAiError(
  rawError?: string | null,
  provider?: RevisionProvider | string,
  status?: number,
): string {
  const providerLabel =
    (provider && PROVIDER_INFO[provider]?.label) ||
    (provider ? String(provider).toUpperCase() : "AI provider");
  const msg = (rawError || "").trim();
  const lower = msg.toLowerCase();

  if (
    status === 401 ||
    status === 403 ||
    lower.includes("api key not valid") ||
    lower.includes("api_key_invalid") ||
    lower.includes("invalid api key") ||
    lower.includes("incorrect api key") ||
    lower.includes("authentication failed") ||
    lower.includes("unauthorized") ||
    lower.includes("invalid x-api-key") ||
    lower.includes("permission denied")
  ) {
    return `Your ${providerLabel} key didn't work or may have expired. Please double-check the key or paste a new one in AI Provider Settings.`;
  }

  if (
    lower.includes("insufficient_quota") ||
    lower.includes("billing") ||
    lower.includes("credit") ||
    lower.includes("exceeded your current quota") ||
    lower.includes("payment required") ||
    status === 402
  ) {
    return `Your ${providerLabel} account has run out of credits. Switch to a free option like Google Gemini or Groq in AI Provider Settings.`;
  }

  if (
    status === 429 ||
    lower.includes("rate limit") ||
    lower.includes("too many requests") ||
    lower.includes("resource_exhausted") ||
    lower.includes("quota")
  ) {
    return `${providerLabel} is busy or hit its free limit for this minute. Wait 30–60 seconds and try again, or switch providers.`;
  }

  if (
    status === 404 ||
    lower.includes("model_not_found") ||
    lower.includes("not found") ||
    lower.includes("does not exist")
  ) {
    return `The selected ${providerLabel} model isn't available for this key. Try another provider or check your Custom Model ID.`;
  }

  if (
    lower.includes("timeout") ||
    lower.includes("timed out") ||
    lower.includes("aborted")
  ) {
    return `${providerLabel} took too long to reply. Please try again in a few seconds.`;
  }

  if (
    lower.includes("failed to fetch") ||
    lower.includes("network") ||
    lower.includes("econnrefused") ||
    lower.includes("enotfound") ||
    lower.includes("fetch failed")
  ) {
    return `Couldn't reach ${providerLabel}. Please check your internet connection and try again.`;
  }

  if (status && status >= 500) {
    return `${providerLabel} is having a temporary hiccup right now. Please try again shortly or switch providers.`;
  }

  return (
    msg ||
    `Something went wrong with ${providerLabel}. Please try again or switch providers in AI Settings.`
  );
}

async function validateApiKeyDirectFallback(
  provider: RevisionProvider,
  key: string,
  options?: { customEndpoint?: string; model?: string },
): Promise<{ valid: boolean; error?: string; model?: string } | null> {
  try {
    if (provider === "gemini") {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`,
        { signal: AbortSignal.timeout(12000) },
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        return {
          valid: false,
          error: formatFriendlyAiError(
            err.error?.message,
            "gemini",
            res.status,
          ),
        };
      }
      const data = await res.json().catch(() => ({}));
      const usable = (data.models || [])
        .filter((m: any) =>
          m.supportedGenerationMethods?.includes("generateContent"),
        )
        .map((m: any) => String(m.name || "").replace(/^models\//, ""));
      return {
        valid: usable.length > 0,
        model: usable[0] || "gemini-2.0-flash",
        ...(usable.length === 0
          ? { error: "No text-generation models enabled on this key." }
          : {}),
      };
    }

    if (provider === "groq" || provider === "openai" || provider === "custom") {
      const base =
        provider === "groq"
          ? "https://api.groq.com/openai/v1"
          : provider === "openai"
            ? "https://api.openai.com/v1"
            : (
                options?.customEndpoint?.trim() ||
                "https://openrouter.ai/api/v1"
              ).replace(/\/+$/, "");
      const res = await fetch(`${base}/models`, {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        return {
          valid: false,
          error: formatFriendlyAiError(
            err.error?.message,
            provider,
            res.status,
          ),
        };
      }
      const data = await res.json().catch(() => ({}));
      return {
        valid: true,
        model:
          options?.model?.trim() || data?.data?.[0]?.id || "connected-model",
      };
    }
  } catch {
    return null;
  }
  return null;
}

export async function validateApiKey(
  provider: RevisionProvider,
  apiKey: string,
  options?: { customEndpoint?: string; model?: string; customName?: string },
): Promise<{ valid: boolean; error?: string; model?: string }> {
  const key = apiKey?.trim();
  if (!key) {
    return { valid: false, error: "API key cannot be empty." };
  }

  try {
    const res = await fetch("/api/revision/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider,
        apiKey: key,
        customEndpoint: options?.customEndpoint?.trim() || undefined,
        model: options?.model?.trim() || undefined,
        customName: options?.customName?.trim() || undefined,
      }),
      signal: AbortSignal.timeout(9000),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.valid) {
      return {
        valid: false,
        error: formatFriendlyAiError(
          data.error,
          provider,
          res.ok ? undefined : res.status,
        ),
      };
    }

    return {
      valid: true,
      model: data.model,
    };
  } catch (err: any) {
    // Fallback to direct browser validation when /api/revision/validate is unreachable
    const fallback = await validateApiKeyDirectFallback(provider, key, options);
    if (fallback) return fallback;

    return {
      valid: false,
      error: formatFriendlyAiError(
        err?.name === "TimeoutError" ? "Request timed out" : err?.message,
        provider,
      ),
    };
  }
}

export interface RevisionApiError extends Error {
  needsApiKey?: boolean;
}

export interface RevisionQueryResponse {
  text: string;
  clearInvalidKey?: boolean;
  keyNotice?: string;
}

/**
 * Unescapes literal backslash sequences often returned by LLM APIs
 * (\n, \r\n, \", \t) into real whitespace and formatting.
 */
export function cleanMarkdownContent(raw: string): string {
  if (!raw) return "";
  let text = raw;

  // Unescape backslash sequences often returned by LLM APIs
  if (text.includes("\\n")) {
    text = text
      .replace(/\\\\n/g, "\n")
      .replace(/\\r\\n/g, "\n")
      .replace(/\\n/g, "\n");
  }
  if (text.includes("\\r")) {
    text = text.replace(/\\r/g, "\n");
  }

  // CRITICAL: DO NOT replace \t if followed by a letter (\times, \theta, \tau, \text, \to, \tan, etc.)
  // Only replace \t followed by whitespace or at line ends
  text = text.replace(/\\t(?=[\s\t,;.)\]}]|$)/g, "  ");

  // Fix escaped quotes
  if (text.includes('\\"')) {
    text = text.replace(/\\"/g, '"');
  }

  // Ensure markdown headings have a space after '#' (e.g. "###Heading" -> "### Heading")
  text = text.replace(/^(#{1,4})([^\s#])/gm, "$1 $2");

  // Clean meta-boilerplate headers if produced by LLM
  text = text.replace(/^>\s*(Target Audience|Format):[^\n]*\n?/gim, "");

  // Prevent degenerate runaway number counting loops (e.g. 1, 2, 3... 500)
  text = text.replace(
    /(\b\d{1,4}\s*,\s*){12,}(\b\d{1,4}\b)/g,
    "Key relevant provisions",
  );

  return text;
}

import {
  getCachedRevisionResponse,
  setCachedRevisionResponse,
} from "./revision/cache";
import { pruneRevisionMessages } from "./revision/promptPruner";

export async function sendRevisionQuery(
  messages: RevisionMessage[],
  context: RevisionContext,
  config?: RevisionProviderConfig | null,
  options?: { signal?: AbortSignal; skipCache?: boolean },
): Promise<RevisionQueryResponse> {
  const lastUserMsg = messages[messages.length - 1]?.content || "";

  // 1. Check cache for quick hit
  if (!options?.skipCache && messages.length === 1 && lastUserMsg) {
    const cached = getCachedRevisionResponse(
      lastUserMsg,
      context.stage,
      context.format,
    );
    if (cached) {
      return { text: cached };
    }
  }

  // 2. Prune message history to conserve context tokens
  const pruned = pruneRevisionMessages(messages);

  const res = await fetch("/api/revision/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: options?.signal,
    body: JSON.stringify({
      messages: pruned,
      context,
      providerConfig: config,
    }),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    const err: RevisionApiError = new Error(
      errData.error ||
        `Revision API returned error ${res.status}: ${res.statusText}`,
    );
    err.needsApiKey = Boolean(errData.needsApiKey);
    throw err;
  }

  const data = await res.json();
  if (data.error) {
    throw new Error(data.error);
  }

  if (!data.text || !data.text.trim()) {
    throw new Error("No response generated. Please retry.");
  }

  // 3. Cache response
  if (messages.length === 1 && lastUserMsg && data.text) {
    setCachedRevisionResponse(
      lastUserMsg,
      data.text,
      context.stage,
      context.format,
    );
  }

  return {
    text: data.text,
    clearInvalidKey: Boolean(data.clearInvalidKey),
    keyNotice: data.keyNotice,
  };
}
