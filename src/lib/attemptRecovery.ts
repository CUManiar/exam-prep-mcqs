import type { Attempt } from "./types";
import { mergeAttemptPreserveNewerNotes } from "./attemptMerge";
type Writer = (a: Attempt, user: string) => Promise<boolean>;
const prefix = (user: string) =>
  "upsc:pending:" + encodeURIComponent(user) + ":";
const backup = (user: string) => "upsc:recent:" + user;
function read(key: string): Attempt[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "[]");
    return (Array.isArray(raw) ? raw : [raw]).filter(
      (a) => a && typeof a.id === "string" && a.answers,
    );
  } catch {
    return [];
  }
}
export function pending(user: string) {
  try {
    return Object.keys(localStorage)
      .filter((k) => k.startsWith(prefix(user)))
      .flatMap(read);
  } catch {
    return [];
  }
}
export function recent(user: string) {
  return read(backup(user));
}
export function mergeAttempts(
  user: string,
  remote: Attempt[],
  deleted: Set<string>,
) {
  const map = new Map(remote.map((a) => [a.id, a]));
  for (const a of pending(user)) {
    const existing = map.get(a.id);
    map.set(a.id, existing ? mergeAttemptPreserveNewerNotes(a, existing) : a);
  }
  return [...map.values()]
    .filter((a) => !deleted.has(a.id))
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
}
export function forgetAttempt(user: string, id: string) {
  try {
    localStorage.removeItem(prefix(user) + id);
    localStorage.setItem(
      backup(user),
      JSON.stringify(recent(user).filter((a) => a.id !== id)),
    );
  } catch {}
}
const running = new Map<string, Promise<boolean>>();
export function queueAttempt(a: Attempt, user: string, write: Writer) {
  const key = prefix(user) + a.id,
    raw = JSON.stringify(a);
  try {
    localStorage.setItem(key, raw);
  } catch {
    console.warn("Cannot store offline attempt");
    return write(a, user);
  }
  const job = (running.get(key) || Promise.resolve(true))
    .then(async () => {
      if (localStorage.getItem(key) !== raw) return true;
      const ok = await write(a, user);
      if (ok && localStorage.getItem(key) === raw) {
        localStorage.removeItem(key);
        try {
          localStorage.setItem(
            backup(user),
            JSON.stringify(
              [a, ...recent(user).filter((x) => x.id !== a.id)].slice(0, 5),
            ),
          );
        } catch {}
      }
      return ok;
    })
    .catch(() => false)
    .finally(() => {
      if (running.get(key) === job) running.delete(key);
    });
  running.set(key, job);
  return job;
}
export async function retryAttempts(
  user: string,
  deleted: Set<string>,
  write: Writer,
) {
  for (const a of pending(user)) {
    if (deleted.has(a.id)) {
      forgetAttempt(user, a.id);
      continue;
    }
    const key = prefix(user) + a.id;
    if (!running.has(key) && read(key).length)
      await queueAttempt(read(key)[0], user, write);
  }
}
