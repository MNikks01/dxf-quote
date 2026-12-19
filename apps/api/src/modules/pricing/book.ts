import { z } from "zod";

const Money = z.number().min(0).max(10_000_000);
const Day = z.iso.date();
const unique = <T>(key: (v: T) => unknown) =>
  [(list: T[]) => new Set(list.map(key)).size === list.length, "has the same entry twice"] as const;

const Thickness = z.object({
  mm: z.number().min(0.1).max(100),
  /** How fast this shop's machine cuts this metal at this thickness. */
  speedMmPerMinute: z.number().min(1).max(200_000),
  pierceSeconds: z.number().min(0).max(120),
});
const Material = z.object({
  name: z.string().trim().min(1).max(60),
  densityKgPerM3: z.number().min(500).max(25_000),
  pricePerKg: Money,
  thicknesses: z
    .array(Thickness)
    .min(1)
    .max(40)
    .refine(...unique((t: { mm: number }) => t.mm)),
});

/** Everything a price and a date come from. Money is in the currency's main unit, such as rupees. */
export const PriceBook = z
  .object({
    shopName: z.string().trim().min(1).max(80),
    /** Printed on the quote, such as an address, phone number or GSTIN. */
    shopDetails: z.string().trim().max(300).default(""),
    currency: z.enum(["INR", "USD", "EUR", "GBP"]),
    timeZone: z.string().refine((tz) => {
      try {
        return Boolean(new Intl.DateTimeFormat("en", { timeZone: tz }));
      } catch {
        return false;
      }
    }, "is not a time zone, such as Asia/Kolkata"),
    materials: z
      .array(Material)
      .min(1)
      .max(40)
      .refine(...unique((m: { name: string }) => m.name.toLowerCase())),
    sheetWidthMm: z.number().min(10).max(20_000),
    sheetHeightMm: z.number().min(10).max(20_000),
    /** Left between parts, and between parts and the edge of the sheet. */
    gapMm: z.number().min(0).max(100),
    machineRatePerHour: Money,
    setupFee: Money,
    markupPercent: z.number().min(0).max(1_000),
    minimumOrder: Money,
    taxName: z.string().trim().min(1).max(20),
    taxPercent: z.number().min(0).max(100),
    /** Working days for programming, finishing and packing, on top of the time on the machine. */
    baseDays: z.number().int().min(0).max(60),
    machineMinutesPerDay: z.number().min(1).max(1_440),
    /** 0 is Sunday. */
    workDays: z
      .array(z.number().int().min(0).max(6))
      .min(1)
      .refine(...unique((d: number) => d)),
    holidays: z.array(Day).max(200).default([]),
    validDays: z.number().int().min(1).max(365),
    maxQuantity: z.number().int().min(1).max(100_000),
  })
  .strict();
export type PriceBook = z.infer<typeof PriceBook>;
