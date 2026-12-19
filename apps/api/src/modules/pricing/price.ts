import type { Part } from "../drawings/part.js";
import type { PriceBook } from "./book.js";

/** Money is in hundredths (paise, cents), always a whole number. */
export interface Price {
  currency: PriceBook["currency"];
  unit: number;
  subtotal: number;
  taxName: string;
  taxPercent: number;
  tax: number;
  total: number;
}
/** What the price is made of, before the markup. For the shop, not for the buyer. */
export interface Costs {
  material: number;
  cutting: number;
  setup: number;
  markup: number;
  /** What the minimum order and rounding up to a whole unit price added. */
  topUp: number;
  partsPerSheet: number;
  sheets: number;
}

export interface Choice {
  material: PriceBook["materials"][number];
  thickness: PriceBook["materials"][number]["thicknesses"][number];
}

export function choose(book: PriceBook, material: string, mm: number): Choice | undefined {
  const m = book.materials.find((x) => x.name === material);
  const thickness = m?.thicknesses.find((t) => t.mm === mm);
  return m && thickness && { material: m, thickness };
}

/** Parts in one sheet, in straight rows, turned whichever way fits more. */
export function partsPerSheet(book: PriceBook, width: number, height: number): number {
  const along = (sheet: number, part: number) => Math.max(0, Math.floor((sheet - book.gapMm + 1e-6) / (part + book.gapMm)));
  return Math.max(
    along(book.sheetWidthMm, width) * along(book.sheetHeightMm, height),
    along(book.sheetWidthMm, height) * along(book.sheetHeightMm, width),
  );
}

/** Why the shop's machine or sheet does not suit this part. */
export function limits(book: PriceBook, part: Part, mm: number): string[] {
  const out: string[] = [];
  if (partsPerSheet(book, part.width, part.height) === 0)
    out.push(`The part does not fit on a ${book.sheetWidthMm} x ${book.sheetHeightMm} mm sheet.`);
  if (part.smallestHoleMm !== null && part.smallestHoleMm < mm)
    out.push(
      `The smallest hole is ${part.smallestHoleMm.toFixed(1)} mm across, less than the ${mm} mm thickness. It may have to be drilled.`,
    );
  return out;
}

export const minutesPerPart = (part: Part, { thickness: t }: Choice) =>
  part.cutLengthMm / t.speedMmPerMinute + (part.pierces * t.pierceSeconds) / 60;

export const netKg = (part: Part, { material, thickness }: Choice) => part.areaMm2 * thickness.mm * material.densityKgPerM3 * 1e-9;

const cents = (amount: number) => Math.round(amount * 100);

/** Adds tax to a unit price. The total is always the unit price times the quantity, so a printed quote adds up. */
export function withTax(book: PriceBook, unit: number, quantity: number): Price {
  const subtotal = unit * quantity;
  const tax = Math.round((subtotal * book.taxPercent) / 100);
  return { currency: book.currency, unit, subtotal, taxName: book.taxName, taxPercent: book.taxPercent, tax, total: subtotal + tax };
}

export function price(book: PriceBook, part: Part, choice: Choice, quantity: number): { price: Price; costs: Costs } {
  const { material: m, thickness: t } = choice;
  // Each part pays for the rectangle it takes out of the sheet, gap included.
  const kg = (part.width + book.gapMm) * (part.height + book.gapMm) * t.mm * m.densityKgPerM3 * 1e-9;
  const material = cents(kg * m.pricePerKg * quantity);
  const cutting = cents((minutesPerPart(part, choice) / 60) * book.machineRatePerHour * quantity);
  const setup = cents(book.setupFee);
  const cost = material + cutting + setup;
  const markup = Math.round((cost * book.markupPercent) / 100);
  const unit = Math.ceil(Math.max(cost + markup, cents(book.minimumOrder)) / quantity);
  const perSheet = partsPerSheet(book, part.width, part.height);
  return {
    price: withTax(book, unit, quantity),
    costs: {
      material,
      cutting,
      setup,
      markup,
      topUp: unit * quantity - cost - markup,
      partsPerSheet: perSheet,
      sheets: Math.ceil(quantity / perSheet),
    },
  };
}

const STEPS = [1, 5, 10, 25, 50, 100, 250, 500, 1_000];
/** Unit prices for other quantities, around the one asked for. */
export function priceSteps(book: PriceBook, part: Part, choice: Choice, quantity: number) {
  const larger = STEPS.filter((q) => q > quantity && q <= book.maxQuantity).slice(0, 4);
  const smaller = STEPS.filter((q) => q < quantity).slice(-(5 - larger.length));
  return [...smaller, ...larger].map((q) => ({ quantity: q, unit: price(book, part, choice, q).price.unit }));
}
