import { describe, expect, it } from "vitest";
import { readDrawing } from "../../src/modules/drawings/dxf.js";
import { measure } from "../../src/modules/drawings/part.js";
import { PriceBook } from "../../src/modules/pricing/book.js";
import { addWorkingDays, leadDays, today } from "../../src/modules/pricing/calendar.js";
import { choose, limits, partsPerSheet, price, priceSteps, withTax } from "../../src/modules/pricing/price.js";
import { book } from "../book.js";
import { circle, dxf, rect } from "../dxf.js";

const plate = measure(readDrawing(dxf([rect(0, 0, 100, 100)]))).part!;
const steel = (b: PriceBook) => choose(b, "Mild steel", 2)!;

describe("price", () => {
  it("adds metal, machine time and setup", () => {
    const b = book();
    const { price: p, costs } = price(b, plate, steel(b), 10);
    // 100 x 100 x 2 mm at 8000 kg/m3 is 0.16 kg, so Rs 16. 400 mm at 1000 mm/min plus one 6 s pierce is 0.5 min, so Rs 5.
    expect(costs).toEqual({ material: 16_000, cutting: 5_000, setup: 5_000, markup: 0, topUp: 0, partsPerSheet: 50, sheets: 1 });
    expect(p).toEqual({ currency: "INR", unit: 2_600, subtotal: 26_000, taxName: "GST", taxPercent: 18, tax: 4_680, total: 30_680 });
  });

  it("applies the markup, then the minimum order, and always adds up", () => {
    const b = book({ markupPercent: 25 });
    expect(price(b, plate, steel(b), 10).price.unit).toBe(3_250);
    const floor = book({ minimumOrder: 1000 });
    expect(price(floor, plate, steel(floor), 1).price.subtotal).toBe(100_000);
    const three = price(floor, plate, steel(floor), 3);
    expect(three.price.unit).toBe(33_334);
    expect(three.price.subtotal).toBe(3 * 33_334);
    const { material, cutting, setup, markup, topUp } = three.costs;
    expect(material + cutting + setup + markup + topUp).toBe(three.price.subtotal);
  });

  it("charges for the gap around each part", () => {
    const b = book({ gapMm: 10 });
    expect(price(b, plate, steel(b), 1).costs.material).toBe(Math.round(1600 * 1.21));
  });

  it("never costs more per part for a larger quantity", () => {
    const b = book({ markupPercent: 30, minimumOrder: 500 });
    const steps = priceSteps(b, plate, steel(b), 10);
    expect(steps.map((s) => s.quantity)).toEqual([5, 25, 50, 100, 250]);
    const units = steps.map((s) => s.unit);
    expect(units).toEqual([...units].sort((x, y) => y - x));
    expect(priceSteps(book({ maxQuantity: 20 }), plate, steel(b), 10).map((s) => s.quantity)).toEqual([1, 5]);
  });

  it("rounds tax to a whole paisa", () => {
    expect(withTax(book(), 333, 1)).toMatchObject({ subtotal: 333, tax: 60, total: 393 });
  });

  it("counts parts per sheet, turned whichever way fits more", () => {
    expect(partsPerSheet(book(), 300, 240)).toBe(6);
    expect(partsPerSheet(book(), 240, 300)).toBe(6);
    expect(partsPerSheet(book({ gapMm: 5 }), 990, 490)).toBe(1);
    expect(partsPerSheet(book({ gapMm: 5 }), 991, 490)).toBe(0);
  });

  it("says when the part does not suit the shop", () => {
    const tiny = measure(readDrawing(dxf([rect(0, 0, 1200, 100), circle(50, 50, 0.9)]))).part!;
    expect(limits(book(), tiny, 2)).toEqual([expect.stringContaining("does not fit"), expect.stringContaining("smallest hole")]);
    expect(limits(book(), plate, 2)).toEqual([]);
  });
});

describe("lead time", () => {
  const b = book({ holidays: ["2026-12-25"] });
  it("skips Sundays and holidays", () => {
    expect(addWorkingDays("2026-12-24", 1, b)).toBe("2026-12-26"); // Friday is a holiday
    expect(addWorkingDays("2026-12-24", 2, b)).toBe("2026-12-28"); // then Sunday
    expect(addWorkingDays("2026-12-27", 0, b)).toBe("2026-12-28");
    expect(addWorkingDays("2026-12-22", 0, b)).toBe("2026-12-22");
  });
  it("counts the orders ahead", () => {
    expect(leadDays(b, 0, 10)).toBe(2);
    expect(leadDays(b, 95, 10)).toBe(3);
  });
  it("uses the shop's own date", () => {
    expect(today("Asia/Kolkata", new Date("2026-12-19T20:00:00Z"))).toBe("2026-12-20");
    expect(today("America/Detroit", new Date("2026-12-19T20:00:00Z"))).toBe("2026-12-19");
  });
});

describe("price book", () => {
  it.each([
    ["an unknown time zone", { timeZone: "Mars/Base" }],
    ["no materials", { materials: [] }],
    ["the same material twice", { materials: [...book().materials, ...book().materials] }],
    ["no working day", { workDays: [] }],
    ["a misspelled setting", { setupfee: 5 }],
    ["a date that does not exist", { holidays: ["2026-02-30"] }],
  ])("refuses %s", (_name, change) => {
    expect(PriceBook.safeParse({ ...book(), ...change }).success).toBe(false);
  });
});
