/** Builds small DXF files for tests. Each helper returns the group codes of one entity. */
type Pairs = (string | number)[];
const layer = (name: string) => [8, name];

export const line = (x1: number, y1: number, x2: number, y2: number, on = "CUT"): Pairs => [
  0,
  "LINE",
  ...layer(on),
  10,
  x1,
  20,
  y1,
  11,
  x2,
  21,
  y2,
];
export const circle = (x: number, y: number, r: number, on = "CUT"): Pairs => [0, "CIRCLE", ...layer(on), 10, x, 20, y, 40, r];
export const arc = (x: number, y: number, r: number, from: number, to: number, normal = 1): Pairs => [
  0,
  "ARC",
  ...layer("CUT"),
  10,
  x,
  20,
  y,
  40,
  r,
  50,
  from,
  51,
  to,
  230,
  normal,
];
/** Points with an optional bulge for the side that starts there. */
export const poly = (points: [number, number, number?][], closed = true, on = "CUT"): Pairs => [
  0,
  "LWPOLYLINE",
  ...layer(on),
  90,
  points.length,
  70,
  closed ? 1 : 0,
  ...points.flatMap(([x, y, bulge]) => [10, x, 20, y, ...(bulge ? [42, bulge] : [])]),
];
export const rect = (x: number, y: number, w: number, h: number, on = "CUT") =>
  poly(
    [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ],
    true,
    on,
  );
export const entity = (type: string, ...pairs: Pairs): Pairs => [0, type, ...layer("CUT"), ...pairs];

export function dxf(entities: Pairs[], o: { insunits?: number | null; layers?: Pairs[] } = {}): string {
  const units = o.insunits === undefined ? 4 : o.insunits;
  const pairs: Pairs = [
    ...[0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1015"],
    ...(units === null ? [] : [9, "$INSUNITS", 70, units]),
    ...[0, "ENDSEC"],
    ...(o.layers ? [0, "SECTION", 2, "TABLES", 0, "TABLE", 2, "LAYER", ...o.layers.flat(), 0, "ENDTAB", 0, "ENDSEC"] : []),
    ...[0, "SECTION", 2, "ENTITIES", ...entities.flat(), 0, "ENDSEC", 0, "EOF"],
  ];
  return pairs.join("\n") + "\n";
}
