import { describe, expect, it } from "vitest";
import { DrawingError, readDrawing } from "../../src/modules/drawings/dxf.js";
import { measure } from "../../src/modules/drawings/part.js";
import { arc, circle, dxf, entity, line, poly, rect } from "../dxf.js";

const of = (...entities: Parameters<typeof dxf>[0]) => measure(readDrawing(dxf(entities)));
const partOf = (...entities: Parameters<typeof dxf>[0]) => {
  const m = of(...entities);
  expect(m.problems).toEqual([]);
  return m.part!;
};

describe("measuring a part", () => {
  it("measures a plate with two holes", () => {
    const p = partOf(rect(10, 20, 100, 50), circle(30, 45, 5), circle(90, 45, 10));
    expect([p.width, p.height]).toEqual([100, 50]);
    expect(p.cutLengthMm).toBeCloseTo(300 + 2 * Math.PI * 15, 6);
    expect(p.areaMm2).toBeCloseTo(5000 - Math.PI * 125, -1);
    expect([p.pierces, p.holes]).toEqual([3, 2]);
    expect(p.smallestHoleMm).toBeCloseTo(10, 1);
    expect(p.path.startsWith("M0 50L")).toBe(true);
  });

  it("joins loose lines in any order and direction, across gaps of a few hundredths", () => {
    const p = partOf(line(0, 0, 100, 0), line(0, 50, 0, 0.03), line(100, 50, 100.02, 0), line(100, 50, 0, 50));
    expect(p.pierces).toBe(1);
    expect(p.areaMm2).toBeCloseTo(5000, -1);
  });

  it("follows arcs, bulges and rounded corners", () => {
    // A 100 x 40 slot: two straight sides and two half circles, drawn as arcs and then as one polyline.
    const round = 2 * 60 + Math.PI * 40;
    const a = partOf(line(20, 0, 80, 0), line(80, 40, 20, 40), arc(80, 20, 20, 270, 90), arc(20, 20, 20, 90, 270));
    const b = partOf(
      poly([
        [20, 0],
        [80, 0, 1],
        [80, 40],
        [20, 40, 1],
      ]),
    );
    for (const p of [a, b]) {
      expect(p.cutLengthMm).toBeCloseTo(round, 6);
      expect(p.width).toBeCloseTo(100, 1);
      expect(p.areaMm2).toBeCloseTo(60 * 40 + Math.PI * 400, -1);
    }
  });

  it("reads a bulge to the right as a bite out of the side", () => {
    const p = partOf(
      poly([
        [0, 0],
        [100, 0, -1],
        [100, 40],
        [0, 40],
      ]),
    );
    expect(p.width).toBeCloseTo(100, 6);
    expect(p.areaMm2).toBeCloseTo(4000 - (Math.PI * 400) / 2, -1);
  });

  it("reads arcs stored mirrored, as CAD programs export them from the back", () => {
    // Seen from behind, x is negated: this arc is the right-hand end of the slot.
    const p = partOf(line(20, 0, 80, 0), line(80, 40, 20, 40), arc(-80, 20, 20, 90, 270, -1), arc(20, 20, 20, 90, 270));
    expect(p.width).toBeCloseTo(100, 1);
  });

  it("reads ellipses and splines", () => {
    const e = partOf(entity("ELLIPSE", 10, 0, 20, 0, 11, 50, 21, 0, 40, 0.5, 41, 0, 42, 2 * Math.PI));
    expect(e.areaMm2).toBeCloseTo(Math.PI * 50 * 25, -1);
    expect([e.width, e.height].map(Math.round)).toEqual([100, 50]);
    // A full circle of radius 10 as a rational quadratic spline with nine control points.
    const w = Math.SQRT1_2;
    const control = [
      [10, 0, 1],
      [10, 10, w],
      [0, 10, 1],
      [-10, 10, w],
      [-10, 0, 1],
      [-10, -10, w],
      [0, -10, 1],
      [10, -10, w],
      [10, 0, 1],
    ];
    const knots = [0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4];
    const s = partOf(
      entity("SPLINE", 70, 8, 71, 2, ...knots.flatMap((k) => [40, k]), ...control.flatMap(([x, y, v]) => [10, x!, 20, y!, 41, v!])),
    );
    expect(s.cutLengthMm).toBeCloseTo(2 * Math.PI * 10, 1);
    expect(s.areaMm2).toBeCloseTo(Math.PI * 100, 0);
  });

  it("reads old-style polylines", () => {
    const v = (x: number, y: number) => entity("VERTEX", 10, x, 20, y);
    const p = partOf(entity("POLYLINE", 66, 1, 70, 1), v(0, 0), v(30, 0), v(30, 20), v(0, 20), entity("SEQEND"));
    expect(p.areaMm2).toBe(600);
    expect(of(entity("POLYLINE", 70, 8), v(0, 0), v(1, 1), entity("SEQEND")).problems[0]).toContain("1 POLYLINE");
  });

  it("counts a line drawn twice once", () => {
    const m = of(rect(0, 0, 50, 50), line(50, 0, 0, 0), circle(25, 25, 5), circle(25, 25, 5));
    expect(m.part).toMatchObject({ pierces: 2 });
    expect(m.part!.cutLengthMm).toBeCloseTo(200 + 10 * Math.PI, 6);
    expect(m.notes).toEqual(["2 lines drawn twice, counted once."]);
  });

  it("converts units, and lets the uploader correct them", () => {
    const inches = dxf([rect(0, 0, 2, 1)], { insunits: 1 });
    expect(measure(readDrawing(inches)).part!.width).toBeCloseTo(50.8, 6);
    expect(measure(readDrawing(inches, "mm")).part!.width).toBe(2);
    for (const insunits of [null, 0, 9])
      expect(() => readDrawing(dxf([rect(0, 0, 2, 1)], { insunits }))).toThrow(expect.objectContaining({ code: "units" }));
    expect(measure(readDrawing(dxf([rect(0, 0, 2, 1)], { insunits: null }), "cm")).part!.width).toBe(20);
  });
});

describe("drawings a person must look at", () => {
  it.each([
    ["an open outline", [line(0, 0, 100, 0), line(100, 0, 100, 50)], "2 loose ends"],
    ["a line that branches off", [rect(0, 0, 50, 50), line(0, 0, 25, 25)], "loose end"],
    ["a shared side", [rect(0, 0, 50, 50), poly([[0, 0], [0, -50], [50, -50], [50, 0]], false)], "More than two lines meet at 2 points"], // prettier-ignore
    ["two parts", [rect(0, 0, 50, 50), rect(60, 0, 50, 50)], "more than one part"],
    ["a part inside a hole", [rect(0, 0, 90, 90), circle(45, 45, 30), circle(45, 45, 10)], "more than one part"],
  ])("gives no size for %s", (_name, entities, reason) => {
    const m = of(...entities);
    expect(m.part).toBeNull();
    expect(m.problems.join(" ")).toContain(reason);
  });

  it("flags bends and shapes it cannot read, but still measures the outline", () => {
    const m = of(rect(0, 0, 50, 50), line(0, 25, 50, 25, "Bend lines"), entity("INSERT", 2, "LOGO", 10, 0, 20, 0));
    expect(m.part).toMatchObject({ width: 50, pierces: 1 });
    expect(m.problems).toHaveLength(2);
    expect(m.problems[0]).toContain("1 INSERT");
    expect(m.problems[0]).toContain("Explode blocks");
    expect(m.problems[1]).toContain("Bend lines");
  });

  it("leaves out text, the title sheet and layers that are off, and says so", () => {
    const file = dxf([rect(0, 0, 50, 50), entity("TEXT", 1, "Rev B"), circle(25, 25, 3, "Notes"), [...circle(9, 9, 1), 67, 1]], {
      layers: [[0, "LAYER", 2, "Notes", 70, 0, 62, -3]],
    });
    const m = measure(readDrawing(file));
    expect(m.part!.pierces).toBe(1);
    expect(m.notes).toEqual(["Left out, because the layer is switched off: Notes.", "Not cut: 1 TEXT."]);
  });
});

describe("files that cannot be read", () => {
  it.each([
    ["not a DXF", "hello\nworld\n"],
    ["a binary DXF", "AutoCAD Binary DXF\r\n\x1a"],
    ["an empty file", ""],
    ["no entities", dxf([])],
    ["a broken number", dxf([entity("CIRCLE", 10, "x", 20, 0, 40, 5)])],
    ["a missing number", dxf([entity("CIRCLE", 10, 0, 20, 0)])],
    ["an infinite number", dxf([circle(0, 0, 1e309)])],
    ["a part on the moon", dxf([circle(4e8, 0, 5)])],
    ["a spline without enough knots", dxf([entity("SPLINE", 71, 3, 40, 0, 10, 0, 20, 0)])],
    ["too many entities", dxf(Array.from({ length: 20_001 }, (_, i) => circle(i, 0, 0.2)))],
  ])("refuses %s", (_name, file) => {
    expect(() => readDrawing(file)).toThrow(DrawingError);
  });
});
