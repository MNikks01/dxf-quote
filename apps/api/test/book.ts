import { PriceBook } from "../src/modules/pricing/book.js";

/** Round numbers, so that expected prices can be worked out by hand. */
export const book = (o: Partial<PriceBook> = {}): PriceBook =>
  PriceBook.parse({
    shopName: "Test Shop",
    currency: "INR",
    timeZone: "Asia/Kolkata",
    materials: [
      { name: "Mild steel", densityKgPerM3: 8000, pricePerKg: 100, thicknesses: [{ mm: 2, speedMmPerMinute: 1000, pierceSeconds: 6 }] },
    ],
    sheetWidthMm: 1000,
    sheetHeightMm: 500,
    gapMm: 0,
    machineRatePerHour: 600,
    setupFee: 50,
    markupPercent: 0,
    minimumOrder: 0,
    taxName: "GST",
    taxPercent: 18,
    baseDays: 1,
    machineMinutesPerDay: 100,
    workDays: [1, 2, 3, 4, 5, 6],
    validDays: 7,
    maxQuantity: 1000,
    ...o,
  });
