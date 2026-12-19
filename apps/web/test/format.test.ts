import { describe, expect, it } from "vitest";
import { day, money, parts, quoteNumber } from "@/lib/format";
import { isShop } from "@/lib/shop";

describe("formatting", () => {
  it("groups rupees the Indian way", () => {
    expect(money(12_345_678_90, "INR")).toBe("₹1,23,45,678.90");
    expect(money(123_456, "USD")).toBe("$1,234.56");
  });
  it("shows dates without shifting them", () => {
    expect(day("2026-12-22")).toBe("Tue 22 Dec");
    expect([quoteNumber(7), parts(1), parts(1200)]).toEqual(["Q-0007", "1 part", "1,200 parts"]);
  });
});

describe("the shop's password", () => {
  const basic = (s: string) => `Basic ${Buffer.from(s).toString("base64")}`;
  it("lets in only the right one", () => {
    expect(isShop(basic("shop:correct horse"), "correct horse")).toBe(true);
    expect(isShop(basic("anyone:a:b"), "a:b")).toBe(true);
    for (const bad of [null, "", "Basic", basic("shop:wrong"), basic("shop:"), "Bearer correct horse"])
      expect(isShop(bad, "correct horse")).toBe(false);
  });
  it("lets nobody in when none is set", () => {
    for (const unset of ["", undefined]) expect(isShop(basic("shop:"), unset)).toBe(false);
  });
});
