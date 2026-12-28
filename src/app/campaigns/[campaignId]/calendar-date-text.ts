import { hasMessage, type Locale } from "@/lib/i18n/translate";
import { storedDateWords } from "@/lib/dm/calendar-words";
import type { CalendarDefinition } from "@/lib/dm/calendar";

// A stored calendar date in the reader's language. On its own so a panel that
// only prints dates (the timeline) does not carry the whole message renderer.

type T = ((key: string, vars?: Record<string, string | number>) => string) & { locale?: Locale };

export function translateCalendarDate(t: T, raw: string, calendar?: CalendarDefinition | null): string {
  if (hasMessage(t.locale, "{day} {month}, year {year}{suffix} ({time})")) return storedDateWords(t, raw, calendar);
  const DAYS = ["Firstday", "Seconday", "Midweek", "Fourthday", "Fifthday", "Restday", "Midday"];
  const MONTHS = [
    "Deepwinter", "Frostmoon", "Thaw", "Greening", "Bloom", "Seedfall",
    "Highsun", "Longlight", "Firstharvest", "Goldfall", "Leafturn", "Yearsend",
    "First Month", "Second Month", "Third Month", "Fourth Month", "Fifth Month", "Sixth Month",
    "Seventh Month", "Eighth Month", "Ninth Month", "Tenth Month", "Eleventh Month", "Twelfth Month",
  ];
  const PARTS = ["deep night", "before dawn", "morning", "midday", "afternoon", "evening", "night"];
  const SEASONS = ["winter", "spring", "summer", "autumn"];
  let dateStr = raw;
  for (const d of DAYS) dateStr = dateStr.replace(new RegExp(`(?<!\\p{L})${d}(?!\\p{L})`, "gu"), t(d));
  for (const m of MONTHS) dateStr = dateStr.replace(new RegExp(`(?<!\\p{L})${m}(?!\\p{L})`, "gu"), t(m));
  dateStr = dateStr.replace(/(?<!\p{L})year (\d+)(?!\p{L})/gu, (_: string, y: string) => t("year {n}", { n: y }));
  dateStr = dateStr.replace(/(?<!\p{L})Day (\d+)(?!\p{L})/gu, (_: string, d: string) => t("Day {n}", { n: d }));
  for (const p of PARTS) dateStr = dateStr.replace(new RegExp(`, ${p}(?=,|$)`, "g"), `, ${t(p)}`);
  for (const s of SEASONS) dateStr = dateStr.replace(new RegExp(`, ${s}(?=,|$)`, "g"), `, ${t(s)}`);
  return dateStr;
}
