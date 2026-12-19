import { describe, expect, it } from "vitest";
import { readDrawing } from "../../src/modules/drawings/dxf.js";
import { measure } from "../../src/modules/drawings/part.js";
import { circle, dxf, line, rect } from "../dxf.js";

describe("a slow drawing", () => {
  it("is still read in well under a second at the size limits", () => {
    const holes = Array.from({ length: 1_999 }, (_, i) => circle(10 + (i % 50) * 10, 10 + Math.floor(i / 50) * 10, 4));
    const nested = Array.from({ length: 1_500 }, (_, i) => circle(0, 0, 2 + i * 0.1));
    const star = Array.from({ length: 19_000 }, (_, i) => line(0, 0, Math.cos(i) * 100, Math.sin(i) * 100));
    // A bulge this shallow needs few points, so the file stays under the point limit.
    const same = Array.from({ length: 19_000 }, (_, i) => [0, "LWPOLYLINE", 8, "0", 70, 0, 10, 0, 20, 0, 42, i / 1e6 + 1e-6, 10, 9, 20, 0]);
    const time = (name: string, file: string) => {
      const start = performance.now();
      const { part } = measure(readDrawing(file));
      const ms = performance.now() - start;
      console.log(`${name}: ${Math.round(ms)} ms, ${file.length} bytes, ${part ? "measured" : "refused"}`);
      return ms;
    };
    expect(time("1,999 holes", dxf([rect(0, 0, 520, 420), ...holes]))).toBeLessThan(1_000);
    expect(time("1,500 nested circles", dxf(nested))).toBeLessThan(1_000);
    expect(time("19,000 lines from one point", dxf(star))).toBeLessThan(1_000);
    expect(time("19,000 arcs between two points", dxf(same))).toBeLessThan(1_000);
  });
});
