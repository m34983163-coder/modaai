export type LevelId = "sec1" | "sec2" | "sec3" | "bac2" | "bac3";
export type TrackId = "med" | "eng" | "biz" | "arts";

export const LEVELS: { id: LevelId; label: string; short: string }[] = [
  { id: "sec1", label: "أولى ثانوي", short: "أولى ثانوي" },
  { id: "sec2", label: "تانية ثانوي (عام)", short: "تانية ثانوي" },
  { id: "sec3", label: "تالتة ثانوي (عام)", short: "تالتة ثانوي" },
  { id: "bac2", label: "البكالوريا — الصف الثاني", short: "بكالوريا ٢" },
  { id: "bac3", label: "البكالوريا — الصف الثالث", short: "بكالوريا ٣" },
];

export const TRACKS: { id: TrackId; label: string; short: string }[] = [
  { id: "med", label: "مسار الطب وعلوم الحياة", short: "الطب وعلوم الحياة" },
  { id: "eng", label: "مسار الهندسة وعلوم الحاسب", short: "هندسة وعلوم حاسب" },
  { id: "biz", label: "مسار الأعمال", short: "الأعمال" },
  { id: "arts", label: "مسار الآداب والفنون", short: "الآداب والفنون" },
];

export const DEFAULT_LEVEL: LevelId = "sec3";

export function isBac(level: string | undefined): boolean {
  return level === "bac2" || level === "bac3";
}

export function levelShort(level: string | undefined, track: string | undefined): string {
  const lv = LEVELS.find((l) => l.id === level) || LEVELS.find((l) => l.id === DEFAULT_LEVEL)!;
  if (!isBac(lv.id)) return lv.short;
  const tr = TRACKS.find((t) => t.id === track);
  return tr ? `${lv.short} · ${tr.short}` : lv.short;
}

export function levelLabel(level: string | undefined, track: string | undefined): string {
  const lv = LEVELS.find((l) => l.id === level) || LEVELS.find((l) => l.id === DEFAULT_LEVEL)!;
  if (!isBac(lv.id)) return lv.label;
  const tr = TRACKS.find((t) => t.id === track);
  return tr ? `${lv.label} — ${tr.label}` : lv.label;
}
