import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../src/app.js";
import { loadConfig } from "../../src/config.js";
import { createMetrics } from "../../src/lib/metrics.js";
import { migrate } from "../../src/lib/migrate.js";
import { ApiKeyRepository } from "../../src/modules/auth/repository.js";
import { addDays, addWorkingDays, today } from "../../src/modules/pricing/calendar.js";
import { book } from "../book.js";
import { dxf, line, rect } from "../dxf.js";
import { inject } from "../inject.js";

const adminUrl = process.env.DATABASE_URL;
const dbName = `dxfquote_test_${process.pid}_${Date.now()}`;
const PLATE = dxf([rect(0, 0, 100, 100)]);
const OPEN = dxf([line(0, 0, 100, 0), line(100, 0, 100, 50)]);
const MISSING = "00000000-0000-4000-8000-000000000000";

interface Quote {
  id: string;
  number: number;
  status: string;
  problems: string[];
  price: { unit: number; total: number; currency: string } | null;
  costs: object | null;
  steps: unknown[];
  validUntil: string | null;
  readyBy: string | null;
  buyerName: string | null;
  timing: { days: number | null; readyBy: string | null; expired: boolean };
}

describe.skipIf(!adminUrl)("quotes (Postgres)", () => {
  let admin: pg.Pool;
  let pool: pg.Pool;
  let app: ReturnType<typeof buildApp>;
  let key: string;
  let otherKey: string;
  let down = false;
  const url = () => {
    const u = new URL(adminUrl!);
    u.pathname = `/${dbName}`;
    return u.toString();
  };
  const config = (extra: Record<string, string> = {}) =>
    loadConfig({
      DATABASE_URL: url(),
      LOG_LEVEL: "silent",
      RATE_LIMIT_PER_MINUTE: "100000",
      UPLOAD_RATE_LIMIT_PER_MINUTE: "100000",
      ...extra,
    });

  const call = (method: "GET" | "POST" | "PUT" | "DELETE", path: string, payload?: object, k = key, headers = {}) =>
    inject(app, { method, url: path, headers: { authorization: `Bearer ${k}`, ...headers }, payload });
  const plate = { fileName: "plate.dxf", dxf: PLATE, material: "Mild steel", thicknessMm: 2, quantity: 10 };
  const upload = async (change: object = {}, k = key) => {
    const res = await call("POST", "/v1/quotes", { ...plate, ...change }, k);
    expect(res.statusCode, res.body).toBe(201);
    return res.json() as Quote;
  };
  const get = async (id: string) => (await call("GET", `/v1/quotes/${id}`)).json() as Quote;
  const buyer = { name: "Asha Rao", email: "asha@example.com" };

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: adminUrl });
    await admin.query(`CREATE DATABASE ${dbName}`);
    pool = new pg.Pool({ connectionString: url() });
    await migrate(pool);
    app = buildApp({ config: config(), pool, isShuttingDown: () => down });
  });
  afterAll(async () => {
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS ${dbName}`);
    await admin?.end();
  });
  beforeEach(async () => {
    const keys = new ApiKeyRepository(pool);
    key = await keys.create("shop");
    otherKey = await keys.create("other shop");
    expect((await call("PUT", "/v1/price-book", book())).statusCode).toBe(200);
  });

  it("goes from a drawing to a finished order", async () => {
    const q = await upload();
    expect(q).toMatchObject({ number: 1, status: "priced", problems: [], price: { unit: 2_600, total: 30_680, currency: "INR" } });
    const now = today("Asia/Kolkata");
    const ready = addWorkingDays(now, 2, book());
    expect(q.timing).toEqual({ days: 2, readyBy: ready, expired: false });
    expect(q.validUntil).toBe(addDays(now, 7));

    const accepted = await call("POST", `/v1/quotes/${q.id}/accept`, buyer);
    expect(accepted.json()).toMatchObject({ status: "accepted", readyBy: ready, buyerName: "Asha Rao" });
    // Accepting again keeps the first buyer and the first promise.
    const again = await call("POST", `/v1/quotes/${q.id}/accept`, { name: "Someone Else", email: "x@example.com" });
    expect(again.json()).toMatchObject({ buyerName: "Asha Rao", readyBy: ready });

    expect((await call("POST", `/v1/quotes/${q.id}/done`)).json()).toMatchObject({ status: "done" });
    expect((await call("POST", `/v1/quotes/${q.id}/done`)).statusCode).toBe(200);
  });

  it("puts accepted orders ahead of new ones, and finished ones out of the way", async () => {
    // 400 mm at 1000 mm/min and one pierce is half a minute each: 300 parts are 150 minutes of a 100-minute day.
    const big = await upload({ quantity: 300 });
    expect(big.timing.days).toBe(3);
    expect((await upload()).timing.days).toBe(2);
    await call("POST", `/v1/quotes/${big.id}/accept`, buyer);
    const next = await upload();
    expect(next.timing.days).toBe(3);
    await call("POST", `/v1/quotes/${big.id}/done`);
    expect((await get(next.id)).timing.days).toBe(2);
  });

  it("does not promise the same machine time to two buyers who accept together", async () => {
    const [a, b] = await Promise.all([upload({ quantity: 180 }), upload({ quantity: 180 })]);
    await Promise.all([a, b].map((q) => call("POST", `/v1/quotes/${q.id}/accept`, buyer)));
    const dates = (await Promise.all([get(a.id), get(b.id)])).map((q) => q.readyBy).sort();
    const now = today("Asia/Kolkata");
    expect(dates).toEqual([addWorkingDays(now, 2, book()), addWorkingDays(now, 3, book())]);
  });

  it("gives concurrent uploads their own numbers", async () => {
    const quotes = await Promise.all(Array.from({ length: 8 }, () => upload()));
    expect(quotes.map((q) => q.number).sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("gives no price for a doubtful drawing until a person sets one", async () => {
    const q = await upload({ dxf: OPEN, quantity: 4 });
    expect(q).toMatchObject({ status: "review", price: null, costs: null, steps: [], timing: { days: null, readyBy: null } });
    expect(q.problems).toEqual(["The outline is not closed: 2 loose ends."]);
    expect((await call("POST", `/v1/quotes/${q.id}/accept`, buyer)).statusCode).toBe(409);
    expect((await call("GET", `/v1/quotes/${q.id}/quote.pdf`)).statusCode).toBe(409);

    const priced = await call("POST", `/v1/quotes/${q.id}/price`, { unitPrice: 125.5, leadDays: 4 });
    expect(priced.json()).toMatchObject({ status: "priced", price: { unit: 12_550, total: 59_236 }, timing: { days: 4 } });
    expect((await call("POST", `/v1/quotes/${q.id}/price`, { unitPrice: 1, leadDays: 1 })).statusCode).toBe(409);
    expect((await call("POST", `/v1/quotes/${q.id}/accept`, buyer)).json()).toMatchObject({ status: "accepted" });
  });

  it("sends parts that do not suit the shop to a person", async () => {
    const wide = await upload({ dxf: dxf([rect(0, 0, 1200, 600)]) });
    expect(wide).toMatchObject({ status: "review", price: null });
    expect(wide.problems[0]).toContain("does not fit");
    await call("PUT", "/v1/price-book", book({ machineMinutesPerDay: 1 }));
    expect((await upload({ quantity: 1000 })).problems).toEqual(["This would take the machine more than a year."]);
  });

  it("keeps a quote's price when the price book changes, and refuses an expired one", async () => {
    const q = await upload();
    await call("PUT", "/v1/price-book", book({ setupFee: 5000 }));
    expect((await get(q.id)).price!.unit).toBe(2_600);
    await pool.query("UPDATE quotes SET valid_until = '2020-01-01' WHERE id = $1", [q.id]);
    expect((await get(q.id)).timing.expired).toBe(true);
    const res = await call("POST", `/v1/quotes/${q.id}/accept`, buyer);
    expect([res.statusCode, res.body]).toEqual([409, expect.stringContaining("expired")]);
  });

  it("makes a PDF and returns the drawing as it was uploaded", async () => {
    const q = await upload({ fileName: 'प्लेट "1".dxf' });
    const pdf = await request(app)
      .get(`/v1/quotes/${q.id}/quote.pdf`)
      .set("authorization", `Bearer ${key}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");
    expect((pdf.body as Buffer).subarray(-6).toString()).toContain("%%EOF");
    const file = await call("GET", `/v1/quotes/${q.id}/drawing.dxf`);
    expect(file.headers["content-disposition"]).toBe('attachment; filename="Q-0001.dxf"');
    expect(file.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("lists quotes by status, newest first, a page at a time", async () => {
    for (let i = 0; i < 3; i++) await upload();
    await upload({ dxf: OPEN });
    const all = (await call("GET", "/v1/quotes?limit=2")).json() as { quotes: Quote[]; count: object };
    expect(all.quotes.map((q) => q.number)).toEqual([4, 3]);
    expect(all.count).toEqual({ review: 1, priced: 3, accepted: 0, done: 0 });
    expect(all.quotes[0]).not.toHaveProperty("buyerEmail");
    const rest = (await call("GET", "/v1/quotes?status=priced&limit=2&offset=2")).json() as { quotes: Quote[] };
    expect(rest.quotes.map((q) => q.number)).toEqual([1]);
    expect((await call("GET", "/v1/quotes?limit=1000")).statusCode).toBe(400);
  });

  it("replays a retried upload instead of making a second quote", async () => {
    const send = (payload: object) => call("POST", "/v1/quotes", payload, key, { "idempotency-key": "upload-0001" });
    const first = await send(plate);
    const retry = await send(plate);
    expect(retry.headers["idempotent-replayed"]).toBe("true");
    expect(retry.json()).toEqual(first.json());
    expect((await send({ ...plate, quantity: 11 })).statusCode).toBe(422);
    expect(((await call("GET", "/v1/quotes")).json() as { quotes: unknown[] }).quotes).toHaveLength(1);
  });

  it("explains what is wrong with a request", async () => {
    const bad = async (change: object) => {
      const res = await call("POST", "/v1/quotes", { ...plate, ...change });
      return [res.statusCode, (res.json() as { error: string }).error];
    };
    expect(await bad({ dxf: "not a drawing\n" })).toEqual([400, "This is not a DXF file, or it is damaged."]);
    expect(await bad({ dxf: dxf([rect(0, 0, 9, 9)], { insunits: 0 }) })).toEqual([400, expect.stringContaining("which units")]);
    expect(await bad({ material: "Brass" })).toEqual([400, expect.stringContaining("not in this shop's price book")]);
    expect(await bad({ quantity: 1001 })).toEqual([400, "Ask for at most 1000 parts"]);
    for (const change of [
      { quantity: 0 },
      { quantity: 1.5 },
      { units: "furlong" },
      { fileName: "a\nb" },
      { dxf: "\0" },
      { dxf: "1".repeat(2_000_001) },
    ])
      expect(await bad(change)).toEqual([400, "Invalid request"]);
    expect((await call("POST", "/v1/quotes", { ...plate, dxf: "1".repeat(4_000_001) })).statusCode).toBe(413);
    const q = await upload();
    expect((await call("POST", `/v1/quotes/${q.id}/accept`, { name: "A", email: "nope" })).statusCode).toBe(400);
    expect((await call("POST", `/v1/quotes/${q.id}/done`)).statusCode).toBe(409);
    expect((await call("GET", "/v1/quotes/1")).statusCode).toBe(400);
    expect((await call("PUT", "/v1/price-book", { shopName: "x" })).statusCode).toBe(400);
  });

  it("needs a price book first", async () => {
    expect((await call("GET", "/v1/price-book", undefined, otherKey)).json()).toEqual({ priceBook: null });
    expect((await call("POST", "/v1/quotes", plate, otherKey)).statusCode).toBe(409);
    expect((await call("POST", `/v1/quotes/${MISSING}/accept`, buyer, otherKey)).statusCode).toBe(404);
  });

  it("refuses a missing or revoked key, and hides one shop's quotes from another", async () => {
    const q = await upload();
    await call("PUT", "/v1/price-book", book(), otherKey);
    const routes: ["GET" | "POST" | "PUT" | "DELETE", string, object?][] = [
      ["GET", `/v1/quotes/${q.id}`],
      ["GET", `/v1/quotes/${q.id}/quote.pdf`],
      ["GET", `/v1/quotes/${q.id}/drawing.dxf`],
      ["POST", `/v1/quotes/${q.id}/price`, { unitPrice: 1, leadDays: 1 }],
      ["POST", `/v1/quotes/${q.id}/accept`, buyer],
      ["POST", `/v1/quotes/${q.id}/done`],
      ["DELETE", `/v1/quotes/${q.id}`],
    ];
    for (const [method, path, payload] of routes) {
      expect((await call(method, path, payload, otherKey)).statusCode, path).toBe(404);
      expect((await call(method, path, payload, "dxq_wrong")).statusCode, path).toBe(401);
      expect((await inject(app, { method, url: path, payload })).statusCode, path).toBe(401);
    }
    for (const [method, path] of [
      ["GET", "/v1/quotes"],
      ["POST", "/v1/quotes"],
      ["GET", "/v1/price-book"],
      ["PUT", "/v1/price-book"],
    ] as const)
      // prettier-ignore
      expect((await call(method, path, undefined, "dxq_wrong")).statusCode).toBe(401);
    expect((await get(q.id)).status).toBe("priced");
    await pool.query("UPDATE api_keys SET revoked_at = now() WHERE name = 'shop'");
    expect((await call("GET", `/v1/quotes/${q.id}`)).statusCode).toBe(401);
  });

  it("deletes a quote with its drawing, its buyer and the copy kept for retries", async () => {
    const q = (await call("POST", "/v1/quotes", plate, key, { "idempotency-key": "upload-0002" })).json() as Quote;
    await expect.poll(async () => (await pool.query("SELECT 1 FROM idempotency_keys WHERE response->>'id' = $1", [q.id])).rowCount).toBe(1);
    expect((await call("DELETE", `/v1/quotes/${q.id}`)).statusCode).toBe(204);
    expect((await call("DELETE", `/v1/quotes/${q.id}`)).statusCode).toBe(404);
    expect((await pool.query("SELECT 1 FROM quotes WHERE id = $1", [q.id])).rowCount).toBe(0);
    expect((await pool.query("SELECT 1 FROM idempotency_keys WHERE response->>'id' = $1", [q.id])).rowCount).toBe(0);
    expect((await upload()).number).toBe(2); // a number is never used twice
  });

  it("limits uploads per shop", async () => {
    const strict = buildApp({ config: config({ UPLOAD_RATE_LIMIT_PER_MINUTE: "2" }), pool });
    const send = (k: string) =>
      inject(strict, { method: "POST", url: "/v1/quotes", headers: { authorization: `Bearer ${k}` }, payload: plate });
    expect([(await send(key)).statusCode, (await send(key)).statusCode, (await send(key)).statusCode]).toEqual([201, 201, 429]);
    expect((await send(otherKey)).statusCode).toBe(409);
  });

  it("reports readiness, request ids, CORS and metrics", async () => {
    expect((await inject(app, "/readyz")).statusCode).toBe(200);
    down = true;
    expect((await inject(app, "/readyz")).statusCode).toBe(503);
    expect((await inject(app, "/healthz")).statusCode).toBe(200);
    down = false;
    const res = await inject(app, { url: "/healthz", headers: { "x-request-id": "abc-1", origin: "https://evil.example" } });
    expect(res.headers["x-request-id"]).toBe("abc-1");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    expect((await inject(app, "/metrics")).body).toContain('quotes_total{result="priced"}');
  });

  it("hides the details when Postgres is down", async () => {
    const dead = new pg.Pool({ connectionString: "postgres://x:y@127.0.0.1:1/z", connectionTimeoutMillis: 500 });
    const broken = buildApp({ config: config(), pool: dead, metrics: createMetrics() });
    expect((await inject(broken, "/readyz")).statusCode).toBe(503);
    const res = await inject(broken, { url: "/v1/quotes", headers: { authorization: `Bearer ${key}` } });
    expect([res.statusCode, res.json()]).toEqual([500, { error: "Internal Server Error" }]);
    await dead.end();
  });
});
