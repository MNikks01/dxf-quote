import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { apiFile, apiGet, apiPost, Id, NotConfigured, QuoteSchema } from "@/lib/api";

const reply = (status: number, body: unknown) => {
  const calls: RequestInit[] = [];
  const impl: typeof fetch = (_url, init) => {
    calls.push(init ?? {});
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
  return Object.assign(impl, { calls });
};
const Schema = z.object({ quotes: z.array(z.object({ id: z.number() })) });

describe("API client", () => {
  beforeEach(() => {
    process.env.WEB_API_KEY = "dxq_test";
  });
  afterEach(() => {
    delete process.env.API_URL;
    delete process.env.WEB_API_KEY;
  });

  it("sends the server-side key and validates the response", async () => {
    const f = reply(200, { quotes: [] });
    expect(await apiGet("/v1/quotes", Schema, f)).toEqual({ quotes: [] });
    expect(f.calls[0]!.headers).toMatchObject({ authorization: "Bearer dxq_test" });
    await expect(apiGet("/v1/quotes", Schema, reply(200, { quotes: [{ id: "x" }] }))).rejects.toThrow();
  });

  it("maps 404 to null, shows 4xx messages to forms and throws on 5xx", async () => {
    expect(await apiGet("/x", Schema, reply(404, {}))).toBeNull();
    await expect(apiGet("/x", Schema, reply(503, {}))).rejects.toThrow(/API 503/);
    expect(await apiPost("/v1/quotes", {}, {}, reply(400, { error: "from: Required" }))).toEqual({
      ok: false,
      error: "from: Required",
    });
    const invalid = { error: "Invalid request", issues: { formErrors: [], fieldErrors: { from: ["Invalid email"], text: ["Too long"] } } };
    expect(await apiPost("/v1/quotes", {}, {}, reply(400, invalid))).toEqual({ ok: false, error: "from: Invalid email; text: Too long" });
    expect(await apiPost("/v1/quotes", {}, {}, reply(201, { id: 1 }))).toEqual({ ok: true, data: { id: 1 } });
    await expect(apiPost("/v1/quotes", {}, {}, reply(500, {}))).rejects.toThrow(/API 500/);
  });

  it("refuses to run without a key or with a malformed API_URL", async () => {
    delete process.env.WEB_API_KEY;
    await expect(apiGet("/x", Schema, reply(200, {}))).rejects.toBeInstanceOf(NotConfigured);
    process.env.WEB_API_KEY = "dxq_test";
    process.env.API_URL = "not a url";
    await expect(apiGet("/x", Schema, reply(200, {}))).rejects.toThrow();
  });

  it("accepts only random ids, and only drawing commands in a path", () => {
    const id = "0b8f8a54-9c1e-4b43-8f6e-2f1f0f9f8a11";
    expect(Id.safeParse(id).success).toBe(true);
    for (const bad of ["1", "../x", `${id}/accept`]) expect(Id.safeParse(bad).success).toBe(false);
    const part = QuoteSchema.shape.part;
    const ok = { width: 1, height: 1, cutLengthMm: 4, pierces: 1, holes: 0, path: "M0 0L1.5 0L-1 2Z" };
    expect(part.safeParse(ok).success).toBe(true);
    expect(part.safeParse({ ...ok, path: 'M0 0" onload="x' }).success).toBe(false);
  });

  it("passes a file on with its type and name, and nothing else", async () => {
    const pdf: typeof fetch = () =>
      Promise.resolve(
        new Response("%PDF", { headers: { "content-type": "application/pdf", "content-disposition": "inline", "set-cookie": "a=b" } }),
      );
    const res = await apiFile("/x", pdf);
    expect(await res!.text()).toBe("%PDF");
    expect([...res!.headers.keys()].sort()).toEqual(["cache-control", "content-disposition", "content-type"]);
    expect(await apiFile("/x", reply(409, {}))).toBeNull();
  });
});
