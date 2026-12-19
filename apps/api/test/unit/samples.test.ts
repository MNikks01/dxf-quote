import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readDrawing } from "../../src/modules/drawings/dxf.js";
import { measure } from "../../src/modules/drawings/part.js";

const sample = (name: string) => measure(readDrawing(readFileSync(new URL(`../../../../samples/${name}.dxf`, import.meta.url), "utf8")));

describe("the drawings in samples/", () => {
  it("prices the bracket and the flange", () => {
    expect(sample("bracket")).toMatchObject({ problems: [], part: { width: 160, height: 100, holes: 6, pierces: 7 } });
    expect(sample("flange")).toMatchObject({ problems: [], part: { holes: 9 } });
  });
  it("leaves the open outline to a person", () => {
    expect(sample("open-outline")).toMatchObject({ part: null, problems: ["The outline is not closed: 2 loose ends."] });
  });
});
