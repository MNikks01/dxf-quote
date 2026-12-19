import { Router, type RequestHandler } from "express";
import { PriceBook } from "./book.js";
import type { PriceBookRepository } from "./repository.js";

export function priceBookRoutes({ repo, authenticate }: { repo: PriceBookRepository; authenticate: RequestHandler }): Router {
  const router = Router();
  router.get("/v1/price-book", authenticate, async (_req, res) => {
    res.json({ priceBook: (await repo.get(res.locals.apiKeyId!)) ?? null });
  });
  router.put("/v1/price-book", authenticate, async (req, res) => {
    const priceBook = PriceBook.parse(req.body);
    await repo.save(res.locals.apiKeyId!, priceBook);
    res.json({ priceBook });
  });
  return router;
}
