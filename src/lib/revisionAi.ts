import {
  RevisionContext,
  RevisionMessage,
  RevisionProvider,
  RevisionProviderConfig,
} from "./types";
import { getAuthHeaders } from "./supabase/client";

export type { RevisionProvider, RevisionProviderConfig };

const REVISION_CONFIG_KEY = "upsc_revision_llm_config";
const REVISION_VAULT_KEY = "upsc_revision_keys_vault";
const LAST_PROVIDER_KEY = "upsc_revision_last_provider";
const CUSTOM_META_KEY = "upsc_revision_custom_meta";

let activeAiUserId: string | null = null;

function scopedKey(base: string, userId?: string | null): string {
  const uid = userId !== undefined ? userId : activeAiUserId;
  return uid ? `${base}_${uid}` : base;
}

export function setActiveAiConfigUserId(userId?: string | null): void {
  activeAiUserId = userId || null;
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("upsc-ai-config-changed", {
        detail: getRevisionConfig(),
      }),
    );
  }
}

export interface SyncedAiSettings {
  activeProvider: RevisionProvider;
  /** Masked previews only (never plaintext API keys). */
  maskedKeys?: Record<string, string>;
  configuredProviders?: RevisionProvider[];
  /** Legacy field support during migration only. */
  keys?: Record<string, string>;
  customName?: string;
  customEndpoint?: string;
  customModel?: string;
  updatedAt?: string;
}

export const CLOUD_KEY_SENTINEL = "__cloud_key__";

export function isMaskedOrSentinelKey(key?: string | null): boolean {
  if (!key) return true;
  const trimmed = key.trim();
  return (
    !trimmed ||
    trimmed === CLOUD_KEY_SENTINEL ||
    trimmed.includes("••••") ||
    trimmed.includes("****")
  );
}

export type AiSyncStatus = "idle" | "syncing" | "synced" | "error";

let lastAiSyncStatus: AiSyncStatus = "idle";
let lastAiSyncError: string | null = null;

export function getAiSyncStatus(): {
  status: AiSyncStatus;
  error: string | null;
} {
  return { status: lastAiSyncStatus, error: lastAiSyncError };
}

function emitAiSyncStatus(status: AiSyncStatus, error: string | null = null) {
  lastAiSyncStatus = status;
  lastAiSyncError = error;
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("upsc-ai-sync-status", { detail: { status, error } }),
    );
  }
}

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
    const raw =
      localStorage.getItem(scopedKey(CUSTOM_META_KEY)) ||
      (!activeAiUserId ? localStorage.getItem(CUSTOM_META_KEY) : null);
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

export function saveCustomMetaToStorage(meta: {
  customName?: string;
  customEndpoint?: string;
  model?: string;
}): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      scopedKey(CUSTOM_META_KEY),
      JSON.stringify({
        customName: meta.customName || "",
        customEndpoint: meta.customEndpoint || "",
        model: meta.model || "",
      }),
    );
  } catch {}
}

export function getLastSelectedProvider(): RevisionProvider {
  if (typeof window === "undefined") return "gemini";
  try {
    const saved =
      localStorage.getItem(scopedKey(LAST_PROVIDER_KEY)) ||
      (!activeAiUserId ? localStorage.getItem(LAST_PROVIDER_KEY) : null);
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
    localStorage.setItem(scopedKey(LAST_PROVIDER_KEY), provider);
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

function readLocalLegacyAiSettings(): {
  activeProvider: RevisionProvider;
  keys: Record<string, string>;
  customName?: string;
  customEndpoint?: string;
  customModel?: string;
} | null {
  if (typeof window === "undefined") return null;
  try {
    const keys: Record<string, string> = {};
    const legacyVaultRaw = localStorage.getItem(REVISION_VAULT_KEY);
    if (legacyVaultRaw) {
      const decoded =
        deobfuscatePayload<Record<string, string>>(legacyVaultRaw);
      if (decoded.value && typeof decoded.value === "object") {
        for (const [k, v] of Object.entries(decoded.value)) {
          if (typeof v === "string" && v.trim()) keys[k] = v.trim();
        }
      }
    }
    const legacyCfgRaw = localStorage.getItem(REVISION_CONFIG_KEY);
    let activeProvider: RevisionProvider = "gemini";
    let customName: string | undefined;
    let customEndpoint: string | undefined;
    let customModel: string | undefined;
    if (legacyCfgRaw) {
      const decoded =
        deobfuscatePayload<RevisionProviderConfig>(legacyCfgRaw);
      if (decoded.value?.provider) {
        activeProvider = decoded.value.provider;
        if (decoded.value.apiKey?.trim()) {
          keys[decoded.value.provider] = decoded.value.apiKey.trim();
        }
        if (decoded.value.provider === "custom") {
          customName = decoded.value.customName;
          customEndpoint = decoded.value.customEndpoint;
          customModel = decoded.value.model;
        }
      }
    }
    const lastProv = localStorage.getItem(LAST_PROVIDER_KEY);
    if (
      lastProv === "gemini" ||
      lastProv === "groq" ||
      lastProv === "openai" ||
      lastProv === "anthropic" ||
      lastProv === "custom"
    ) {
      activeProvider = lastProv;
    }
    const legacyMetaRaw = localStorage.getItem(CUSTOM_META_KEY);
    if (legacyMetaRaw) {
      const parsed = JSON.parse(legacyMetaRaw);
      customName = customName || parsed?.customName || undefined;
      customEndpoint = customEndpoint || parsed?.customEndpoint || undefined;
      customModel = customModel || parsed?.model || undefined;
    }
    if (Object.keys(keys).length === 0) return null;
    return {
      activeProvider,
      keys,
      customName,
      customEndpoint,
      customModel,
    };
  } catch {
    return null;
  }
}

function applyAiSettingsToLocalCache(
  userId: string | null,
  settings: SyncedAiSettings | null,
): void {
  if (typeof window === "undefined") return;
  const cfgKey = scopedKey(REVISION_CONFIG_KEY, userId);
  const vaultKey = scopedKey(REVISION_VAULT_KEY, userId);
  const lastProvKey = scopedKey(LAST_PROVIDER_KEY, userId);
  const metaKey = scopedKey(CUSTOM_META_KEY, userId);

  if (!settings) {
    localStorage.removeItem(cfgKey);
    localStorage.removeItem(vaultKey);
    localStorage.removeItem(lastProvKey);
    localStorage.removeItem(metaKey);
    return;
  }

  // Use masked previews from server (never store plaintext keys from cloud responses)
  const keys: Record<string, string> = {};
  if (settings.maskedKeys && typeof settings.maskedKeys === "object") {
    for (const [k, v] of Object.entries(settings.maskedKeys)) {
      if (typeof v === "string" && v.trim()) {
        keys[k] = v.trim();
      }
    }
  } else if (Array.isArray(settings.configuredProviders)) {
    for (const p of settings.configuredProviders) {
      keys[p] = CLOUD_KEY_SENTINEL;
    }
  } else if (settings.keys && typeof settings.keys === "object") {
    for (const [k, v] of Object.entries(settings.keys)) {
      if (typeof v === "string" && v.trim()) {
        keys[k] = CLOUD_KEY_SENTINEL;
      }
    }
  }
  localStorage.setItem(vaultKey, obfuscatePayload(keys));
  localStorage.setItem(lastProvKey, settings.activeProvider || "gemini");
  localStorage.setItem(
    metaKey,
    JSON.stringify({
      customName: settings.customName || "",
      customEndpoint: settings.customEndpoint || "",
      model: settings.customModel || "",
    }),
  );

  const preferred = settings.activeProvider || "gemini";
  const activeKey = keys[preferred]?.trim();
  if (activeKey) {
    const cfg: RevisionProviderConfig =
      preferred === "custom"
        ? {
            provider: "custom",
            apiKey: activeKey,
            customName: settings.customName || "Custom",
            customEndpoint: settings.customEndpoint,
            model: settings.customModel,
          }
        : { provider: preferred, apiKey: activeKey };
    localStorage.setItem(cfgKey, obfuscatePayload(cfg));
  } else {
    const fallbackOrder: RevisionProvider[] = [
      "gemini",
      "groq",
      "openai",
      "anthropic",
      "custom",
    ];
    let hydrated = false;
    for (const p of fallbackOrder) {
      const k = keys[p]?.trim();
      if (k) {
        const cfg: RevisionProviderConfig =
          p === "custom"
            ? {
                provider: "custom",
                apiKey: k,
                customName: settings.customName || "Custom",
                customEndpoint: settings.customEndpoint,
                model: settings.customModel,
              }
            : { provider: p, apiKey: k };
        localStorage.setItem(cfgKey, obfuscatePayload(cfg));
        localStorage.setItem(lastProvKey, p);
        hydrated = true;
        break;
      }
    }
    if (!hydrated) {
      localStorage.removeItem(cfgKey);
    }
  }
}

function clearLegacyUnscopedAiKeys(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(REVISION_CONFIG_KEY);
    localStorage.removeItem(REVISION_VAULT_KEY);
    localStorage.removeItem(LAST_PROVIDER_KEY);
    localStorage.removeItem(CUSTOM_META_KEY);
  } catch {}
}

export async function pushAiSettingsToCloud(
  payload: {
    activeProvider?: RevisionProvider;
    keys?: Record<string, string>;
    removedProviders?: RevisionProvider[];
    customName?: string;
    customEndpoint?: string;
    customModel?: string;
  },
  userId?: string | null,
): Promise<boolean> {
  const uid = userId !== undefined ? userId : activeAiUserId;
  if (typeof window === "undefined" || !uid) return false;
  emitAiSyncStatus("syncing");
  try {
    const authHeaders = await getAuthHeaders();
    if (!authHeaders.Authorization) {
      emitAiSyncStatus("error", "Not authenticated");
      return false;
    }
    const res = await fetch("/api/ai-settings", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        ...authHeaders,
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      emitAiSyncStatus(
        "error",
        data.error || `Failed to sync AI settings (${res.status})`,
      );
      return false;
    }
    if (data.settings) {
      applyAiSettingsToLocalCache(uid, data.settings);
      if (uid === activeAiUserId) {
        window.dispatchEvent(
          new CustomEvent("upsc-ai-config-changed", {
            detail: getRevisionConfig(),
          }),
        );
      }
    }
    emitAiSyncStatus("synced");
    return true;
  } catch (err: any) {
    emitAiSyncStatus("error", err?.message || "AI settings sync failed");
    return false;
  }
}

export async function deleteAiSettingFromCloud(
  providerToClear?: string,
  userId?: string | null,
): Promise<boolean> {
  const uid = userId !== undefined ? userId : activeAiUserId;
  if (typeof window === "undefined" || !uid) return false;
  emitAiSyncStatus("syncing");
  try {
    const authHeaders = await getAuthHeaders();
    if (!authHeaders.Authorization) {
      emitAiSyncStatus("error", "Not authenticated");
      return false;
    }
    const qs = providerToClear
      ? `?provider=${encodeURIComponent(providerToClear)}`
      : "";
    const res = await fetch(`/api/ai-settings${qs}`, {
      method: "DELETE",
      headers: authHeaders,
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      emitAiSyncStatus(
        "error",
        data.error || `Failed to remove AI key from cloud (${res.status})`,
      );
      return false;
    }
    applyAiSettingsToLocalCache(uid, data.settings || null);
    if (uid === activeAiUserId) {
      window.dispatchEvent(
        new CustomEvent("upsc-ai-config-changed", {
          detail: getRevisionConfig(),
        }),
      );
    }
    emitAiSyncStatus("synced");
    return true;
  } catch (err: any) {
    emitAiSyncStatus("error", err?.message || "Failed to remove AI key");
    return false;
  }
}

/**
 * Pulls authoritative AI provider settings & encrypted API keys from Supabase.
 * If the user has never synced before and has local keys, backfills them once.
 */
export async function syncAiSettingsWithCloud(
  userId: string,
): Promise<RevisionProviderConfig | null> {
  if (typeof window === "undefined" || !userId) return getRevisionConfig();
  activeAiUserId = userId;
  emitAiSyncStatus("syncing");
  try {
    const authHeaders = await getAuthHeaders();
    if (!authHeaders.Authorization) {
      emitAiSyncStatus("error", "Not authenticated");
      return getRevisionConfig();
    }
    const res = await fetch("/api/ai-settings", {
      method: "GET",
      headers: authHeaders,
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      emitAiSyncStatus(
        "error",
        data.error || `Failed to load cloud AI settings (${res.status})`,
      );
      return getRevisionConfig();
    }

    const remoteSettings = data.settings as SyncedAiSettings | null;
    if (remoteSettings) {
      // Cloud is the authoritative source of truth for the account
      applyAiSettingsToLocalCache(userId, remoteSettings);
      // Remove legacy unscoped keys so switching accounts never leaks keys
      clearLegacyUnscopedAiKeys();
      emitAiSyncStatus("synced");
      const hydrated = getRevisionConfig();
      window.dispatchEvent(
        new CustomEvent("upsc-ai-config-changed", { detail: hydrated }),
      );
      return hydrated;
    }

    // First-time cloud backfill if this account has local keys (scoped or legacy)
    const scopedVault = getProviderVault();
    const scopedMeta = getCustomMetaFromStorage();
    const scopedKeys = Object.keys(scopedVault);
    const realKeysToPush: Record<string, string> = {};
    for (const [k, v] of Object.entries(scopedVault)) {
      if (!isMaskedOrSentinelKey(v)) realKeysToPush[k] = v;
    }
    if (Object.keys(realKeysToPush).length > 0) {
      const ok = await pushAiSettingsToCloud(
        {
          activeProvider: getLastSelectedProvider(),
          keys: realKeysToPush,
          customName: scopedMeta.customName,
          customEndpoint: scopedMeta.customEndpoint,
          customModel: scopedMeta.model,
        },
        userId,
      );
      if (ok) clearLegacyUnscopedAiKeys();
      return getRevisionConfig();
    }

    const legacy = readLocalLegacyAiSettings();
    if (legacy) {
      const ok = await pushAiSettingsToCloud(legacy, userId);
      if (ok) clearLegacyUnscopedAiKeys();
      return getRevisionConfig();
    }

    emitAiSyncStatus("synced");
    const current = getRevisionConfig();
    window.dispatchEvent(
      new CustomEvent("upsc-ai-config-changed", { detail: current }),
    );
    return current;
  } catch (err: any) {
    emitAiSyncStatus("error", err?.message || "Failed to sync AI settings");
    return getRevisionConfig();
  }
}

export function getRevisionConfig(): RevisionProviderConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const cfgKey = scopedKey(REVISION_CONFIG_KEY);
    let config: RevisionProviderConfig | null = null;
    const raw =
      localStorage.getItem(cfgKey) ||
      (!activeAiUserId ? localStorage.getItem(REVISION_CONFIG_KEY) : null);
    if (raw) {
      const decoded = deobfuscatePayload<RevisionProviderConfig>(raw);
      config = decoded.value;
      if (config && decoded.wasLegacy) {
        localStorage.setItem(cfgKey, obfuscatePayload(config));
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
      localStorage.setItem(cfgKey, obfuscatePayload(hydrated));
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
        localStorage.setItem(cfgKey, obfuscatePayload(hydrated));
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
    const vaultKey = scopedKey(REVISION_VAULT_KEY);
    const cfgKey = scopedKey(REVISION_CONFIG_KEY);
    const raw =
      localStorage.getItem(vaultKey) ||
      (!activeAiUserId ? localStorage.getItem(REVISION_VAULT_KEY) : null);
    const vault: Record<string, string> = {};
    let needsMigration = false;
    if (raw) {
      const decoded = deobfuscatePayload<Record<string, string>>(raw);
      if (decoded.value && typeof decoded.value === "object") {
        Object.assign(vault, decoded.value);
        needsMigration = decoded.wasLegacy;
      }
    }
    const rawConfig =
      localStorage.getItem(cfgKey) ||
      (!activeAiUserId ? localStorage.getItem(REVISION_CONFIG_KEY) : null);
    if (rawConfig) {
      const decodedConfig =
        deobfuscatePayload<RevisionProviderConfig>(rawConfig);
      const active = decodedConfig.value;
      if (active?.provider && active?.apiKey) {
        vault[active.provider] = active.apiKey;
      }
    }
    if (needsMigration && Object.keys(vault).length > 0) {
      localStorage.setItem(vaultKey, obfuscatePayload(vault));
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
    localStorage.setItem(
      scopedKey(REVISION_VAULT_KEY),
      obfuscatePayload(vault),
    );
  } catch (e) {
    console.warn("Failed to save provider key to vault:", e);
  }
}

export function removeProviderKey(
  provider: string,
  options?: { syncCloud?: boolean },
): void {
  if (typeof window === "undefined") return;
  try {
    const vault = getProviderVault();
    delete vault[provider];
    localStorage.setItem(
      scopedKey(REVISION_VAULT_KEY),
      obfuscatePayload(vault),
    );
    if (options?.syncCloud !== false && activeAiUserId) {
      void deleteAiSettingFromCloud(provider, activeAiUserId);
    }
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
    localStorage.setItem(scopedKey(REVISION_CONFIG_KEY), secured);
    setLastSelectedProvider(config.provider);
    saveProviderKey(config.provider, config.apiKey);
    if (config.provider === "custom") {
      saveCustomMetaToStorage({
        customName: config.customName,
        customEndpoint: config.customEndpoint,
        model: config.model,
      });
    }
    window.dispatchEvent(
      new CustomEvent("upsc-ai-config-changed", { detail: config }),
    );
    if (activeAiUserId) {
      void pushAiSettingsToCloud(
        {
          activeProvider: config.provider,
          keys: { [config.provider]: config.apiKey },
          ...(config.provider === "custom"
            ? {
                customName: config.customName,
                customEndpoint: config.customEndpoint,
                customModel: config.model,
              }
            : {}),
        },
        activeAiUserId,
      );
    }
  } catch (e) {
    console.warn("Failed to securely store revision config:", e);
  }
}

export function clearRevisionConfig(providerToClear?: string): void {
  if (typeof window === "undefined") return;
  const cfgKey = scopedKey(REVISION_CONFIG_KEY);
  if (providerToClear) {
    removeProviderKey(providerToClear, { syncCloud: false });
    const raw = localStorage.getItem(cfgKey);
    if (raw) {
      const current = deobfuscatePayload<RevisionProviderConfig>(raw).value;
      if (current?.provider === providerToClear) {
        localStorage.removeItem(cfgKey);
      }
    }
  } else {
    localStorage.removeItem(cfgKey);
    localStorage.removeItem(scopedKey(REVISION_VAULT_KEY));
  }
  if (activeAiUserId) {
    void deleteAiSettingFromCloud(providerToClear, activeAiUserId);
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

  const authHeaders = await getAuthHeaders();
  const res = await fetch("/api/revision/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders },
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
