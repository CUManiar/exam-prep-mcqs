import { ReviewRating, VocabCard, VocabSRS } from "./vocabTypes";
import { saveUserVocabCardsToSupabase, getUserProfile } from "./supabase";

const VOCAB_STORAGE_KEY = "exam_prep_vocab_cards_v1";

function getStorageKey(userId?: string): string {
  return userId ? `${VOCAB_STORAGE_KEY}_${userId}` : VOCAB_STORAGE_KEY;
}

export function getTodayString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Merge two vocab card arrays without duplicates (case-insensitive by word), keeping newest & mastered */
export function mergeVocabCards(
  local: VocabCard[],
  remote: VocabCard[],
): VocabCard[] {
  const map = new Map<string, VocabCard>();

  // Add remote first
  for (const card of remote) {
    if (card && card.word) {
      map.set(card.word.trim().toLowerCase(), card);
    }
  }

  // Merge local
  for (const card of local) {
    if (!card || !card.word) continue;
    const key = card.word.trim().toLowerCase();
    const existing = map.get(key);
    if (!existing) {
      map.set(key, card);
    } else {
      // Keep whichever has mastered = true, or whichever is newer
      map.set(key, {
        ...existing,
        ...card,
        mastered: existing.mastered || card.mastered,
        createdAt: existing.createdAt || card.createdAt,
      });
    }
  }

  return Array.from(map.values()).sort(
    (a, b) =>
      new Date(b.createdAt || 0).getTime() -
      new Date(a.createdAt || 0).getTime(),
  );
}

export function getStoredVocabCards(userId?: string): VocabCard[] {
  if (typeof window === "undefined") return [];
  try {
    // 1. Try user-scoped key if logged in
    const userKey = userId ? getStorageKey(userId) : null;
    const rawUser = userKey ? localStorage.getItem(userKey) : null;
    const parsedUser = rawUser ? JSON.parse(rawUser) : null;
    const userCards: VocabCard[] = Array.isArray(parsedUser) ? parsedUser : [];

    // 2. Also check global key (for guest or pre-login local words from localhost)
    const rawGlobal = localStorage.getItem(VOCAB_STORAGE_KEY);
    const parsedGlobal = rawGlobal ? JSON.parse(rawGlobal) : null;
    const globalCards: VocabCard[] = Array.isArray(parsedGlobal)
      ? parsedGlobal
      : [];

    if (userId && globalCards.length > 0) {
      // Merge global cards into user cards so local guest words carry over
      const merged = mergeVocabCards(userCards, globalCards);
      localStorage.setItem(getStorageKey(userId), JSON.stringify(merged));
      return merged;
    }

    return userCards.length > 0 ? userCards : globalCards;
  } catch (e) {
    console.error("Failed to load vocab cards from storage:", e);
    return [];
  }
}

export function saveStoredVocabCards(
  cards: VocabCard[],
  userId?: string,
): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(VOCAB_STORAGE_KEY, JSON.stringify(cards));
    if (userId) {
      localStorage.setItem(getStorageKey(userId), JSON.stringify(cards));
      saveUserVocabCardsToSupabase(userId, cards).catch((err) =>
        console.warn("Failed background vocab sync to Supabase:", err),
      );
    }
  } catch (e) {
    console.error("Failed to save vocab cards to storage:", e);
  }
}

export function isWordDuplicate(word: string, userId?: string): boolean {
  if (!word || !word.trim()) return false;
  const cards = getStoredVocabCards(userId);
  const clean = word.trim().toLowerCase();
  return cards.some((c) => c.word && c.word.trim().toLowerCase() === clean);
}

export function addVocabCard(
  card: Omit<VocabCard, "id" | "dateAdded" | "createdAt" | "mastered">,
  userId?: string,
): { card?: VocabCard; error?: string; ok: boolean } {
  const cleanWord = card.word.trim();
  const cards = getStoredVocabCards(userId);
  const existing = cards.find(
    (c) => c.word && c.word.trim().toLowerCase() === cleanWord.toLowerCase(),
  );

  if (existing) {
    return {
      card: existing,
      error: `"${cleanWord}" already exists in your vocabulary list. No duplicate words allowed.`,
      ok: false,
    };
  }

  const newCard: VocabCard = {
    ...card,
    word: cleanWord,
    id: `vocab_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    dateAdded: getTodayString(),
    mastered: false,
    createdAt: new Date().toISOString(),
  };

  // Add at beginning so newest appears first
  const updated = [newCard, ...cards];
  saveStoredVocabCards(updated, userId);
  return { card: newCard, ok: true };
}

export interface VocabMasteryEligibility {
  eligible: boolean;
  daysElapsed: number;
  daysRemaining: number;
  needsPractice: boolean;
  reason?: string;
}

/**
 * A word cannot be marked mastered until the 7th day after addition
 * AND it has been cross-checked via at least 1 recall/practice review.
 */
export function getVocabMasteryEligibility(
  card: VocabCard,
  now = new Date(),
): VocabMasteryEligibility {
  const baseDate = card.createdAt || card.dateAdded;
  const createdMs = baseDate ? new Date(baseDate).getTime() : now.getTime();
  const daysElapsed = Number.isNaN(createdMs)
    ? 0
    : Math.max(0, Math.floor((now.getTime() - createdMs) / 86_400_000));
  const daysRemaining = Math.max(0, 7 - daysElapsed);
  const needsPractice = (card.srs?.reps ?? 0) < 1;

  if (daysRemaining > 0) {
    return {
      eligible: false,
      daysElapsed,
      daysRemaining,
      needsPractice,
      reason: `Unlocks in ${daysRemaining}d (day 7 after addition)`,
    };
  }
  if (needsPractice) {
    return {
      eligible: false,
      daysElapsed,
      daysRemaining: 0,
      needsPractice: true,
      reason: "Cross-check recall in Practice before marking mastered",
    };
  }
  return {
    eligible: true,
    daysElapsed,
    daysRemaining: 0,
    needsPractice: false,
  };
}

export function toggleVocabMastery(id: string, userId?: string): VocabCard[] {
  const cards = getStoredVocabCards(userId);
  const target = cards.find((c) => c.id === id);
  if (target && !target.mastered) {
    const check = getVocabMasteryEligibility(target);
    if (!check.eligible) {
      return cards;
    }
  }
  const updated = cards.map((c) =>
    c.id === id ? { ...c, mastered: !c.mastered } : c,
  );
  saveStoredVocabCards(updated, userId);
  return updated;
}

/** Called after passing the AI mastery cross-check (on/after day 7). */
export function markVocabMasteredVerified(
  id: string,
  userId?: string,
): VocabCard[] {
  const cards = getStoredVocabCards(userId);
  const updated = cards.map((c) => {
    if (c.id !== id) return c;
    const check = getVocabMasteryEligibility(c);
    if (check.daysRemaining > 0) return c;
    const existingSrs = c.srs || {
      intervalDays: 7,
      easeFactor: 2.5,
      reps: 1,
      lapses: 0,
      nextReviewDate: getTodayString(),
    };
    return {
      ...c,
      mastered: true,
      srs: {
        ...existingSrs,
        reps: Math.max(1, existingSrs.reps),
        lastReviewedAt: new Date().toISOString(),
      },
    };
  });
  saveStoredVocabCards(updated, userId);
  return updated;
}

export function deleteVocabCard(id: string, userId?: string): VocabCard[] {
  const cards = getStoredVocabCards(userId);
  const updated = cards.filter((c) => c.id !== id);
  saveStoredVocabCards(updated, userId);
  return updated;
}

export function getTodayVocabCount(userId?: string): number {
  const cards = getStoredVocabCards(userId);
  const today = getTodayString();
  return cards.filter((c) => c.dateAdded === today).length;
}

export function addDaysToDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  const year = dt.getFullYear();
  const month = String(dt.getMonth() + 1).padStart(2, "0");
  const day = String(dt.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isCardDue(
  card: VocabCard,
  todayStr = getTodayString(),
): boolean {
  if (card.mastered) return false;
  if (!card.srs?.nextReviewDate) return true;
  return card.srs.nextReviewDate <= todayStr;
}

export function getMemoryStrength(card: VocabCard): number {
  if (card.mastered) return 100;
  const srs = card.srs;
  if (!srs || srs.reps === 0) return 15;
  const repScore = Math.min(srs.reps * 18, 60);
  const intervalScore = Math.min(Math.round((srs.intervalDays / 21) * 40), 40);
  return Math.max(15, Math.min(99, repScore + intervalScore));
}

export function computeNextSRS(
  current: VocabSRS | undefined,
  rating: ReviewRating,
  todayStr = getTodayString(),
): VocabSRS {
  const base: VocabSRS = current ?? {
    intervalDays: 0,
    easeFactor: 2.5,
    reps: 0,
    lapses: 0,
    nextReviewDate: todayStr,
  };

  let ease = base.easeFactor || 2.5;
  let reps = base.reps || 0;
  let lapses = base.lapses || 0;
  let interval = base.intervalDays || 0;

  if (rating === "again") {
    reps = 0;
    lapses += 1;
    interval = 0;
    ease = Math.max(1.3, ease - 0.2);
  } else if (rating === "hard") {
    reps = reps === 0 ? 1 : reps;
    interval = interval <= 1 ? 1 : Math.max(2, Math.round(interval * 1.2));
    ease = Math.max(1.3, ease - 0.15);
  } else if (rating === "good") {
    reps += 1;
    if (reps === 1) interval = 1;
    else if (reps === 2) interval = 3;
    else interval = Math.max(4, Math.round(interval * ease));
  } else {
    // easy
    reps += 1;
    ease = Math.min(3.0, ease + 0.15);
    if (reps === 1) interval = 4;
    else if (reps === 2) interval = 7;
    else interval = Math.max(7, Math.round(interval * ease * 1.3));
  }

  return {
    intervalDays: interval,
    easeFactor: Number(ease.toFixed(2)),
    reps,
    lapses,
    nextReviewDate: addDaysToDateString(todayStr, interval),
    lastReviewedAt: new Date().toISOString(),
  };
}

export function formatIntervalLabel(days: number): string {
  if (days <= 0) return "Today";
  if (days === 1) return "1d";
  if (days < 30) return `${days}d`;
  const months = Math.round(days / 30);
  return `${months}mo`;
}

export function recordCardReview(
  id: string,
  rating: ReviewRating,
  userId?: string,
): VocabCard[] {
  const cards = getStoredVocabCards(userId);
  const today = getTodayString();
  const updated = cards.map((c) => {
    if (c.id !== id) return c;
    const nextSrs = computeNextSRS(c.srs, rating, today);
    const autoMastered = nextSrs.intervalDays >= 21 ? true : c.mastered;
    return {
      ...c,
      srs: nextSrs,
      mastered: rating === "again" ? false : autoMastered,
    };
  });
  saveStoredVocabCards(updated, userId);
  return updated;
}

export function updateVocabCardDetails(
  id: string,
  updates: Partial<VocabCard>,
  userId?: string,
): VocabCard[] {
  const cards = getStoredVocabCards(userId);
  const updated = cards.map((c) => (c.id === id ? { ...c, ...updates } : c));
  saveStoredVocabCards(updated, userId);
  return updated;
}

/** Synchronize local cache with Supabase for the authenticated user (Supabase is source of truth) */
export async function syncVocabCardsWithSupabase(
  userId: string,
): Promise<VocabCard[]> {
  try {
    const profile = await getUserProfile(userId);
    const remoteCards = Array.isArray(profile?.vocab_cards)
      ? profile.vocab_cards
      : [];

    if (remoteCards.length > 0) {
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(
            getStorageKey(userId),
            JSON.stringify(remoteCards),
          );
        } catch {}
      }
      return remoteCards;
    }

    // One-time migration only if cloud has 0 cards and local guest cache has cards
    const localCards = getStoredVocabCards(userId);
    if (localCards.length > 0) {
      await saveUserVocabCardsToSupabase(userId, localCards);
      return localCards;
    }

    return [];
  } catch (err) {
    console.warn("Failed to sync vocab cards with Supabase:", err);
    return getStoredVocabCards(userId);
  }
}
