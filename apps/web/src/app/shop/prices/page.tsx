import type { Metadata } from "next";
import { apiGet, configured, PriceBookSchema } from "@/lib/api";
import example from "@/lib/example-prices.json";
import { NeedsKey } from "../../ui";
import { PricesForm } from "./form";

export const metadata: Metadata = { title: "Your prices" };

export default async function Prices() {
  if (!configured()) return <NeedsKey />;
  const book = (await apiGet("/v1/price-book", PriceBookSchema))?.priceBook;
  return (
    <div className="max-w-3xl space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Your prices</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {book
            ? "Changes apply to new quotes. Quotes already made keep their price."
            : "Nothing is saved yet. These are example figures: replace them with your own, then save."}
        </p>
      </div>
      <PricesForm book={book ?? example} />
    </div>
  );
}
