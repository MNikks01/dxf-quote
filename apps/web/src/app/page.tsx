import { randomUUID } from "node:crypto";
import { apiGet, configured, PriceBookSchema } from "@/lib/api";
import { UploadForm } from "./forms";
import { NeedsKey } from "./ui";

export default async function NewQuote() {
  if (!configured()) return <NeedsKey />;
  const book = (await apiGet("/v1/price-book", PriceBookSchema))?.priceBook;
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Price a laser-cut part</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          {book
            ? `Upload the drawing and ${book.shopName} quotes a price and a date straight away. A drawing that is not clear goes to a person.`
            : "This shop has not set its prices yet. Please come back later."}
        </p>
      </div>
      {book ? (
        <UploadForm
          metals={book.materials.map((m) => ({ name: m.name, mm: m.thicknesses.map((t) => t.mm) }))}
          maxQuantity={book.maxQuantity}
          requestKey={randomUUID()}
        />
      ) : null}
    </div>
  );
}
