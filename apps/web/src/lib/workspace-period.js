export const PERIOD_OPTIONS = [
  { key: "today", label: "Hôm nay", days: 1 },
  { key: "7d", label: "7 ngày qua", days: 7 },
  { key: "30d", label: "30 ngày qua", days: 30 },
];

export function getHoChiMinhDateStr(baseMs, offsetDays = 0) {
  const date = new Date(baseMs + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(date);
}
