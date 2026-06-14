export const SCHEDULE_DAYS = [
  { key: "lundi", label: "Lundi" },
  { key: "mardi", label: "Mardi" },
  { key: "mercredi", label: "Mercredi" },
  { key: "jeudi", label: "Jeudi" },
  { key: "vendredi", label: "Vendredi" },
  { key: "samedi", label: "Samedi" },
  { key: "dimanche", label: "Dimanche" },
] as const;

export type ScheduleDayKey = (typeof SCHEDULE_DAYS)[number]["key"];

export type Schedule = Partial<Record<ScheduleDayKey, string>>;

export function parseSchedule(raw: unknown): Schedule {
  if (typeof raw !== "string" || raw.trim() === "") return {};
  try {
    const obj = JSON.parse(raw);
    if (obj && typeof obj === "object") return obj as Schedule;
  } catch {
    /* ignore */
  }
  return {};
}
