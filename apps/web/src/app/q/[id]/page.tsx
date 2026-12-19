import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { apiGet, Id, QuoteSchema } from "@/lib/api";
import { day, money, parts, quoteNumber } from "@/lib/format";
import { button } from "@/lib/styles";
import { AcceptForm } from "../../forms";
import { Drawing, Facts, Remarks, Table, Td } from "../../ui";

export const metadata: Metadata = { title: "Your quote" };

/** The buyer's page. It must not show what the part costs the shop, so it never reads `costs`. */
export default async function BuyerQuote({ params }: { params: Promise<{ id: string }> }) {
  const id = Id.safeParse((await params).id);
  const q = id.success ? await apiGet(`/v1/quotes/${id.data}`, QuoteSchema) : null;
  if (!q) notFound();
  const { price, timing } = q;
  const ordered = q.status === "accepted" || q.status === "done";
  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Quote {quoteNumber(q.number)}</p>
        <h1 className="break-words text-2xl font-semibold tracking-tight">{q.fileName}</h1>
      </div>
      <div className="grid items-start gap-8 md:grid-cols-2">
        {q.part ? (
          <div className="space-y-3">
            <Drawing part={q.part} />
            {!ordered ? (
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                Check the size. If it is wrong,{" "}
                <Link href="/" className="underline">
                  upload it again
                </Link>{" "}
                and choose the units.
              </p>
            ) : null}
            <Remarks items={q.notes} />
          </div>
        ) : null}
        <div className="space-y-6">
          {price ? (
            <>
              {ordered ? (
                <p role="status" className="rounded-lg bg-emerald-100 p-4 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
                  <strong>Ordered.</strong> Ready by {day(q.readyBy!)}.
                </p>
              ) : null}
              <div>
                <p className="text-4xl font-semibold tracking-tight">{money(price.total, price.currency)}</p>
                <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                  for {parts(q.quantity)}, including {price.taxName} {price.taxPercent}%
                </p>
              </div>
              <Facts
                rows={[
                  ["Price per part", money(price.unit, price.currency)],
                  ["Before tax", money(price.subtotal, price.currency)],
                  ["Metal", `${q.material}, ${q.thicknessMm} mm`],
                  ...(ordered
                    ? []
                    : ([
                        ["Ready by", timing.expired ? "Expired" : `${day(timing.readyBy!)}, if you order today`],
                        ["Valid until", day(q.validUntil!)],
                      ] satisfies [string, string][])),
                ]}
              />
              <a href={`/q/${q.id}/pdf`} className={`inline-block ${button}`}>
                Download the PDF
              </a>
              {q.steps.length && !ordered ? (
                <Table head={["Order", "Price per part"]}>
                  {q.steps.map((s) => (
                    <tr key={s.quantity}>
                      <Td>{parts(s.quantity)}</Td>
                      <Td className="tabular-nums">{money(s.unit, price.currency)}</Td>
                    </tr>
                  ))}
                </Table>
              ) : null}
            </>
          ) : (
            <div className="space-y-3 rounded-lg border border-amber-300 p-4 dark:border-amber-800">
              <p className="font-medium">A person needs to look at this drawing</p>
              <Remarks items={q.problems} />
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                Keep this page&apos;s address. The price appears here once the shop has set it. If you can fix the drawing,{" "}
                <Link href="/" className="underline">
                  upload it again
                </Link>{" "}
                for a price now.
              </p>
            </div>
          )}
        </div>
      </div>
      {price && q.status === "priced" ? (
        timing.expired ? (
          <p>
            This quote has expired.{" "}
            <Link href="/" className="underline">
              Upload the drawing again
            </Link>{" "}
            for a new price.
          </p>
        ) : (
          <AcceptForm id={q.id} total={money(price.total, price.currency)} />
        )
      ) : null}
    </div>
  );
}
