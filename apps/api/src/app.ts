import express from "express";
import type pg from "pg";
import type { Config } from "./config.js";
import { bearerAuth, createBaseApp, finish, perMinute } from "./lib/http.js";
import { createMetrics, type Metrics } from "./lib/metrics.js";
import { idempotency } from "./lib/idempotency.js";
import { ApiKeyRepository } from "./modules/auth/repository.js";
import { healthRoutes } from "./modules/health/routes.js";
import { PriceBookRepository } from "./modules/pricing/repository.js";
import { priceBookRoutes } from "./modules/pricing/routes.js";
import { QuoteRepository } from "./modules/quotes/repository.js";
import { quoteRoutes } from "./modules/quotes/routes.js";
import { QuoteService } from "./modules/quotes/service.js";

export interface AppDeps {
  config: Config;
  pool: pg.Pool;
  metrics?: Metrics;
  /** True once shutdown has begun, so readiness fails while in-flight requests drain. */
  isShuttingDown?: () => boolean;
}

/** Composition root: wires modules together. HTTP lives in routes, logic in the domain files, SQL in repositories. */
export function buildApp({ config, pool, metrics = createMetrics(), isShuttingDown = () => false }: AppDeps) {
  const app = createBaseApp({
    logLevel: config.LOG_LEVEL,
    trustProxy: config.TRUST_PROXY,
    corsOrigins: config.CORS_ORIGINS,
    httpDuration: metrics.httpDuration,
  });
  const keys = new ApiKeyRepository(pool);
  const authenticate = bearerAuth((k) => keys.findActiveId(k));
  const books = new PriceBookRepository(pool);
  const quotes = new QuoteRepository(pool);

  app.use(healthRoutes({ metrics, isShuttingDown, ping: () => pool.query("SELECT 1") }));
  app.use(perMinute(config.RATE_LIMIT_PER_MINUTE));
  app.use(
    quoteRoutes({
      service: new QuoteService(quotes, books, metrics),
      repo: quotes,
      authenticate,
      idempotent: idempotency(pool),
      uploadLimit: perMinute(config.UPLOAD_RATE_LIMIT_PER_MINUTE, (_req, res) => `key:${res.locals.apiKeyId}`),
    }),
  );
  app.use(express.json({ limit: "64kb" }));
  app.use(priceBookRoutes({ repo: books, authenticate }));
  return finish(app);
}
