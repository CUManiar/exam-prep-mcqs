// Round only for display. In particular, total penalties must use the original thirds.
export function signedMarks(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const rounded = Number(value.toFixed(2));
  return rounded > 0 ? "+" + rounded : String(rounded);
}
