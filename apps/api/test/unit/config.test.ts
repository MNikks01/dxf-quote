import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";

const base = { DATABASE_URL: "postgres://u:p@localhost:5432/db" };

describe("loadConfig", () => {
  it("applies safe defaults", () => {
    expect(loadConfig(base)).toMatchObject({ PORT: 3000, UPLOAD_RATE_LIMIT_PER_MINUTE: 60, CORS_ORIGINS: [], TRUST_PROXY: false });
  });
  it("treats empty strings as unset", () => {
    expect(loadConfig({ ...base, SENTRY_DSN: "", PORT: "" })).toMatchObject({ PORT: 3000 });
  });
  it("fails fast on bad values", () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ ...base, DB_POOL_MAX: "0" })).toThrow(/DB_POOL_MAX/);
    expect(() => loadConfig({ ...base, CORS_ORIGINS: "not a url" })).toThrow(/CORS_ORIGINS/);
  });
});
