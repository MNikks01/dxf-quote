import type { PriceBook } from "./book.js";

type Calendar = Pick<PriceBook, "timeZone" | "workDays" | "holidays">;

/** Today's date where the shop is, as YYYY-MM-DD. */
export const today = (timeZone: string, now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);

/** The date `n` working days after `day`. Zero means the next day the shop is open, or `day` itself. */
export function addWorkingDays(day: string, n: number, { workDays, holidays }: Omit<Calendar, "timeZone">): string {
  const open = (d: string) => workDays.includes(new Date(d).getUTCDay()) && !holidays.includes(d);
  let at = day;
  while (!open(at)) at = addDays(at, 1);
  for (let left = n; left > 0;) {
    at = addDays(at, 1);
    if (open(at)) left--;
  }
  return at;
}

/** Working days until an order is ready, behind the orders already accepted. */
export const leadDays = (book: Pick<PriceBook, "baseDays" | "machineMinutesPerDay">, queuedMinutes: number, ownMinutes: number) =>
  book.baseDays + Math.ceil((queuedMinutes + ownMinutes) / book.machineMinutesPerDay);
