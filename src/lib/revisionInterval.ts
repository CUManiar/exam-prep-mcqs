import type { SrsCardState, SrsQuality } from "./spacedRepetition";
export function nextInterval(existing: SrsCardState, quality: SrsQuality) {
  let { intervalDays, repetitions, easeFactor } = existing;
  if (quality === "again") {
    repetitions = 0;
    intervalDays = 1;
    easeFactor = Math.max(1.3, easeFactor - 0.2);
  } else if (quality === "hard") {
    repetitions += 1;
    intervalDays = Math.max(2, Math.round(intervalDays * 1.2));
    easeFactor = Math.max(1.3, easeFactor - 0.1);
  } else if (quality === "good") {
    repetitions += 1;
    intervalDays =
      repetitions === 1
        ? 3
        : repetitions === 2
          ? 7
          : Math.round(intervalDays * easeFactor);
  } else {
    repetitions += 1;
    intervalDays =
      repetitions === 1 ? 5 : Math.round(intervalDays * (easeFactor + 0.15));
    easeFactor = Math.min(3.0, easeFactor + 0.1);
  }

  return { intervalDays, repetitions, easeFactor };
}
