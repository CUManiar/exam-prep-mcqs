import {
  deleteUserRevisionSessionFromSupabase,
  fetchUserRevisionSessionsResult,
  saveUserRevisionSessionsToSupabase,
  upsertUserRevisionSessionToSupabase,
} from "./supabase";
import { StoredSession } from "../components/revision/RevisionView";

const REVISION_STORAGE_KEY = "upsc_revision_sessions_v3";
const REVISION_DIRTY_KEY = "upsc_revision_dirty_v1";
const REVISION_DELETED_KEY = "upsc_revision_deleted_v1";
const REVISION_MIGRATED_KEY = "upsc_revision_migrated_v1";

function getStorageKey(userId?: string): string {
  return userId ? `${REVISION_STORAGE_KEY}_${userId}` : REVISION_STORAGE_KEY;
}

function getDirtyKey(userId: string): string {
  return `${REVISION_DIRTY_KEY}_${userId}`;
}

function getDeletedKey(userId: string): string {
  return `${REVISION_DELETED_KEY}_${userId}`;
}

function getMigratedKey(userId: string): string {
  return `${REVISION_MIGRATED_KEY}_${userId}`;
}

function readIdSet(key: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.map((x) => String(x)))
      : new Set();
  } catch {
    return new Set();
  }
}

function writeIdSet(key: string, set: Set<string>): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch {}
}

function readLocalSessions(userId?: string): StoredSession[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalSessions(
  sessions: StoredSession[],
  userId?: string,
): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(getStorageKey(userId), JSON.stringify(sessions));
  } catch {}
}

/**
 * Merges two session arrays without duplicates, keeping newer messages and updates.
 */
export function mergeRevisionSessions(
  local: StoredSession[],
  remote: StoredSession[],
): StoredSession[] {
  const map = new Map<string, StoredSession>();

  for (const s of remote) {
    if (s && s.id) {
      map.set(s.id, s);
    }
  }

  for (const s of local) {
    if (!s || !s.id) continue;
    const existing = map.get(s.id);
    if (!existing) {
      map.set(s.id, s);
    } else {
      const localTime = new Date(s.updatedAt || 0).getTime();
      const remoteTime = new Date(existing.updatedAt || 0).getTime();
      if (localTime > remoteTime) {
        map.set(s.id, s);
      } else if (
        localTime === remoteTime &&
        s.messages.length > existing.messages.length
      ) {
        map.set(s.id, s);
      }
    }
  }

  return Array.from(map.values()).sort(
    (a, b) =>
      new Date(b.updatedAt || 0).getTime() -
      new Date(a.updatedAt || 0).getTime(),
  );
}

export interface LoadRevisionSessionsResult {
  sessions: StoredSession[];
  synced: boolean;
  error?: string;
}

/**
 * Loads revision sessions with explicit cloud sync status.
 * For authenticated users, Supabase is the authoritative source of truth.
 * Only locally dirty (unsynced) sessions are preserved and pushed up;
 * sessions removed on another device disappear cleanly.
 */
export async function loadRevisionSessionsWithStatus(
  userId?: string,
): Promise<LoadRevisionSessionsResult> {
  if (typeof window === "undefined") {
    return { sessions: [], synced: false };
  }

  const localSessions = readLocalSessions(userId);

  if (!userId) {
    return { sessions: localSessions, synced: false };
  }

  const dirtyIds = readIdSet(getDirtyKey(userId));
  const deletedIds = readIdSet(getDeletedKey(userId));
  const migratedKey = getMigratedKey(userId);
  const alreadyMigrated = localStorage.getItem(migratedKey) === "1";

  const result = await fetchUserRevisionSessionsResult(userId);
  if (!result.ok) {
    return {
      sessions: localSessions,
      synced: false,
      error: result.error || "Cloud sync failed",
    };
  }

  const remote = result.sessions as StoredSession[];

  // One-time safe migration of pre-scoping legacy sessions when cloud is empty
  if (
    remote.length === 0 &&
    localSessions.length === 0 &&
    !alreadyMigrated
  ) {
    try {
      const legacyRaw = localStorage.getItem(REVISION_STORAGE_KEY);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw);
        if (Array.isArray(legacy) && legacy.length > 0) {
          const ok = await saveUserRevisionSessionsToSupabase(userId, legacy);
          if (ok) {
            writeLocalSessions(legacy, userId);
            localStorage.setItem(migratedKey, "1");
            localStorage.removeItem(REVISION_STORAGE_KEY);
            return { sessions: legacy, synced: true };
          }
          return {
            sessions: legacy,
            synced: false,
            error: "Failed migrating local revision sessions to cloud",
          };
        }
      }
      localStorage.setItem(migratedKey, "1");
    } catch {}
  } else if (!alreadyMigrated) {
    try {
      localStorage.setItem(migratedKey, "1");
    } catch {}
  }

  // Retry any pending cloud deletions
  if (deletedIds.size > 0) {
    for (const delId of Array.from(deletedIds)) {
      const ok = await deleteUserRevisionSessionFromSupabase(userId, delId);
      if (ok) deletedIds.delete(delId);
    }
    writeIdSet(getDeletedKey(userId), deletedIds);
  }

  // Build authoritative list from remote, excluding pending local deletes
  const remoteMap = new Map<string, StoredSession>();
  for (const r of remote) {
    if (r?.id && !deletedIds.has(r.id)) {
      remoteMap.set(r.id, r);
    }
  }

  // Only overlay local sessions that have unconfirmed local edits (dirtyIds)
  // — OR if we have user-scoped local sessions before remote has ever had them?
  // No: if a session is NOT dirty locally and NOT in remote, it was deleted remotely.
  const localToPush: StoredSession[] = [];
  for (const local of localSessions) {
    if (!local?.id || deletedIds.has(local.id)) continue;
    if (!dirtyIds.has(local.id)) continue;

    const existing = remoteMap.get(local.id);
    if (!existing) {
      remoteMap.set(local.id, local);
      localToPush.push(local);
    } else {
      const localTime = new Date(local.updatedAt || 0).getTime();
      const remoteTime = new Date(existing.updatedAt || 0).getTime();
      if (
        localTime > remoteTime ||
        (localTime === remoteTime &&
          local.messages.length > existing.messages.length)
      ) {
        remoteMap.set(local.id, local);
        localToPush.push(local);
      } else {
        // Remote is newer — clear stale dirty flag
        dirtyIds.delete(local.id);
      }
    }
  }

  let allSynced = true;
  let syncError: string | undefined;
  if (localToPush.length > 0) {
    for (const session of localToPush) {
      const res = await upsertUserRevisionSessionToSupabase(userId, session);
      if (res.ok) {
        dirtyIds.delete(session.id);
      } else {
        allSynced = false;
        syncError = res.error || "Failed uploading local changes";
      }
    }
  }
  writeIdSet(getDirtyKey(userId), dirtyIds);

  const authoritative = Array.from(remoteMap.values()).sort(
    (a, b) =>
      new Date(b.updatedAt || 0).getTime() -
      new Date(a.updatedAt || 0).getTime(),
  );

  writeLocalSessions(authoritative, userId);

  return {
    sessions: authoritative,
    synced: allSynced,
    ...(syncError ? { error: syncError } : {}),
  };
}

/**
 * Loads revision sessions from cloud storage, with local cache fallback.
 */
export async function loadRevisionSessions(
  userId?: string,
): Promise<StoredSession[]> {
  const res = await loadRevisionSessionsWithStatus(userId);
  return res.sessions;
}

/**
 * Upserts a single revision session to Supabase cloud and updates local cache.
 */
export async function saveSingleRevisionSession(
  session: StoredSession,
  allSessions: StoredSession[],
  userId?: string,
): Promise<{ ok: boolean; error?: string }> {
  if (typeof window === "undefined") return { ok: false };

  writeLocalSessions(allSessions, userId);

  if (!userId) {
    return { ok: true };
  }

  const dirtyIds = readIdSet(getDirtyKey(userId));
  dirtyIds.add(session.id);
  writeIdSet(getDirtyKey(userId), dirtyIds);

  const deletedIds = readIdSet(getDeletedKey(userId));
  if (deletedIds.has(session.id)) {
    deletedIds.delete(session.id);
    writeIdSet(getDeletedKey(userId), deletedIds);
  }

  const res = await upsertUserRevisionSessionToSupabase(userId, session);
  if (res.ok) {
    const latestDirty = readIdSet(getDirtyKey(userId));
    latestDirty.delete(session.id);
    writeIdSet(getDirtyKey(userId), latestDirty);
  }
  return res;
}

/**
 * Deletes a revision session from local cache and Supabase cloud.
 */
export async function deleteRevisionSession(
  sessionId: string,
  remainingSessions: StoredSession[],
  userId?: string,
): Promise<{ ok: boolean }> {
  if (typeof window === "undefined") return { ok: false };

  writeLocalSessions(remainingSessions, userId);

  if (!userId) {
    return { ok: true };
  }

  const dirtyIds = readIdSet(getDirtyKey(userId));
  dirtyIds.delete(sessionId);
  writeIdSet(getDirtyKey(userId), dirtyIds);

  const deletedIds = readIdSet(getDeletedKey(userId));
  deletedIds.add(sessionId);
  writeIdSet(getDeletedKey(userId), deletedIds);

  try {
    const ok = await deleteUserRevisionSessionFromSupabase(userId, sessionId);
    if (ok) {
      const latestDeleted = readIdSet(getDeletedKey(userId));
      latestDeleted.delete(sessionId);
      writeIdSet(getDeletedKey(userId), latestDeleted);
    }
    return { ok };
  } catch (err) {
    console.warn("Cloud revision session delete failed:", err);
    return { ok: false };
  }
}

/**
 * Saves revision sessions to Supabase cloud and updates local cache.
 */
export async function saveRevisionSessions(
  sessions: StoredSession[],
  userId?: string,
): Promise<boolean> {
  if (typeof window === "undefined") return false;

  writeLocalSessions(sessions, userId);

  if (!userId) return true;

  const dirtyIds = readIdSet(getDirtyKey(userId));
  for (const s of sessions) {
    if (s?.id) dirtyIds.add(s.id);
  }
  writeIdSet(getDirtyKey(userId), dirtyIds);

  try {
    const ok = await saveUserRevisionSessionsToSupabase(userId, sessions);
    if (ok) {
      const latestDirty = readIdSet(getDirtyKey(userId));
      for (const s of sessions) {
        if (s?.id) latestDirty.delete(s.id);
      }
      writeIdSet(getDirtyKey(userId), latestDirty);
    }
    return ok;
  } catch (err) {
    console.warn("Cloud revision session sync failed:", err);
    return false;
  }
}

/**
 * Background sync for authenticated user login
 */
export async function syncRevisionSessionsWithCloud(
  userId: string,
): Promise<StoredSession[]> {
  return loadRevisionSessions(userId);
}
