import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { apiGet, configured, QuoteListSchema, type Status } from "@/lib/api";
import { day, money, parts, quoteNumber } from "@/lib/format";
import { quiet } from "@/lib/styles";
import { Empty, NeedsKey, StatusBadge, Table, Td } from "../ui";

export const metadata: Metadata = { title: "Quotes" };
const PAGE = 20;
const FILTERS: [Status | "", string][] = [
  ["", "All"],
  ["review", "Needs a look"],
  ["priced", "Quoted"],
  ["accepted", "Ordered"],
  ["done", "Done"],
];
const Query = z.object({
  status: z.enum(["review", "priced", "accepted", "done"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(5_000).catch(1),
});

export default async function ShopQuotes({ searchParams }: { searchParams: Promise<Record<string, unknown>> }) {
  if (!configured()) return <NeedsKey />;
  const { status, page } = Query.parse(await searchParams);
  const filter = status ? `&status=${status}` : "";
  const data = await apiGet(`/v1/quotes?limit=${PAGE}&offset=${(page - 1) * PAGE}${filter}`, QuoteListSchema);
  if (!data) throw new Error("The API has no quote list");
  const all = Object.values(data.count).reduce((a, b) => a + b, 0);
  const total = status ? data.count[status] : all;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Quotes</h1>
        <Link href="/shop/prices" className="text-sm underline">
          Your prices
        </Link>
      </div>
      <nav aria-label="Filter" className="flex flex-wrap gap-1 text-sm">
        {FILTERS.map(([value, label]) => (
          <Link
            key={value}
            href={value ? `/shop?status=${value}` : "/shop"}
            aria-current={(status ?? "") === value ? "page" : undefined}
            className="rounded-md px-3 py-1.5 text-zinc-600 hover:bg-zinc-100 aria-[current]:bg-zinc-900 aria-[current]:text-white dark:text-zinc-400 dark:hover:bg-zinc-800 dark:aria-[current]:bg-zinc-100 dark:aria-[current]:text-zinc-900"
          >
            {label} {value ? data.count[value] : all}
          </Link>
        ))}
      </nav>
      <Table
        head={["Quote", "Drawing", "Metal", "Total", "Status", "Buyer"]}
        empty={data.quotes.length ? undefined : <Empty cols={6}>No quotes here.</Empty>}
      >
        {data.quotes.map((q) => (
          <tr key={q.id}>
            <Td>
              <Link href={`/shop/q/${q.id}`} className="font-medium underline underline-offset-2">
                {quoteNumber(q.number)}
              </Link>
            </Td>
            <Td className="max-w-56 truncate">{q.fileName}</Td>
            <Td>
              {q.material}, {q.thicknessMm} mm, {parts(q.quantity)}
            </Td>
            <Td className="tabular-nums">{q.price ? money(q.price.total, q.price.currency) : "—"}</Td>
            <Td>
              <StatusBadge status={q.status} />
              {q.status === "accepted" ? <span className="block text-xs">ready by {day(q.readyBy!)}</span> : null}
            </Td>
            <Td>{q.buyerName ?? "—"}</Td>
          </tr>
        ))}
      </Table>
      <div className="flex gap-2">
        {page > 1 ? (
          <Link href={`/shop?page=${page - 1}${filter}`} className={quiet}>
            Newer
          </Link>
        ) : null}
        {page * PAGE < total ? (
          <Link href={`/shop?page=${page + 1}${filter}`} className={quiet}>
            Older
          </Link>
        ) : null}
      </div>
    </div>
  );
}
