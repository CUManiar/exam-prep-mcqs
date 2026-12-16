import { useState } from "react";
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
      if (value) localStorage.setItem(storageKey, value);
      else localStorage.removeItem(storageKey);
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
          <button className="text-rose-700 py-2" onClick={() => save("")}>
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
                  1400 / Math.max(bitmap.width, bitmap.height),
                );
              canvas.width = bitmap.width * scale;
              canvas.height = bitmap.height * scale;
              const ctx = canvas.getContext("2d")!;
              ctx.fillStyle = "white";
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
              bitmap.close();
              save(canvas.toDataURL("image/jpeg", 0.78));
            } catch {
              setError("Cannot read this image.");
            }
          }}
        />
      </label>
      {error}
    </div>
  );
}
