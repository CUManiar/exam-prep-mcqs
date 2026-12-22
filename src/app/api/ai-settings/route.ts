import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/apiSecurity";
import {
  buildMaskedAiSettingsResponse,
  decryptAiKeys,
  encryptAiKeys,
  getAiSettingsAdminClient,
  isPlaceholderApiKey,
  sanitizeAiProvider,
} from "@/lib/serverAiSettings";
import { RevisionProvider } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

  const supabase = getAiSettingsAdminClient();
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

    // NEVER return plaintext API keys to the browser!
    return noStoreJson({
      ok: true,
      settings: buildMaskedAiSettingsResponse(data),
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

  const supabase = getAiSettingsAdminClient();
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

    const mergedKeys: Record<string, string> = decryptAiKeys(
      existing?.encrypted_payload,
    );

    if (Array.isArray(body.removedProviders)) {
      for (const p of body.removedProviders) {
        const provider = sanitizeAiProvider(p);
        if (provider) delete mergedKeys[provider];
      }
    }

    if (body.keys && typeof body.keys === "object") {
      for (const [rawProvider, rawKey] of Object.entries(body.keys)) {
        const provider = sanitizeAiProvider(rawProvider);
        if (!provider) continue;
        if (typeof rawKey === "string" && !isPlaceholderApiKey(rawKey)) {
          mergedKeys[provider] = rawKey.trim();
        }
      }
    }

    const activeProvider =
      sanitizeAiProvider(body.activeProvider) ||
      sanitizeAiProvider(existing?.active_provider) ||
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

    const encryptedPayload = encryptAiKeys(mergedKeys);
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

    // NEVER return plaintext API keys to the browser!
    return noStoreJson({
      ok: true,
      settings: buildMaskedAiSettingsResponse({
        active_provider: activeProvider,
        encrypted_payload: encryptedPayload,
        custom_name: customName,
        custom_endpoint: customEndpoint,
        custom_model: customModel,
        updated_at: updatedAt,
      }),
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

  const supabase = getAiSettingsAdminClient();
  if (!supabase) {
    return noStoreJson(
      { ok: false, error: "Supabase admin client is not configured." },
      500,
    );
  }

  try {
    const providerParam = sanitizeAiProvider(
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

    const mergedKeys = decryptAiKeys(existing.encrypted_payload);
    delete mergedKeys[providerParam];

    const fallbackProvider =
      existing.active_provider === providerParam
        ? ((Object.keys(mergedKeys)[0] as RevisionProvider) || "gemini")
        : sanitizeAiProvider(existing.active_provider) || "gemini";

    const encryptedPayload = encryptAiKeys(mergedKeys);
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
      settings: buildMaskedAiSettingsResponse({
        active_provider: fallbackProvider,
        encrypted_payload: encryptedPayload,
        custom_name: existing.custom_name,
        custom_endpoint: existing.custom_endpoint,
        custom_model: existing.custom_model,
        updated_at: updatedAt,
      }),
    });
  } catch (err: any) {
    return noStoreJson(
      { ok: false, error: err?.message || "Failed to delete AI settings" },
      500,
    );
  }
}
