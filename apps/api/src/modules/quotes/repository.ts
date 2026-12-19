import type pg from "pg";
import type { Part } from "../drawings/part.js";
import { PriceBook } from "../pricing/book.js";
import type { Costs, Price } from "../pricing/price.js";

export type Status = "review" | "priced" | "accepted" | "done";
export interface Quote {
  id: string;
  number: number;
  status: Status;
  fileName: string;
  part: Part | null;
  problems: string[];
  notes: string[];
  material: string;
  thicknessMm: number;
  quantity: number;
  price: Price | null;
  costs: Costs | null;
  steps: { quantity: number; unit: number }[];
  machineMinutes: number | null;
  leadDays: number | null;
  validUntil: string | null;
  buyerName: string | null;
  buyerEmail: string | null;
  acceptedAt: string | null;
  readyBy: string | null;
  createdAt: string;
}
export type NewQuote = Pick<
  Quote,
  | "fileName"
  | "part"
  | "problems"
  | "notes"
  | "material"
  | "thicknessMm"
  | "quantity"
  | "price"
  | "costs"
  | "steps"
  | "machineMinutes"
  | "validUntil"
> & { status: "review" | "priced"; dxf: string };
/** One line of the shop's list. */
export type QuoteLine = Pick<
  Quote,
  "id" | "number" | "status" | "fileName" | "material" | "thicknessMm" | "quantity" | "price" | "buyerName" | "readyBy" | "createdAt"
>;

const LINE = `id, number, status, file_name AS "fileName", material, thickness_mm AS "thicknessMm", quantity, price,
  buyer_name AS "buyerName", ready_by::text AS "readyBy", created_at AS "createdAt"`;
const FULL = `${LINE}, part, problems, notes, costs, steps, machine_minutes AS "machineMinutes", lead_days AS "leadDays",
  valid_until::text AS "validUntil", buyer_email AS "buyerEmail", accepted_at AS "acceptedAt"`;

type Dated<T> = Omit<T, "createdAt" | "acceptedAt"> & { createdAt: Date; acceptedAt?: Date | null };
const line = (r: Dated<QuoteLine>): QuoteLine => ({ ...r, createdAt: r.createdAt.toISOString() });
const full = (r: Dated<Quote>): Quote => ({
  ...r,
  createdAt: r.createdAt.toISOString(),
  acceptedAt: r.acceptedAt?.toISOString() ?? null,
});

/** The steps of one change to a shop's quotes. The shop's row is locked, so numbers and the queue cannot race. */
export class ShopTransaction {
  constructor(
    private readonly client: pg.PoolClient,
    private readonly owner: number,
    readonly book: PriceBook,
  ) {}

  async insert(q: NewQuote): Promise<Quote> {
    const { rows } = await this.client.query<Dated<Quote>>(
      `WITH n AS (UPDATE shops SET next_number = next_number + 1 WHERE api_key_id = $1 RETURNING next_number - 1 AS number)
       INSERT INTO quotes (api_key_id, number, status, file_name, dxf, part, problems, notes, material, thickness_mm, quantity,
                           price, costs, steps, machine_minutes, valid_until)
       SELECT $1, n.number, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15 FROM n
       RETURNING ${FULL}`,
      [
        this.owner,
        q.status,
        q.fileName,
        q.dxf,
        q.part && JSON.stringify(q.part),
        JSON.stringify(q.problems),
        JSON.stringify(q.notes),
        q.material,
        q.thicknessMm,
        q.quantity,
        q.price && JSON.stringify(q.price),
        q.costs && JSON.stringify(q.costs),
        JSON.stringify(q.steps),
        q.machineMinutes,
        q.validUntil,
      ],
    );
    return full(rows[0]!);
  }

  async find(id: string) {
    return findQuote(this.client, this.owner, id);
  }

  queuedMinutes() {
    return queued(this.client, this.owner);
  }

  async setPrice(id: string, price: Price, leadDays: number, validUntil: string) {
    await this.client.query(
      `UPDATE quotes SET status = 'priced', price = $3, lead_days = $4, valid_until = $5 WHERE api_key_id = $1 AND id = $2`,
      [this.owner, id, JSON.stringify(price), leadDays, validUntil],
    );
  }

  async accept(id: string, buyer: { name: string; email: string }, readyBy: string) {
    await this.client.query(
      `UPDATE quotes SET status = 'accepted', buyer_name = $3, buyer_email = $4, ready_by = $5, accepted_at = now()
       WHERE api_key_id = $1 AND id = $2`,
      [this.owner, id, buyer.name, buyer.email, readyBy],
    );
  }
}

async function findQuote(db: Pick<pg.Pool, "query">, owner: number, id: string): Promise<Quote | undefined> {
  const { rows } = await db.query<Dated<Quote>>(`SELECT ${FULL} FROM quotes WHERE api_key_id = $1 AND id = $2`, [owner, id]);
  return rows[0] && full(rows[0]);
}

async function queued(db: Pick<pg.Pool, "query">, owner: number): Promise<number> {
  const { rows } = await db.query<{ minutes: number }>(
    "SELECT COALESCE(sum(machine_minutes), 0) AS minutes FROM quotes WHERE api_key_id = $1 AND status = 'accepted'",
    [owner],
  );
  return rows[0]!.minutes;
}

export class QuoteRepository {
  constructor(private readonly pool: pg.Pool) {}

  /** Runs `work` with the shop locked, or returns undefined if the shop has no price book yet. */
  async change<T>(owner: number, work: (tx: ShopTransaction) => Promise<T>): Promise<T | undefined> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query<{ book: unknown }>("SELECT book FROM shops WHERE api_key_id = $1 FOR UPDATE", [owner]);
      const result = rows[0] && (await work(new ShopTransaction(client, owner, PriceBook.parse(rows[0].book))));
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  find(owner: number, id: string) {
    return findQuote(this.pool, owner, id);
  }

  queuedMinutes(owner: number) {
    return queued(this.pool, owner);
  }

  async drawing(owner: number, id: string) {
    const { rows } = await this.pool.query<{ number: number; dxf: string }>(
      "SELECT number, dxf FROM quotes WHERE api_key_id = $1 AND id = $2",
      [owner, id],
    );
    return rows[0];
  }

  async list(owner: number, o: { status?: Status; limit: number; offset: number }) {
    const { rows } = await this.pool.query<Dated<QuoteLine>>(
      `SELECT ${LINE} FROM quotes WHERE api_key_id = $1 ${o.status ? "AND status = $4" : ""} ORDER BY number DESC LIMIT $2 OFFSET $3`,
      [owner, o.limit, o.offset, ...(o.status ? [o.status] : [])],
    );
    const counts = await this.pool.query<{ status: Status; n: string }>(
      "SELECT status, count(*) AS n FROM quotes WHERE api_key_id = $1 GROUP BY status",
      [owner],
    );
    const count: Record<Status, number> = { review: 0, priced: 0, accepted: 0, done: 0 };
    for (const c of counts.rows) count[c.status] = Number(c.n);
    return { quotes: rows.map(line), count };
  }

  /** Takes an accepted order off the machine's queue. Repeating it changes nothing. */
  async finish(owner: number, id: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      "UPDATE quotes SET status = 'done' WHERE api_key_id = $1 AND id = $2 AND status IN ('accepted', 'done')",
      [owner, id],
    );
    return rowCount === 1;
  }

  async remove(owner: number, id: string): Promise<boolean> {
    // The answer kept for a retried upload holds a copy of the part.
    const { rowCount } = await this.pool.query(
      `WITH gone AS (DELETE FROM quotes WHERE api_key_id = $1 AND id = $2 RETURNING id),
            copy AS (DELETE FROM idempotency_keys WHERE api_key_id = $1 AND response->>'id' = $2::text)
       SELECT 1 FROM gone`,
      [owner, id],
    );
    return rowCount === 1;
  }
}
