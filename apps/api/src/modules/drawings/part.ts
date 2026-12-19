import type { Drawing, Point, Segment } from "./dxf.js";

/** What the price depends on, measured in mm. */
export interface Part {
  width: number;
  height: number;
  /** Metal left in the part, without its holes. */
  areaMm2: number;
  cutLengthMm: number;
  /** One per closed outline: the machine pierces the sheet once for each. */
  pierces: number;
  holes: number;
  /** Narrowest hole, measured along the sheet's edges. Null without holes. */
  smallestHoleMm: number | null;
  /** The outlines as an SVG path, top left at 0,0. */
  path: string;
}
export interface Measured {
  /** Null when the outline is not one closed part, so that nothing can be priced. */
  part: Part | null;
  /** Why a person must look before this can be priced. */
  problems: string[];
  /** What was left out or cleaned up. */
  notes: string[];
}

/** End points closer than this are the same point. CAD exports leave gaps of a few hundredths. */
const JOIN_MM = 0.05;
const MAX_OUTLINES = 2_000;

interface Outline {
  points: Point[];
  area: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function add<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Gives every end point the number of the place it is at, joining places within JOIN_MM. */
function placeFinder() {
  const cells = new Map<string, number[]>();
  const places: Point[] = [];
  return (p: Point): number => {
    const cx = Math.floor(p[0] / JOIN_MM);
    const cy = Math.floor(p[1] / JOIN_MM);
    for (let x = cx - 1; x <= cx + 1; x++)
      for (let y = cy - 1; y <= cy + 1; y++)
        for (const i of cells.get(`${x},${y}`) ?? []) if (Math.hypot(places[i]![0] - p[0], places[i]![1] - p[1]) <= JOIN_MM) return i;
    add(cells, `${cx},${cy}`, places.push(p) - 1);
    return places.length - 1;
  };
}

const middle = (s: Segment): Point => {
  const i = Math.floor((s.points.length - 1) / 2);
  const a = s.points[i]!;
  const b = s.points[s.points.length - 1 - i]!;
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
};

function outline(points: Point[]): Outline {
  let area = 0;
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  points.forEach(([x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length]!;
    area += x * ny - nx * y;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  });
  return { points, area: Math.abs(area) / 2, minX, minY, maxX, maxY };
}

function contains(outer: Outline, inner: Outline): boolean {
  if (outer.area <= inner.area) return false;
  if (inner.minX < outer.minX || inner.maxX > outer.maxX || inner.minY < outer.minY || inner.maxY > outer.maxY) return false;
  const [x, y] = inner.points[0]!;
  let inside = false;
  for (let i = 0, j = outer.points.length - 1; i < outer.points.length; j = i++) {
    const [xi, yi] = outer.points[i]!;
    const [xj, yj] = outer.points[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const list = (counts: Record<string, number>) =>
  Object.entries(counts)
    .map(([type, n]) => `${n} ${type}`)
    .join(", ");
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** Joins the segments into closed outlines, checks that they make one part, and measures it. */
export function measure(drawing: Drawing): Measured {
  const problems: string[] = [];
  const notes: string[] = [];
  if (Object.keys(drawing.unsupported).length) {
    const blocks = drawing.unsupported.INSERT ? " Explode blocks before exporting." : "";
    problems.push(`The drawing has shapes that cannot be read here: ${list(drawing.unsupported)}.${blocks}`);
  }
  if (drawing.bendLayers.length) problems.push(`The part has bends (layer ${drawing.bendLayers.join(", ")}). Only flat cutting is priced.`);
  if (drawing.hiddenLayers.length) notes.push(`Left out, because the layer is switched off: ${drawing.hiddenLayers.join(", ")}.`);
  if (Object.keys(drawing.ignored).length) notes.push(`Not cut: ${list(drawing.ignored)}.`);
  if (!drawing.segments.length) return { part: null, problems: [...problems, "There is no outline to cut."], notes };

  const place = placeFinder();
  const ends: [number, number][] = [];
  const segments: Segment[] = [];
  const between = new Map<string, Segment[]>();
  let twice = 0;
  for (const s of drawing.segments) {
    const a = place(s.points[0]!);
    const b = place(s.points.at(-1)!);
    // Shorter than the gap that is joined up: nothing to cut, and it would look like an outline of its own.
    if (a === b && s.length <= JOIN_MM * 2) continue;
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    const same = between.get(key) ?? [];
    const m = middle(s);
    // Past a few lines between the same two points the outline is refused anyway, so stop comparing.
    if (
      same
        .slice(0, 10)
        .some((o) => Math.abs(o.length - s.length) <= JOIN_MM && Math.hypot(middle(o)[0] - m[0], middle(o)[1] - m[1]) <= JOIN_MM)
    ) {
      twice++;
      continue;
    }
    add(between, key, s);
    ends.push([a, b]);
    segments.push(s);
  }
  if (twice) notes.push(`${many(twice, "line")} drawn twice, counted once.`);

  const at = new Map<number, number[]>();
  ends.forEach(([a, b], i) => {
    add(at, a, i);
    add(at, b, i);
  });
  const loose = [...at.values()].filter((s) => s.length === 1).length;
  const crowded = [...at.values()].filter((s) => s.length > 2).length;
  if (loose) problems.push(`The outline is not closed: ${many(loose, "loose end")}.`);
  if (crowded) problems.push(`More than two lines meet at ${many(crowded, "point")}, so it is not clear what to cut.`);
  if (loose || crowded) return { part: null, problems, notes };

  // Every point now joins exactly two ends, so following the lines always comes back to the start.
  const used = new Set<number>();
  const outlines: Outline[] = [];
  for (let start = 0; start < segments.length; start++) {
    if (used.has(start)) continue;
    const points: Point[] = [];
    let i = start;
    let from = ends[start]![0];
    while (!used.has(i)) {
      used.add(i);
      const [a, b] = ends[i]!;
      const forward = a === from;
      const p = forward ? segments[i]!.points : segments[i]!.points.toReversed();
      for (let k = 0; k < p.length - 1; k++) points.push(p[k]!);
      from = forward ? b : a;
      i = at.get(from)!.find((s) => !used.has(s)) ?? i;
    }
    outlines.push(outline(points));
  }
  if (outlines.length > MAX_OUTLINES)
    return { part: null, problems: [...problems, `The part has more than ${MAX_OUTLINES} outlines.`], notes };

  const body = outlines.reduce((a, b) => (b.area > a.area ? b : a));
  const holes = outlines.filter((o) => o !== body);
  // Stops at the first one found: a file full of nested outlines would otherwise take seconds.
  if (holes.some((h) => !contains(body, h)) || holes.some((h) => holes.some((other) => other !== h && contains(other, h))))
    return { part: null, problems: [...problems, "The file holds more than one part. Upload one part per file."], notes };
  const path = outlines
    .map((o) => `M${o.points.map(([x, y]) => `${+(x - body.minX).toFixed(2)} ${+(body.maxY - y).toFixed(2)}`).join("L")}Z`)
    .join("");
  return {
    part: {
      width: body.maxX - body.minX,
      height: body.maxY - body.minY,
      areaMm2: body.area - holes.reduce((sum, h) => sum + h.area, 0),
      cutLengthMm: segments.reduce((sum, s) => sum + s.length, 0),
      pierces: outlines.length,
      holes: holes.length,
      smallestHoleMm: holes.length ? Math.min(...holes.map((h) => Math.min(h.maxX - h.minX, h.maxY - h.minY))) : null,
      path,
    },
    problems,
    notes,
  };
}
