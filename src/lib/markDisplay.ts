// Round only for display. In particular, total penalties must use the original thirds.
export function signedMarks(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const rounded = Number(value.toFixed(2));
  return rounded > 0 ? "+" + rounded : String(rounded);
}

// Reconstruct gross credit from the saved net result, including fractional
// awards for written answers. A count of fully correct answers loses that credit.
export function reviewMarks(score: number, wrong: number, penalty: number) {
  const negativePenaltyMarks = Math.round(wrong * penalty * 100) / 100;
  const grossCorrectMarks =
    Math.round((score + negativePenaltyMarks) * 100) / 100;
  return { grossCorrectMarks, negativePenaltyMarks };
}
