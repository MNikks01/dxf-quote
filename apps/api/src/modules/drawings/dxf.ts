/** Reads the 2D cutting geometry of an ASCII DXF file into polylines in millimetres. No file system, no database. */

export type Point = readonly [number, number];
/** One drawn entity (or one straight or curved stretch of a polyline), flattened within TOLERANCE. */
export interface Segment {
  points: Point[];
  length: number;
}
export interface Drawing {
  segments: Segment[];
  /** Text, dimensions and the like, by type: present but not cut. */
  ignored: Record<string, number>;
  /** Geometry this reader does not handle, by type. A price without it would be wrong. */
  unsupported: Record<string, number>;
  /** Layers whose name says they are bends. */
  bendLayers: string[];
  /** Layers switched off in the drawing that hold geometry, which is left out. */
  hiddenLayers: string[];
}

/** The file cannot be read at all. The message is safe to show to the person who uploaded it. */
export class DrawingError extends Error {
  readonly status = 400;
  readonly expose = true;
  constructor(
    message: string,
    readonly code: "unreadable" | "units",
  ) {
    super(message);
  }
}

export const UNITS = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 } as const;
export type Unit = keyof typeof UNITS;
const INSUNITS: Record<number, Unit> = { 1: "in", 2: "ft", 4: "mm", 5: "cm", 6: "m" };

/** Largest gap between a curve and the straight lines that replace it, in mm. */
const TOLERANCE = 0.02;
const MAX_ENTITIES = 20_000;
const MAX_POINTS = 200_000;
/** 1 km: far beyond any sheet, and small enough that arithmetic on it stays exact enough. */
const MAX_COORDINATE = 1_000_000;
const NOT_CUT = new Set(
  "TEXT MTEXT ATTDEF ATTRIB DIMENSION ARC_DIMENSION LEADER MULTILEADER MLEADER TOLERANCE HATCH POINT VIEWPORT IMAGE WIPEOUT ACAD_TABLE SEQEND".split(
    " ",
  ),
);

type Pair = readonly [code: number, value: string];
interface Entity {
  type: string;
  pairs: Pair[];
}

function readPairs(text: string): Pair[] {
  if (text.startsWith("AutoCAD Binary DXF")) throw new DrawingError("This is a binary DXF. Save it as an ASCII (text) DXF.", "unreadable");
  const lines = text.split(/\r\n|\n|\r/);
  const pairs: Pair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i]!.trim();
    if (code === "" && i >= lines.length - 2) break;
    if (!/^-?\d{1,4}$/.test(code)) throw new DrawingError("This is not a DXF file, or it is damaged.", "unreadable");
    pairs.push([Number(code), lines[i + 1]!.trim()]);
  }
  return pairs;
}

/** Splits the file into entities per section. */
function readSections(pairs: Pair[]) {
  const sections = new Map<string, Entity[]>();
  const header = new Map<string, string>();
  let section: string | undefined;
  let entity: Entity | undefined;
  let variable = "";
  for (let i = 0; i < pairs.length; i++) {
    const [code, value] = pairs[i]!;
    if (code === 0) {
      entity = undefined;
      if (value === "SECTION") {
        const next = pairs[i + 1];
        section = next?.[0] === 2 ? next[1] : undefined;
        i++;
      } else if (value === "ENDSEC") section = undefined;
      else if (value === "EOF") break;
      else if (section) {
        entity = { type: value, pairs: [] };
        const list = sections.get(section) ?? [];
        list.push(entity);
        sections.set(section, list);
      }
    } else if (section === "HEADER") {
      if (code === 9) variable = value;
      else if (!header.has(variable)) header.set(variable, value);
    } else entity?.pairs.push([code, value]);
  }
  return { sections, header };
}

function num(value: string): number {
  const n = Number(value);
  if (value === "" || !Number.isFinite(n)) throw new DrawingError("The drawing holds a number that cannot be read.", "unreadable");
  return n;
}
const first = (e: Entity, code: number) => e.pairs.find((p) => p[0] === code)?.[1];
const value = (e: Entity, code: number, fallback?: number) => {
  const v = first(e, code);
  if (v !== undefined) return num(v);
  if (fallback === undefined) throw new DrawingError(`The drawing has a ${e.type} with missing values.`, "unreadable");
  return fallback;
};
const all = (e: Entity, code: number) => e.pairs.filter((p) => p[0] === code).map((p) => num(p[1]));

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const pathLength = (points: Point[]) => points.reduce((sum, p, i) => (i ? sum + distance(points[i - 1]!, p) : 0), 0);

/** How many straight lines replace an arc so that none is further than TOLERANCE from it. */
const arcSteps = (radius: number, sweep: number) => {
  const step = radius > TOLERANCE ? 2 * Math.acos(1 - TOLERANCE / radius) : Math.PI / 4;
  return Math.max(2, Math.min(2_000, Math.ceil(Math.abs(sweep) / step)));
};

function arc(center: Point, radius: number, start: number, sweep: number): Segment {
  const n = arcSteps(radius, sweep);
  const points = Array.from({ length: n + 1 }, (_, i): Point => {
    const a = start + (sweep * i) / n;
    return [center[0] + radius * Math.cos(a), center[1] + radius * Math.sin(a)];
  });
  if (Math.abs(Math.abs(sweep) - 2 * Math.PI) < 1e-9) points[n] = points[0]!;
  return { points, length: radius * Math.abs(sweep) };
}

/** One side of a polyline. A bulge is the tangent of a quarter of the arc's angle, positive anticlockwise. */
function side(a: Point, b: Point, bulge: number): Segment {
  const chord = distance(a, b);
  if (Math.abs(bulge) < 1e-9 || chord === 0) return { points: [a, b], length: chord };
  const offset = (chord * (1 - bulge * bulge)) / (4 * bulge);
  const center: Point = [(a[0] + b[0]) / 2 - ((b[1] - a[1]) / chord) * offset, (a[1] + b[1]) / 2 + ((b[0] - a[0]) / chord) * offset];
  const s = arc(center, distance(center, a), Math.atan2(a[1] - center[1], a[0] - center[0]), 4 * Math.atan(bulge));
  s.points[0] = a;
  s.points[s.points.length - 1] = b;
  return s;
}

function polyline(vertices: { at: Point; bulge: number }[], closed: boolean): Segment[] {
  const out: Segment[] = [];
  for (let i = 0; i < vertices.length - (closed ? 0 : 1); i++)
    out.push(side(vertices[i]!.at, vertices[(i + 1) % vertices.length]!.at, vertices[i]!.bulge));
  return out;
}

/** The ellipse's axes come with its own normal, so a mirrored one needs no special case. */
function ellipse(e: Entity): Segment {
  const center: Point = [value(e, 10), value(e, 20)];
  const major: Point = [value(e, 11), value(e, 21)];
  const ratio = value(e, 40) * (value(e, 230, 1) < 0 ? -1 : 1);
  const start = value(e, 41, 0);
  let sweep = value(e, 42, 2 * Math.PI) - start;
  if (sweep <= 0) sweep += 2 * Math.PI;
  const n = arcSteps(Math.hypot(...major), sweep);
  const points = Array.from({ length: n + 1 }, (_, i): Point => {
    const c = Math.cos(start + (sweep * i) / n);
    const s = Math.sin(start + (sweep * i) / n) * ratio;
    return [center[0] + major[0] * c - major[1] * s, center[1] + major[1] * c + major[0] * s];
  });
  if (Math.abs(sweep - 2 * Math.PI) < 1e-6) points[n] = points[0]!;
  return { points, length: pathLength(points) };
}

/** A NURBS curve, evaluated with de Boor's algorithm and split until it is flat enough. Undefined if it has no control points. */
function spline(e: Entity): Segment | undefined {
  const degree = value(e, 71);
  const knots = all(e, 40);
  const xs = all(e, 10);
  const ys = all(e, 20);
  const weights = all(e, 41);
  if (xs.length === 0) return undefined;
  if (degree < 1 || degree > 11 || ys.length !== xs.length || knots.length !== xs.length + degree + 1)
    throw new DrawingError("The drawing has a spline that cannot be read.", "unreadable");
  const at = (t: number): Point => {
    let k = degree;
    while (k < xs.length - 1 && t >= knots[k + 1]!) k++;
    const d = Array.from({ length: degree + 1 }, (_, j) => {
      const i = j + k - degree;
      const w = weights[i] ?? 1;
      return [xs[i]! * w, ys[i]! * w, w] as [number, number, number];
    });
    for (let r = 1; r <= degree; r++)
      for (let j = degree; j >= r; j--) {
        const low = knots[j + k - degree]!;
        const span = knots[j + 1 + k - r]! - low;
        const a = span === 0 ? 0 : (t - low) / span;
        for (const c of [0, 1, 2] as const) d[j]![c] = (1 - a) * d[j - 1]![c] + a * d[j]![c];
      }
    const [x, y, w] = d[degree]!;
    return [x / w, y / w];
  };
  const points: Point[] = [];
  const split = (t0: number, p0: Point, t1: number, p1: Point, depth: number) => {
    const t = (t0 + t1) / 2;
    const p = at(t);
    const flat = distance(p, [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2]) < TOLERANCE / 2;
    if (flat || depth === 0) points.push(p, p1);
    else {
      split(t0, p0, t, p, depth - 1);
      split(t, p, t1, p1, depth - 1);
    }
  };
  const stops = [...new Set(knots.slice(degree, xs.length + 1))];
  points.push(at(stops[0]!));
  for (let i = 1; i < stops.length; i++) {
    // Four starting pieces, because an S-shaped piece can pass through its own middle and look flat.
    for (let q = 0; q < 4; q++) {
      const t0 = stops[i - 1]! + ((stops[i]! - stops[i - 1]!) * q) / 4;
      const t1 = stops[i - 1]! + ((stops[i]! - stops[i - 1]!) * (q + 1)) / 4;
      split(t0, points.at(-1)!, t1, at(t1), 8);
    }
  }
  return { points, length: pathLength(points) };
}

/** Arcs and polylines seen from behind (normal 0,0,-1, common in CAD exports) are stored mirrored. */
const mirrored = (s: Segment): Segment => ({ ...s, points: s.points.map(([x, y]): Point => [-x, y]) });

const hasOwnPlane = new Set(["CIRCLE", "ARC", "LWPOLYLINE", "POLYLINE"]);

/** `unit` overrides what the file says; without it, a file that does not state its units is refused. */
export function readDrawing(text: string, unit?: Unit): Drawing {
  const { sections, header } = readSections(readPairs(text));
  const entities = sections.get("ENTITIES");
  if (!entities?.length) throw new DrawingError("There is nothing to cut in this file.", "unreadable");
  if (entities.length > MAX_ENTITIES) throw new DrawingError(`The drawing has more than ${MAX_ENTITIES} entities.`, "unreadable");
  const stated = INSUNITS[Number(header.get("$INSUNITS") ?? 0)];
  const used = unit ?? stated;
  if (!used) throw new DrawingError("The file does not say which units it uses. Choose them.", "units");
  const scale = UNITS[used];

  const off = new Set<string>();
  for (const layer of sections.get("TABLES") ?? [])
    if (layer.type === "LAYER" && (value(layer, 62, 7) < 0 || (value(layer, 70, 0) & 1) === 1)) off.add(first(layer, 2) ?? "");

  const out: Drawing = { segments: [], ignored: {}, unsupported: {}, bendLayers: [], hiddenLayers: [] };
  const bend = new Set<string>();
  const hidden = new Set<string>();
  const count = (into: Record<string, number>, type: string) => (into[type] = (into[type] ?? 0) + 1);
  let points = 0;

  for (let i = 0; i < entities.length; i++) {
    const e = entities[i]!;
    // Vertices of an old-style polyline follow it as entities of their own.
    const vertices: Entity[] = [];
    if (e.type === "POLYLINE") while (entities[i + 1]?.type === "VERTEX") vertices.push(entities[++i]!);
    if (value(e, 67, 0) === 1) continue; // paper space: the title sheet, not the part
    if (NOT_CUT.has(e.type)) {
      if (e.type !== "SEQEND") count(out.ignored, e.type);
      continue;
    }
    const layer = first(e, 8) ?? "0";
    if (off.has(layer)) {
      hidden.add(layer);
      continue;
    }
    if (/bend|fold/i.test(layer)) {
      bend.add(layer);
      continue;
    }
    const normal = value(e, 230, 1);
    const tilted = Math.abs(value(e, 210, 0)) > 1e-6 || Math.abs(value(e, 220, 0)) > 1e-6;
    let segments: Segment[] | undefined;
    if (!tilted) segments = flatten(e, vertices);
    if (!segments) {
      count(out.unsupported, e.type);
      continue;
    }
    for (const s of segments) {
      if (s.length === 0) continue;
      const turned = normal < 0 && hasOwnPlane.has(e.type) ? mirrored(s) : s;
      points += s.points.length;
      if (points > MAX_POINTS) throw new DrawingError("The drawing is too detailed to price here.", "unreadable");
      const scaled = turned.points.map(([x, y]): Point => [x * scale, y * scale]);
      if (scaled.some((p) => Math.abs(p[0]) > MAX_COORDINATE || Math.abs(p[1]) > MAX_COORDINATE))
        throw new DrawingError("The drawing is more than 1 km from its origin. Check its units.", "unreadable");
      out.segments.push({ points: scaled, length: s.length * scale });
    }
  }
  out.bendLayers = [...bend];
  out.hiddenLayers = [...hidden];
  return out;
}

/** The entity as segments, or undefined when it is a kind this reader does not handle. */
function flatten(e: Entity, vertices: Entity[]): Segment[] | undefined {
  switch (e.type) {
    case "LINE": {
      const a: Point = [value(e, 10), value(e, 20)];
      const b: Point = [value(e, 11), value(e, 21)];
      return [{ points: [a, b], length: distance(a, b) }];
    }
    case "CIRCLE":
      return [arc([value(e, 10), value(e, 20)], Math.abs(value(e, 40)), 0, 2 * Math.PI)];
    case "ARC": {
      const start = (value(e, 50) * Math.PI) / 180;
      let sweep = (value(e, 51) * Math.PI) / 180 - start;
      while (sweep <= 0) sweep += 2 * Math.PI;
      while (sweep > 2 * Math.PI) sweep -= 2 * Math.PI;
      return [arc([value(e, 10), value(e, 20)], Math.abs(value(e, 40)), start, sweep)];
    }
    case "LWPOLYLINE": {
      const list: { at: [number, number]; bulge: number }[] = [];
      for (const [code, v] of e.pairs) {
        if (code === 10) list.push({ at: [num(v), 0], bulge: 0 });
        else if (code === 20 && list.length) list.at(-1)!.at[1] = num(v);
        else if (code === 42 && list.length) list.at(-1)!.bulge = num(v);
      }
      return polyline(list, (value(e, 70, 0) & 1) === 1);
    }
    case "POLYLINE": {
      const flags = value(e, 70, 0);
      if (flags & ~(1 | 128)) return undefined; // curve-fitted, 3D or mesh
      return polyline(
        vertices.map((v) => ({ at: [value(v, 10), value(v, 20)], bulge: value(v, 42, 0) })),
        (flags & 1) === 1,
      );
    }
    case "ELLIPSE":
      return [ellipse(e)];
    case "SPLINE": {
      const s = spline(e);
      return s && [s];
    }
    default:
      return undefined;
  }
}
