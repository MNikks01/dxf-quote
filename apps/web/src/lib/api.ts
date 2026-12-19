import { z } from "zod";

const Env = z.object({
  API_URL: z.string().url().default("http://localhost:3000"),
  /** The team's API key. Read only on the server: pages and server actions call the API, the browser never does. */
  WEB_API_KEY: z.string().min(1).optional(),
});
const env = () => Env.parse({ API_URL: process.env.API_URL || undefined, WEB_API_KEY: process.env.WEB_API_KEY || undefined });

export const Id = z.uuid();

const MoneyPrice = z.object({
  currency: z.string().length(3),
  unit: z.number().int(),
  subtotal: z.number().int(),
  taxName: z.string(),
  taxPercent: z.number(),
  tax: z.number().int(),
  total: z.number().int(),
});
const Status = z.enum(["review", "priced", "accepted", "done"]);
export type Status = z.infer<typeof Status>;
const LineSchema = z.object({
  id: Id,
  number: z.number(),
  status: Status,
  fileName: z.string(),
  material: z.string(),
  thicknessMm: z.number(),
  quantity: z.number(),
  price: MoneyPrice.nullable(),
  buyerName: z.string().nullable(),
  readyBy: z.string().nullable(),
  createdAt: z.string(),
});
const PartSchema = z.object({
  width: z.number(),
  height: z.number(),
  cutLengthMm: z.number(),
  pierces: z.number(),
  holes: z.number(),
  path: z.string().regex(/^[MLZ\d .-]+$/),
});
export type Part = z.infer<typeof PartSchema>;
export const QuoteSchema = LineSchema.extend({
  part: PartSchema.nullable(),
  problems: z.array(z.string()),
  notes: z.array(z.string()),
  costs: z
    .object({
      material: z.number(),
      cutting: z.number(),
      setup: z.number(),
      markup: z.number(),
      topUp: z.number(),
      partsPerSheet: z.number(),
      sheets: z.number(),
    })
    .nullable(),
  steps: z.array(z.object({ quantity: z.number(), unit: z.number() })),
  machineMinutes: z.number().nullable(),
  validUntil: z.string().nullable(),
  buyerEmail: z.string().nullable(),
  timing: z.object({ days: z.number().nullable(), readyBy: z.string().nullable(), expired: z.boolean() }),
});
export type Quote = z.infer<typeof QuoteSchema>;
export const QuoteListSchema = z.object({ quotes: z.array(LineSchema), count: z.record(Status, z.number()) });

const BookSchema = z.object({
  shopName: z.string(),
  shopDetails: z.string(),
  currency: z.string(),
  timeZone: z.string(),
  materials: z.array(
    z.object({
      name: z.string(),
      densityKgPerM3: z.number(),
      pricePerKg: z.number(),
      thicknesses: z.array(z.object({ mm: z.number(), speedMmPerMinute: z.number(), pierceSeconds: z.number() })),
    }),
  ),
  sheetWidthMm: z.number(),
  sheetHeightMm: z.number(),
  gapMm: z.number(),
  machineRatePerHour: z.number(),
  setupFee: z.number(),
  markupPercent: z.number(),
  minimumOrder: z.number(),
  taxName: z.string(),
  taxPercent: z.number(),
  baseDays: z.number(),
  machineMinutesPerDay: z.number(),
  workDays: z.array(z.number()),
  holidays: z.array(z.string()),
  validDays: z.number(),
  maxQuantity: z.number(),
});
export type PriceBook = z.infer<typeof BookSchema>;
export const PriceBookSchema = z.object({ priceBook: BookSchema.nullable() });

const ErrorBody = z.object({
  error: z.string(),
  issues: z.object({ formErrors: z.array(z.string()), fieldErrors: z.record(z.string(), z.array(z.string())) }).optional(),
});

export class NotConfigured extends Error {}
export const configured = () => Boolean(env().WEB_API_KEY);

async function call(path: string, init: RequestInit, fetchImpl: typeof fetch): Promise<Response> {
  const { API_URL, WEB_API_KEY } = env();
  if (!WEB_API_KEY) throw new NotConfigured("WEB_API_KEY is not set");
  return fetchImpl(new URL(path, API_URL), {
    ...init,
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
    headers: { authorization: `Bearer ${WEB_API_KEY}`, "content-type": "application/json", ...(init.headers as Record<string, string>) },
  });
}

/** Server-side GET validated against the contract above, so API drift fails here, not as a broken page. Null on 404. */
export async function apiGet<T>(path: string, schema: z.ZodType<T>, fetchImpl: typeof fetch = fetch): Promise<T | null> {
  const res = await call(path, {}, fetchImpl);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`API ${res.status} for ${path}`);
  return schema.parse(await res.json());
}

/** A file from the API, passed on as it is. Null on any 4xx. */
export async function apiFile(path: string, fetchImpl: typeof fetch = fetch): Promise<Response | null> {
  const res = await call(path, {}, fetchImpl);
  if (res.status >= 500) throw new Error(`API ${res.status} for ${path}`);
  if (!res.ok) return null;
  const headers = new Headers({ "cache-control": "private, no-store" });
  for (const name of ["content-type", "content-disposition"]) headers.set(name, res.headers.get(name) ?? "");
  return new Response(res.body, { headers });
}

export async function apiPost(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  return send("POST", path, body, fetchImpl, headers);
}

export function apiPut(path: string, body: unknown, fetchImpl: typeof fetch = fetch) {
  return send("PUT", path, body, fetchImpl);
}

export function apiDelete(path: string, fetchImpl: typeof fetch = fetch) {
  return send("DELETE", path, undefined, fetchImpl);
}

/** A write for server actions. A 4xx comes back as its message so the form can show it; 5xx throws. */
async function send(
  method: "POST" | "PUT" | "DELETE",
  path: string,
  body: unknown,
  fetchImpl: typeof fetch,
  headers: Record<string, string> = {},
): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  const res = await call(path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, fetchImpl);
  if (res.ok) return { ok: true, data: res.status === 204 ? null : await res.json() };
  if (res.status >= 500) throw new Error(`API ${res.status} for ${path}`);
  const parsed = ErrorBody.safeParse(await res.json().catch(() => null));
  if (!parsed.success) return { ok: false, error: `Request failed (${res.status})` };
  // A validation 400 names the fields at fault, e.g. "email: Invalid".
  const { error, issues } = parsed.data;
  const details = [...(issues?.formErrors ?? []), ...Object.entries(issues?.fieldErrors ?? {}).map(([f, ms]) => `${f}: ${ms.join(", ")}`)];
  return { ok: false, error: details.length ? details.join("; ") : error };
}
