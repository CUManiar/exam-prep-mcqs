import { useState } from "react";

// Keep ~1.5 MB headroom in localStorage so exam drafts and pending attempt saves are never crowded out.
const MAX_LOCAL_STORAGE_CHARS = 3_500_000;
const MAX_PHOTO_CHARS = 450_000;

function estimateStorageCharsExcluding(targetKey: string): number {
  let total = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || k === targetKey) continue;
    total += k.length + (localStorage.getItem(k)?.length ?? 0);
  }
  return total;
}

export function NotePhoto({ storageKey }: { storageKey: string }) {
  const [photo, setPhoto] = useState(() => {
    try {
      return localStorage.getItem(storageKey) || "";
    } catch {
      return "";
    }
  });
  const [error, setError] = useState("");
  function save(value: string) {
    try {
      if (value) {
        if (
          value.length > MAX_PHOTO_CHARS ||
          estimateStorageCharsExcluding(storageKey) +
            storageKey.length +
            value.length >
            MAX_LOCAL_STORAGE_CHARS
        ) {
          setError(
            "Storage headroom reserved for exam saves. Remove an older note photo first.",
          );
          return;
        }
        localStorage.setItem(storageKey, value);
      } else {
        localStorage.removeItem(storageKey);
      }
      setPhoto(value);
      setError("");
    } catch {
      setError("Device storage is full. Photo was not saved.");
    }
  }
  return (
    <div className="mt-2">
      {photo && (
        <>
          <img
            src={photo}
            alt="Handwritten revision note"
            className="max-h-96"
          />
          <button
            type="button"
            className="text-rose-700 py-2"
            onClick={() => save("")}
          >
            Remove photo
          </button>
        </>
      )}
      <label className="block">
        Handwritten note · this device only
        <input
          className="block max-w-full mt-2 file:mr-3 file:rounded-lg file:px-3 file:py-2 file:bg-indigo-50 file:text-indigo-700"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
              const bitmap = await createImageBitmap(file);
              const canvas = document.createElement("canvas"),
                scale = Math.min(
                  1,
                  1000 / Math.max(bitmap.width, bitmap.height),
                );
              canvas.width = Math.max(1, Math.round(bitmap.width * scale));
              canvas.height = Math.max(1, Math.round(bitmap.height * scale));
              const ctx = canvas.getContext("2d");
              if (!ctx) {
                bitmap.close();
                setError("Cannot read this image.");
                return;
              }
              ctx.fillStyle = "white";
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
              bitmap.close();
              save(canvas.toDataURL("image/jpeg", 0.72));
            } catch {
              setError("Cannot read this image.");
            }
          }}
        />
      </label>
      {error && <p className="mt-1 text-xs text-rose-700">{error}</p>}
    </div>
  );
}
