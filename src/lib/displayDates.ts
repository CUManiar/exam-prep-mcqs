const monthNames = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const twoDigits = (n: number) => String(n).padStart(2, "0");

export function formatCalendarDate(d: Date): string {
  return `${twoDigits(d.getDate())} ${monthNames[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatDateTime(value: string | Date): string {
  const dateOnly =
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const d = new Date(dateOnly ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return String(value);
  const day = formatCalendarDate(d);
  return dateOnly
    ? day
    : `${day} ${twoDigits(d.getHours())}:${twoDigits(d.getMinutes())}`;
}
