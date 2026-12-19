/** Money comes as whole hundredths: 260000 in INR becomes "₹2,600.00". */
export const money = (cents: number, currency: string) =>
  (cents / 100).toLocaleString(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency });

/** "2026-12-22" becomes "Tue 22 Dec". The date is the shop's own, so no time zone is applied. */
export const day = (iso: string) =>
  new Date(iso.slice(0, 10))
    .toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" })
    .replace(",", "");

export const quoteNumber = (n: number) => `Q-${String(n).padStart(4, "0")}`;
export const parts = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "part" : "parts"}`;
