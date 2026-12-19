import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/apiSecurity";
import { RevisionProvider } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_PROVIDERS = new Set<RevisionProvider>([
  "gemini",
  "groq",
  "openai",
  "anthropic",
  "custom",
]);

function getAdminClient() {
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

function encryptKeys(keys: Record<string, string>): string {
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

function decryptKeys(payload?: string | null): Record<string, string> {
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
      if (VALID_PROVIDERS.has(k as RevisionProvider) && typeof v === "string") {
        const trimmed = v.trim();
        if (trimmed) sanitized[k] = trimmed;
      }
    }
    return sanitized;
  } catch {
    return {};
  }
}

function sanitizeProvider(value: unknown): RevisionProvider | undefined {
  if (typeof value === "string" && VALID_PROVIDERS.has(value as RevisionProvider)) {
    return value as RevisionProvider;
  }
  return undefined;
}

function sanitizeString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 500) : null;
}

function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
    },
  });
}

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) return unauthorizedResponse();

  const supabase = getAdminClient();
  if (!supabase) {
    return noStoreJson(
      { ok: false, error: "Supabase admin client is not configured." },
      500,
    );
  }

  try {
    const { data, error } = await supabase
      .from("user_ai_settings")
      .select(
        "active_provider, encrypted_payload, custom_name, custom_endpoint, custom_model, updated_at",
      )
      .eq("user_id", user.id)
      .maybeSingle();

    if (error) {
      return noStoreJson({ ok: false, error: error.message }, 500);
    }

    if (!data) {
      return noStoreJson({ ok: true, settings: null });
    }

    const keys = decryptKeys(data.encrypted_payload);
    return noStoreJson({
      ok: true,
      settings: {
        activeProvider: sanitizeProvider(data.active_provider) || "gemini",
        keys,
        customName: data.custom_name || undefined,
        customEndpoint: data.custom_endpoint || undefined,
        customModel: data.custom_model || undefined,
        updatedAt: data.updated_at,
      },
    });
  } catch (err: any) {
    return noStoreJson(
      { ok: false, error: err?.message || "Failed to load AI settings" },
      500,
    );
  }
}

export async function PUT(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) return unauthorizedResponse();

  const supabase = getAdminClient();
  if (!supabase) {
    return noStoreJson(
      { ok: false, error: "Supabase admin client is not configured." },
      500,
    );
  }

  try {
    const body = await req.json().catch(() => ({}));

    const { data: existing, error: fetchError } = await supabase
      .from("user_ai_settings")
      .select(
        "active_provider, encrypted_payload, custom_name, custom_endpoint, custom_model",
      )
      .eq("user_id", user.id)
      .maybeSingle();

    if (fetchError) {
      return noStoreJson({ ok: false, error: fetchError.message }, 500);
    }

    const mergedKeys: Record<string, string> = decryptKeys(
      existing?.encrypted_payload,
    );

    // Apply explicit key removals first so deletions propagate across devices
    if (Array.isArray(body.removedProviders)) {
      for (const p of body.removedProviders) {
        const provider = sanitizeProvider(p);
        if (provider) delete mergedKeys[provider];
      }
    }

    // Merge incoming keys (never wiping unrelated providers)
    if (body.keys && typeof body.keys === "object") {
      for (const [rawProvider, rawKey] of Object.entries(body.keys)) {
        const provider = sanitizeProvider(rawProvider);
        if (!provider) continue;
        if (typeof rawKey === "string") {
          const trimmed = rawKey.trim();
          if (trimmed) {
            mergedKeys[provider] = trimmed;
          }
        }
      }
    }

    const activeProvider =
      sanitizeProvider(body.activeProvider) ||
      sanitizeProvider(existing?.active_provider) ||
      "gemini";

    const customName =
      body.customName !== undefined
        ? sanitizeString(body.customName)
        : (existing?.custom_name ?? null);
    const customEndpoint =
      body.customEndpoint !== undefined
        ? sanitizeString(body.customEndpoint)
        : (existing?.custom_endpoint ?? null);
    const customModel =
      body.customModel !== undefined
        ? sanitizeString(body.customModel)
        : (existing?.custom_model ?? null);

    const encryptedPayload = encryptKeys(mergedKeys);
    const updatedAt = new Date().toISOString();

    const { error: upsertError } = await supabase
      .from("user_ai_settings")
      .upsert(
        {
          user_id: user.id,
          active_provider: activeProvider,
          encrypted_payload: encryptedPayload,
          custom_name: customName,
          custom_endpoint: customEndpoint,
          custom_model: customModel,
          updated_at: updatedAt,
        },
        { onConflict: "user_id" },
      );

    if (upsertError) {
      return noStoreJson({ ok: false, error: upsertError.message }, 500);
    }

    return noStoreJson({
      ok: true,
      settings: {
        activeProvider,
        keys: mergedKeys,
        customName: customName || undefined,
        customEndpoint: customEndpoint || undefined,
        customModel: customModel || undefined,
        updatedAt,
      },
    });
  } catch (err: any) {
    return noStoreJson(
      { ok: false, error: err?.message || "Failed to save AI settings" },
      500,
    );
  }
}

export async function DELETE(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) return unauthorizedResponse();

  const supabase = getAdminClient();
  if (!supabase) {
    return noStoreJson(
      { ok: false, error: "Supabase admin client is not configured." },
      500,
    );
  }

  try {
    const providerParam = sanitizeProvider(
      req.nextUrl.searchParams.get("provider"),
    );

    if (!providerParam) {
      const { error } = await supabase
        .from("user_ai_settings")
        .delete()
        .eq("user_id", user.id);
      if (error) return noStoreJson({ ok: false, error: error.message }, 500);
      return noStoreJson({ ok: true, settings: null });
    }

    const { data: existing, error: fetchError } = await supabase
      .from("user_ai_settings")
      .select(
        "active_provider, encrypted_payload, custom_name, custom_endpoint, custom_model",
      )
      .eq("user_id", user.id)
      .maybeSingle();

    if (fetchError) {
      return noStoreJson({ ok: false, error: fetchError.message }, 500);
    }
    if (!existing) {
      return noStoreJson({ ok: true, settings: null });
    }

    const mergedKeys = decryptKeys(existing.encrypted_payload);
    delete mergedKeys[providerParam];

    const fallbackProvider =
      existing.active_provider === providerParam
        ? ((Object.keys(mergedKeys)[0] as RevisionProvider) || "gemini")
        : sanitizeProvider(existing.active_provider) || "gemini";

    const encryptedPayload = encryptKeys(mergedKeys);
    const updatedAt = new Date().toISOString();

    const { error: upsertError } = await supabase
      .from("user_ai_settings")
      .update({
        active_provider: fallbackProvider,
        encrypted_payload: encryptedPayload,
        updated_at: updatedAt,
      })
      .eq("user_id", user.id);

    if (upsertError) {
      return noStoreJson({ ok: false, error: upsertError.message }, 500);
    }

    return noStoreJson({
      ok: true,
      settings: {
        activeProvider: fallbackProvider,
        keys: mergedKeys,
        customName: existing.custom_name || undefined,
        customEndpoint: existing.custom_endpoint || undefined,
        customModel: existing.custom_model || undefined,
        updatedAt,
      },
    });
  } catch (err: any) {
    return noStoreJson(
      { ok: false, error: err?.message || "Failed to delete AI settings" },
      500,
    );
  }
}
