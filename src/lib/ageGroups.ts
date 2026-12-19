export const AGE_GROUPS = [
  { key: "CHILD", label: "Anak & Balita", range: "0-12 tahun", min: 0, max: 12 },
  { key: "TEEN", label: "Remaja", range: "13-17 tahun", min: 13, max: 17 },
  { key: "YOUNG_ADULT", label: "Dewasa Muda", range: "18-25 tahun", min: 18, max: 25 },
  { key: "ADULT", label: "Dewasa Produktif", range: "26-45 tahun", min: 26, max: 45 },
  { key: "PRE_RETIREMENT", label: "Pra-Pensiun", range: "46-60 tahun", min: 46, max: 60 },
  { key: "SENIOR", label: "Lansia", range: "60+ tahun", min: 61, max: null },
  { key: "UNKNOWN", label: "Tanpa Tanggal Lahir", range: "belum diisi", min: null, max: null },
] as const;

export type AgeGroupKey = (typeof AGE_GROUPS)[number]["key"];
export const AGE_GROUP_KEYS = AGE_GROUPS.map((g) => g.key) as [AgeGroupKey, ...AgeGroupKey[]];

export function getAge(birthDate: Date | string | null | undefined, now = new Date()) {
  if (!birthDate) return null;
  const birth = new Date(birthDate);
  let age = now.getFullYear() - birth.getFullYear();
  const hadBirthday =
    now.getMonth() > birth.getMonth() || (now.getMonth() === birth.getMonth() && now.getDate() >= birth.getDate());
  if (!hadBirthday) age -= 1;
  return age;
}

export function getAgeGroup(birthDate: Date | string | null | undefined, now = new Date()) {
  const age = getAge(birthDate, now);
  const group =
    age === null || age < 0
      ? undefined
      : AGE_GROUPS.find((g) => g.min !== null && age >= g.min && (g.max === null || age <= g.max));
  return group ?? AGE_GROUPS[AGE_GROUPS.length - 1]!;
}

/** Birth-date range (exclusive lower bound, inclusive upper bound) for members currently in the age group. */
export function birthDateRange(key: AgeGroupKey, now = new Date()) {
  const group = AGE_GROUPS.find((g) => g.key === key)!;
  if (group.min === null) return null;
  const yearsAgo = (years: number) => {
    const d = new Date(now);
    d.setFullYear(d.getFullYear() - years);
    return d;
  };
  return {
    lte: yearsAgo(group.min),
    ...(group.max !== null && { gt: yearsAgo(group.max + 1) }),
  };
}
