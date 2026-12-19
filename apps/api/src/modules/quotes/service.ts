import type { Metrics } from "../../lib/metrics.js";
import { readDrawing, type Unit } from "../drawings/dxf.js";
import { measure } from "../drawings/part.js";
import type { PriceBook } from "../pricing/book.js";
import { addDays, addWorkingDays, leadDays, today } from "../pricing/calendar.js";
import { choose, limits, minutesPerPart, price, priceSteps, withTax } from "../pricing/price.js";
import type { PriceBookRepository } from "../pricing/repository.js";
import type { NewQuote, Quote, QuoteRepository } from "./repository.js";

/** A request that cannot be done as things stand. The message is shown to the caller. */
export class QuoteError extends Error {
  readonly expose = true;
  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}
const NO_BOOK = "This shop has not set its prices yet";
const missing = () => new QuoteError(404, "Not found");
/** Past a year the estimate means nothing, and a person should look. */
const MAX_LEAD_DAYS = 260;

export interface Request {
  fileName: string;
  dxf: string;
  units?: Unit;
  material: string;
  thicknessMm: number;
  quantity: number;
}
/** When the order would be ready if it were accepted now, or the date promised when it was. */
export interface Timing {
  days: number | null;
  readyBy: string | null;
  expired: boolean;
}

export class QuoteService {
  constructor(
    private readonly quotes: QuoteRepository,
    private readonly books: PriceBookRepository,
    private readonly metrics: Pick<Metrics, "quotes" | "readSeconds">,
  ) {}

  async create(owner: number, r: Request): Promise<Quote> {
    const book = await this.books.get(owner);
    if (!book) throw new QuoteError(409, NO_BOOK);
    const draft = this.draft(book, r);
    const quote = await this.quotes.change(owner, (tx) => tx.insert(draft));
    if (!quote) throw new QuoteError(409, NO_BOOK);
    this.metrics.quotes.inc({ result: quote.status });
    return quote;
  }

  /** Reads, measures and prices a drawing. Anything doubtful leaves the price out and says why. */
  private draft(book: PriceBook, r: Request): NewQuote {
    const choice = choose(book, r.material, r.thicknessMm);
    if (!choice) throw new QuoteError(400, `${r.material} ${r.thicknessMm} mm is not in this shop's price book`);
    if (r.quantity > book.maxQuantity) throw new QuoteError(400, `Ask for at most ${book.maxQuantity} parts`);
    const end = this.metrics.readSeconds.startTimer();
    const { part, problems, notes } = measure(readDrawing(r.dxf, r.units));
    end();
    const machineMinutes = part && minutesPerPart(part, choice) * r.quantity;
    if (part) problems.push(...limits(book, part, r.thicknessMm));
    if (machineMinutes && leadDays(book, 0, machineMinutes) > MAX_LEAD_DAYS) problems.push("This would take the machine more than a year.");
    const base = { ...r, part, problems, notes, machineMinutes };
    if (!part || problems.length) return { ...base, status: "review", price: null, costs: null, steps: [], validUntil: null };
    return {
      ...base,
      ...price(book, part, choice, r.quantity),
      status: "priced",
      steps: priceSteps(book, part, choice, r.quantity),
      validUntil: addDays(today(book.timeZone), book.validDays),
    };
  }

  async get(owner: number, id: string): Promise<{ quote: Quote; timing: Timing; book: PriceBook }> {
    const [quote, book, queue] = await Promise.all([this.quotes.find(owner, id), this.books.get(owner), this.quotes.queuedMinutes(owner)]);
    if (!quote || !book) throw missing();
    return { quote, timing: timing(quote, book, queue), book };
  }

  /** A person prices a drawing that could not be priced from the book. */
  async priceByHand(owner: number, id: string, unitPrice: number, days: number): Promise<void> {
    const done = await this.quotes.change(owner, async (tx) => {
      const quote = await tx.find(id);
      if (!quote) throw missing();
      if (quote.status !== "review") throw new QuoteError(409, "This quote already has a price");
      await tx.setPrice(
        id,
        withTax(tx.book, Math.round(unitPrice * 100), quote.quantity),
        days,
        addDays(today(tx.book.timeZone), tx.book.validDays),
      );
      return true;
    });
    if (!done) throw missing();
    this.metrics.quotes.inc({ result: "priced_by_hand" });
  }

  /** Turns a quote into an order and promises a date. Accepting it again changes nothing. */
  async accept(owner: number, id: string, buyer: { name: string; email: string }): Promise<void> {
    const accepted = await this.quotes.change(owner, async (tx) => {
      const quote = await tx.find(id);
      if (!quote) throw missing();
      if (quote.status === "review") throw new QuoteError(409, "This quote has no price yet");
      if (quote.status !== "priced") return "again";
      const t = timing(quote, tx.book, await tx.queuedMinutes());
      if (t.expired) throw new QuoteError(409, "This quote has expired. Upload the drawing again for a new price");
      await tx.accept(id, buyer, t.readyBy!);
      return "now";
    });
    if (!accepted) throw missing();
    if (accepted === "now") this.metrics.quotes.inc({ result: "accepted" });
  }
}

export function timing(quote: Quote, book: PriceBook, queuedMinutes: number): Timing {
  if (quote.readyBy) return { days: null, readyBy: quote.readyBy, expired: false };
  if (quote.status !== "priced") return { days: null, readyBy: null, expired: false };
  const now = today(book.timeZone);
  const days = quote.leadDays ?? leadDays(book, queuedMinutes, quote.machineMinutes ?? 0);
  return { days, readyBy: addWorkingDays(now, days, book), expired: quote.validUntil! < now };
}
