import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { apiGet, Id, PriceBookSchema, QuoteSchema } from "@/lib/api";
import { day, money, parts, quoteNumber } from "@/lib/format";
import { PriceForm, ShopButtons } from "../../../forms";
import { Drawing, Facts, Remarks, StatusBadge } from "../../../ui";

export const metadata: Metadata = { title: "Quote" };

export default async function ShopQuote({ params }: { params: Promise<{ id: string }> }) {
  const id = Id.safeParse((await params).id);
  if (!id.success) notFound();
  const [q, book] = await Promise.all([apiGet(`/v1/quotes/${id.data}`, QuoteSchema), apiGet("/v1/price-book", PriceBookSchema)]);
  if (!q) notFound();
  const currency = q.price?.currency ?? book?.priceBook?.currency ?? "INR";
  const m = (cents: number) => money(cents, currency);
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{quoteNumber(q.number)}</h1>
        <StatusBadge status={q.status} />
        <Link href={`/q/${q.id}`} className="text-sm underline">
          The buyer&apos;s page
        </Link>
        <a href={`/shop/q/${q.id}/dxf`} className="text-sm underline">
          Download the DXF
        </a>
      </div>
      {q.problems.length ? (
        <div className="space-y-2 rounded-lg border border-amber-300 p-4 dark:border-amber-800">
          <p className="font-medium">Why it was not priced by itself</p>
          <Remarks items={q.problems} />
        </div>
      ) : null}
      <div className="grid items-start gap-8 md:grid-cols-2">
        {q.part ? <Drawing part={q.part} /> : null}
        <div className="space-y-6">
          <Facts
            rows={[
              ["File", q.fileName],
              ["Metal", `${q.material}, ${q.thicknessMm} mm`],
              ["Quantity", parts(q.quantity)],
              ...(q.part
                ? ([
                    ["Cut length", `${(q.part.cutLengthMm / 1000).toFixed(2)} m per part, ${q.part.pierces} pierces`],
                    ["Machine time", `${(q.machineMinutes ?? 0).toFixed(1)} min for the order`],
                  ] satisfies [string, string][])
                : []),
              ...(q.buyerName ? ([["Buyer", `${q.buyerName}, ${q.buyerEmail}`]] satisfies [string, string][]) : []),
              ...(q.readyBy ? ([["Promised by", day(q.readyBy)]] satisfies [string, string][]) : []),
            ]}
          />
          {q.costs && q.price ? (
            <div className="space-y-2">
              <h2 className="text-lg font-semibold">What the price is made of</h2>
              <Facts
                rows={[
                  [
                    "Metal",
                    `${m(q.costs.material)}, ${q.costs.partsPerSheet} parts per sheet, ${q.costs.sheets} ${q.costs.sheets === 1 ? "sheet" : "sheets"}`,
                  ],
                  ["Cutting", m(q.costs.cutting)],
                  ["Setup", m(q.costs.setup)],
                  ["Markup", m(q.costs.markup)],
                  ...(q.costs.topUp ? ([["Minimum order and rounding", m(q.costs.topUp)]] satisfies [string, string][]) : []),
                  ["Before tax", <strong key="t">{m(q.price.subtotal)}</strong>],
                  ["Total", m(q.price.total)],
                ]}
              />
            </div>
          ) : q.price ? (
            <p className="text-sm">
              Priced by hand: {m(q.price.unit)} per part, {m(q.price.total)} in total.
            </p>
          ) : null}
        </div>
      </div>
      {q.status === "review" ? <PriceForm id={q.id} currency={currency} /> : null}
      <ShopButtons id={q.id} accepted={q.status === "accepted"} />
    </div>
  );
}
