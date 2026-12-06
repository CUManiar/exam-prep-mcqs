import { createClient, SupabaseClient, User } from "@supabase/supabase-js";
import { SyllabusItem } from "../types";
import { VocabCard } from "../vocabTypes";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

const globalObj = (typeof window !== "undefined" ? window : globalThis) as any;
let cachedBrowserClient: SupabaseClient | null =
  globalObj.__supabase_singleton__ || null;

export function getSupabaseClient(): SupabaseClient | null {
  if (typeof window === "undefined") {
    if (!supabaseUrl || !supabaseAnonKey) return null;
    if (globalObj.__supabase_server_singleton__) {
      return globalObj.__supabase_server_singleton__;
    }
    const serverClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    globalObj.__supabase_server_singleton__ = serverClient;
    return serverClient;
  }

  if (cachedBrowserClient) return cachedBrowserClient;
  if (globalObj.__supabase_singleton__) {
    cachedBrowserClient = globalObj.__supabase_singleton__;
    return cachedBrowserClient;
  }

  if (!supabaseUrl || !supabaseAnonKey) return null;

  try {
    cachedBrowserClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
    globalObj.__supabase_singleton__ = cachedBrowserClient;
    return cachedBrowserClient;
  } catch {
    return null;
  }
}

export interface UserProfile {
  id: string;
  email: string;
  full_name?: string;
  is_pro: boolean;
  pro_purchased_at?: string;
  razorpay_payment_id?: string;
  hidden_paper_ids?: string[];
  only_custom_papers?: boolean;
  custom_syllabus?: SyllabusItem[];
  custom_syllabus_markdown?: string;
  vocab_cards?: VocabCard[];
  mains_sessions?: any[];
  revision_sessions?: any[];
}

export async function getCurrentUser(): Promise<User | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  try {
    // Prefer non-expired local session to avoid an extra auth round-trip on every load
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      session?.user &&
      session.expires_at &&
      session.expires_at > nowSec + 60
    ) {
      return session.user;
    }

    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user) return null;
    return user;
  } catch {
    return null;
  }
}

/** Returns the current Supabase access token for authenticated API requests. */
export async function getAuthHeaders(): Promise<Record<string, string>> {
  const supabase = getSupabaseClient();
  if (!supabase) return {};
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      return { Authorization: `Bearer ${session.access_token}` };
    }
  } catch {
    // Ignore session lookup errors
  }
  return {};
}

export async function getUserProfile(
  userId: string,
): Promise<UserProfile | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  try {
    const [{ data, error }, { data: syllabusRows }] = await Promise.all([
      supabase
        .from("profiles")
        .select(
          "id, email, full_name, is_pro, pro_purchased_at, razorpay_payment_id, hidden_paper_ids, only_custom_papers, custom_syllabus_markdown",
        )
        .eq("id", userId)
        .maybeSingle(),
      supabase
        .from("syllabus_topics")
        .select(
          "id, parent_id, title, due_date, completed, sort_order, topic_key, updated_at",
        )
        .eq("user_id", userId)
        .order("sort_order", { ascending: true }),
    ]);

    if (error || !data) return null;
    const profile = data as UserProfile;

    if (Array.isArray(syllabusRows) && syllabusRows.length > 0) {
      profile.custom_syllabus = syllabusRows.map((row) => ({
        id: row.id,
        parentId: row.parent_id ?? null,
        title: row.title,
        dueDate: row.due_date ?? undefined,
        completed: Boolean(row.completed),
        order: row.sort_order ?? 0,
        topicKey: row.topic_key ?? undefined,
        createdAt: row.updated_at || new Date().toISOString(),
        updatedAt: row.updated_at || new Date().toISOString(),
      }));
    }

    return profile;
  } catch {
    return null;
  }
}

export async function updateUserProStatus(
  userId: string,
  paymentId?: string,
): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;
  try {
    const { error } = await supabase
      .from("profiles")
      .update({
        is_pro: true,
        pro_purchased_at: new Date().toISOString(),
        razorpay_payment_id: paymentId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", userId);

    return !error;
  } catch {
    return false;
  }
}
