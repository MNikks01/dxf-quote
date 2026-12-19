import express, { Router, type RequestHandler } from "express";
import { z } from "zod";
import { PageQuery } from "../../lib/params.js";
import { UNITS, type Unit } from "../drawings/dxf.js";
import { quoteNumber, quotePdf } from "./pdf.js";
import type { QuoteRepository } from "./repository.js";
import { QuoteError, type QuoteService } from "./service.js";

const Id = z.object({ id: z.uuid() });
const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\x00-\x1f\x7f]*$/, "must be one line of text");
const isUnit = (u: string): u is Unit => u in UNITS;

export const MAX_DXF = 2_000_000;
const NewQuote = z.object({
  fileName: text(120),
  dxf: z
    .string()
    .min(1)
    .max(MAX_DXF)
    .refine((s) => !s.includes("\0"), "is not a text file"),
  /** Only when the file does not state its units, or states the wrong ones. */
  units: z.string().refine(isUnit, "must be mm, cm, m, in or ft").optional(),
  material: text(60),
  thicknessMm: z.number().positive().max(100),
  quantity: z.number().int().min(1).max(100_000),
});
const ByHand = z.object({ unitPrice: z.number().min(0.01).max(10_000_000), leadDays: z.number().int().min(0).max(260) });
const Buyer = z.object({ name: text(120), email: z.email().max(254) });
const ListQuery = PageQuery.extend({ status: z.enum(["review", "priced", "accepted", "done"]).optional() });

export interface QuoteRouteDeps {
  service: QuoteService;
  repo: QuoteRepository;
  authenticate: RequestHandler;
  idempotent: RequestHandler;
  /** Reading a drawing is the expensive call. */
  uploadLimit: RequestHandler;
}

export function quoteRoutes({ service, repo, authenticate, idempotent, uploadLimit }: QuoteRouteDeps): Router {
  const router = Router();
  const body = async (owner: number, id: string) => {
    const { quote, timing } = await service.get(owner, id);
    return { ...quote, timing };
  };

  // A DXF grows when its line ends are escaped in JSON, hence twice its own limit.
  router.post("/v1/quotes", authenticate, uploadLimit, express.json({ limit: MAX_DXF * 2 }), idempotent, async (req, res) => {
    const input = NewQuote.parse(req.body);
    const quote = await service.create(res.locals.apiKeyId!, input);
    res.status(201).json(await body(res.locals.apiKeyId!, quote.id));
  });

  router.get("/v1/quotes", authenticate, async (req, res) => {
    res.json(await repo.list(res.locals.apiKeyId!, ListQuery.parse(req.query)));
  });

  router.get("/v1/quotes/:id", authenticate, async (req, res) => {
    res.json(await body(res.locals.apiKeyId!, Id.parse(req.params).id));
  });

  router.get("/v1/quotes/:id/quote.pdf", authenticate, async (req, res) => {
    const { quote, timing, book } = await service.get(res.locals.apiKeyId!, Id.parse(req.params).id);
    if (!quote.price) throw new QuoteError(409, "This quote has no price yet");
    res.type("application/pdf").set("content-disposition", `inline; filename="${quoteNumber(quote.number)}.pdf"`);
    quotePdf(quote, timing, book).pipe(res);
  });

  router.get("/v1/quotes/:id/drawing.dxf", authenticate, async (req, res) => {
    const found = await repo.drawing(res.locals.apiKeyId!, Id.parse(req.params).id);
    if (!found) throw new QuoteError(404, "Not found");
    // Always a download: the file is the buyer's, and is never shown as a page.
    res.type("application/dxf").set("content-disposition", `attachment; filename="${quoteNumber(found.number)}.dxf"`);
    res.send(found.dxf);
  });

  const small = express.json({ limit: "16kb" });
  router.post("/v1/quotes/:id/price", authenticate, small, async (req, res) => {
    const { id } = Id.parse(req.params);
    const { unitPrice, leadDays } = ByHand.parse(req.body);
    await service.priceByHand(res.locals.apiKeyId!, id, unitPrice, leadDays);
    res.json(await body(res.locals.apiKeyId!, id));
  });

  router.post("/v1/quotes/:id/accept", authenticate, small, async (req, res) => {
    const { id } = Id.parse(req.params);
    await service.accept(res.locals.apiKeyId!, id, Buyer.parse(req.body));
    res.json(await body(res.locals.apiKeyId!, id));
  });

  router.post("/v1/quotes/:id/done", authenticate, async (req, res) => {
    const { id } = Id.parse(req.params);
    if (!(await repo.finish(res.locals.apiKeyId!, id))) {
      await service.get(res.locals.apiKeyId!, id); // 404 for a quote that is not this shop's
      throw new QuoteError(409, "Only an accepted order can be marked as done");
    }
    res.json(await body(res.locals.apiKeyId!, id));
  });

  router.delete("/v1/quotes/:id", authenticate, async (req, res) => {
    if (!(await repo.remove(res.locals.apiKeyId!, Id.parse(req.params).id))) throw new QuoteError(404, "Not found");
    res.status(204).end();
  });
  return router;
}
