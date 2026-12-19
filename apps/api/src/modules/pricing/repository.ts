import type pg from "pg";
import { PriceBook } from "./book.js";

export class PriceBookRepository {
  constructor(private readonly pool: pg.Pool) {}

  async get(owner: number): Promise<PriceBook | undefined> {
    const { rows } = await this.pool.query<{ book: unknown }>("SELECT book FROM shops WHERE api_key_id = $1", [owner]);
    return rows[0] && PriceBook.parse(rows[0].book);
  }

  async save(owner: number, book: PriceBook): Promise<void> {
    await this.pool.query(
      `INSERT INTO shops (api_key_id, book) VALUES ($1, $2)
       ON CONFLICT (api_key_id) DO UPDATE SET book = EXCLUDED.book, updated_at = now()`,
      [owner, JSON.stringify(book)],
    );
  }
}
