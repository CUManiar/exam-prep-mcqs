import crypto from "crypto";
import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getAuthenticatedUser } from "./apiSecurity";
import { RevisionProvider, RevisionProviderConfig } from "./types";

export const VALID_AI_PROVIDERS = new Set<RevisionProvider>([
  "gemini",
  "groq",
  "openai",
  "anthropic",
  "custom",
]);

export const CLOUD_KEY_SENTINEL = "__cloud_key__";

export function isPlaceholderApiKey(key?: string | null): boolean {
  if (!key) return true;
  const trimmed = key.trim();
  if (!trimmed) return true;
  return (
    trimmed === CLOUD_KEY_SENTINEL ||
    trimmed.includes("••••") ||
    trimmed.includes("****")
  );
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 10) return "••••••••";
  return `${trimmed.slice(0, 4)}••••••••${trimmed.slice(-4)}`;
}

export function sanitizeAiProvider(value: unknown): RevisionProvider | undefined {
  if (
    typeof value === "string" &&
    VALID_AI_PROVIDERS.has(value as RevisionProvider)
  ) {
    return value as RevisionProvider;
  }
  return undefined;
}

export function getAiSettingsAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function getEncryptionKey(): Buffer | null {
  const secret =
    process.env.AI_SETTINGS_ENCRYPTION_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_JWT_SECRET;
  if (!secret) return null;
  return crypto.createHash("sha256").update(secret).digest();
}

export function encryptAiKeys(keys: Record<string, string>): string {
  const encKey = getEncryptionKey();
  if (!encKey) {
    throw new Error("Server encryption key is not configured.");
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encKey, iv);
  const plaintext = JSON.stringify(keys);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `enc_v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptAiKeys(payload?: string | null): Record<string, string> {
  if (!payload || !payload.startsWith("enc_v1:")) return {};
  const encKey = getEncryptionKey();
  if (!encKey) return {};
  try {
    const [, ivB64, tagB64, dataB64] = payload.split(":");
    if (!ivB64 || !tagB64 || !dataB64) return {};
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      encKey,
      Buffer.from(ivB64, "base64"),
    );
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64")),
      decipher.final(),
    ]).toString("utf8");
    const parsed = JSON.parse(decrypted);
    if (!parsed || typeof parsed !== "object") return {};
    const sanitized: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (
        VALID_AI_PROVIDERS.has(k as RevisionProvider) &&
        typeof v === "string"
      ) {
        const trimmed = v.trim();
        if (trimmed) sanitized[k] = trimmed;
      }
    }
    return sanitized;
  } catch {
    return {};
  }
}

export function buildMaskedAiSettingsResponse(row: {
  active_provider?: string | null;
  encrypted_payload?: string | null;
  custom_name?: string | null;
  custom_endpoint?: string | null;
  custom_model?: string | null;
  updated_at?: string | null;
}) {
  const realKeys = decryptAiKeys(row.encrypted_payload);
  const maskedKeys: Record<string, string> = {};
  const configuredProviders: RevisionProvider[] = [];
  for (const [provider, rawKey] of Object.entries(realKeys)) {
    const p = sanitizeAiProvider(provider);
    if (p && rawKey) {
      configuredProviders.push(p);
      maskedKeys[p] = maskApiKey(rawKey);
    }
  }
  return {
    activeProvider: sanitizeAiProvider(row.active_provider) || "gemini",
    configuredProviders,
    maskedKeys,
    customName: row.custom_name || undefined,
    customEndpoint: row.custom_endpoint || undefined,
    customModel: row.custom_model || undefined,
    updatedAt: row.updated_at || new Date().toISOString(),
  };
}

/**
 * Resolves the real API key strictly on the server for an authenticated request.
 * If the client sent a placeholder/masked key (or no key), loads the user's
 * decrypted key from Supabase `user_ai_settings` — so real keys never leave the server.
 */
export async function resolveServerProviderConfig(
  req: NextRequest,
  incoming?: RevisionProviderConfig | null,
): Promise<RevisionProviderConfig | null> {
  if (incoming?.apiKey && !isPlaceholderApiKey(incoming.apiKey)) {
    return incoming;
  }

  const user = await getAuthenticatedUser(req);
  if (!user) {
    return incoming?.provider && !isPlaceholderApiKey(incoming.apiKey)
      ? incoming
      : null;
  }

  const supabase = getAiSettingsAdminClient();
  if (!supabase) return null;

  try {
    const { data, error } = await supabase
      .from("user_ai_settings")
      .select(
        "active_provider, encrypted_payload, custom_name, custom_endpoint, custom_model",
      )
      .eq("user_id", user.id)
      .maybeSingle();

    if (error || !data) return null;

    const realKeys = decryptAiKeys(data.encrypted_payload);
    const desiredProvider =
      sanitizeAiProvider(incoming?.provider) ||
      sanitizeAiProvider(data.active_provider) ||
      "gemini";

    const chosenKey = realKeys[desiredProvider]?.trim();
    if (chosenKey) {
      return {
        provider: desiredProvider,
        apiKey: chosenKey,
        ...(desiredProvider === "custom"
          ? {
              customName: incoming?.customName || data.custom_name || "Custom",
              customEndpoint:
                incoming?.customEndpoint || data.custom_endpoint || undefined,
              model: incoming?.model || data.custom_model || undefined,
            }
          : incoming?.model
            ? { model: incoming.model }
            : {}),
      };
    }

    return null;
  } catch {
    return null;
  }
}
