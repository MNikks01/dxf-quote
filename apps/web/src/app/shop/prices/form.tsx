"use client";

import { useActionState, useState } from "react";
import type { PriceBook } from "@/lib/api";
import { box, input, quiet } from "@/lib/styles";
import { savePrices, type FormState } from "../../actions";
import { Field, Submit } from "../../forms";

const initial: FormState = { error: null, done: 0 };
type NumberKey = { [K in keyof PriceBook]: PriceBook[K] extends number ? K : never }[keyof PriceBook];
type Material = PriceBook["materials"][number];
const NUMBERS: [NumberKey, string][] = [
  ["machineRatePerHour", "Machine, per hour"],
  ["setupFee", "Setup, per order"],
  ["markupPercent", "Markup, %"],
  ["minimumOrder", "Smallest order"],
  ["taxPercent", "Tax, %"],
  ["sheetWidthMm", "Sheet width, mm"],
  ["sheetHeightMm", "Sheet height, mm"],
  ["gapMm", "Gap around parts, mm"],
  ["baseDays", "Days besides cutting"],
  ["machineMinutesPerDay", "Machine minutes a day"],
  ["validDays", "Quote valid for, days"],
  ["maxQuantity", "Largest quantity"],
];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Number boxes keep what was typed as text, so that "0." or an empty box can be typed through. */
function Num({
  value,
  onChange,
  label,
  className = "w-28",
}: {
  value: number;
  onChange: (n: number) => void;
  label?: string;
  className?: string;
}) {
  const [text, setText] = useState(String(value));
  return (
    <input
      type="number"
      step="any"
      min={0}
      required
      aria-label={label}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(e.target.valueAsNumber);
      }}
      className={`${input} ${className}`}
    />
  );
}

export function PricesForm({ book: saved }: { book: PriceBook }) {
  const [state, action, pending] = useActionState(savePrices, initial);
  const [book, setBook] = useState(saved);
  // Rows can be removed from the middle, so each needs a key of its own.
  const [keys, setKeys] = useState(() =>
    saved.materials.map((m) => ({ id: crypto.randomUUID(), rows: m.thicknesses.map(() => crypto.randomUUID()) })),
  );
  const set = (change: Partial<PriceBook>) => setBook((b) => ({ ...b, ...change }));
  const setMaterial = (i: number, change: Partial<Material>) =>
    setBook((b) => ({ ...b, materials: b.materials.map((m, j) => (j === i ? { ...m, ...change } : m)) }));
  const setKeyRows = (i: number, rows: (r: string[]) => string[]) =>
    setKeys((k) => k.map((m, j) => (j === i ? { ...m, rows: rows(m.rows) } : m)));
  const text = (key: "shopName" | "shopDetails" | "currency" | "timeZone" | "taxName") => ({
    value: book[key],
    onChange: (e: { target: { value: string } }) => set({ [key]: e.target.value }),
    required: key !== "shopDetails",
    className: input,
  });

  return (
    <form action={action} className="space-y-6">
      <input type="hidden" name="book" value={JSON.stringify(book)} />
      <section className={box}>
        <h2 className="text-lg font-semibold">The shop</h2>
        <div className="flex flex-wrap gap-3">
          <Field name="Name">
            <input {...text("shopName")} maxLength={80} />
          </Field>
          <Field name="Currency">
            <select {...text("currency")}>
              {["INR", "USD", "EUR", "GBP"].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field name="Time zone">
            <input {...text("timeZone")} />
          </Field>
          <Field name="Tax is called">
            <input {...text("taxName")} maxLength={20} />
          </Field>
        </div>
        <Field name="Address and tax number, printed on the quote">
          <textarea {...text("shopDetails")} maxLength={300} rows={2} />
        </Field>
      </section>
      <section className={box}>
        <h2 className="text-lg font-semibold">Rates and times</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {NUMBERS.map(([key, label]) => (
            <Field key={key} name={label}>
              <Num value={book[key]} onChange={(n) => set({ [key]: n })} className="w-full" />
            </Field>
          ))}
        </div>
        <fieldset className="flex flex-wrap gap-4 text-sm">
          <legend className="mb-1">Working days</legend>
          {DAYS.map((d, i) => (
            <label key={d} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={book.workDays.includes(i)}
                onChange={(e) => set({ workDays: e.target.checked ? [...book.workDays, i].sort() : book.workDays.filter((w) => w !== i) })}
              />
              {d}
            </label>
          ))}
        </fieldset>
        <Field name="Holidays, one date per line, such as 2027-01-26">
          <textarea
            defaultValue={book.holidays.join("\n")}
            onChange={(e) => set({ holidays: e.target.value.split(/\s+/).filter(Boolean) })}
            rows={2}
            className={`${input} w-48`}
          />
        </Field>
      </section>
      {book.materials.map((m, i) => (
        <section key={keys[i]!.id} className={box}>
          <div className="flex flex-wrap items-end gap-3">
            <Field name="Metal">
              <input value={m.name} onChange={(e) => setMaterial(i, { name: e.target.value })} required maxLength={60} className={input} />
            </Field>
            <Field name={`Price per kg (${book.currency})`}>
              <Num value={m.pricePerKg} onChange={(pricePerKg) => setMaterial(i, { pricePerKg })} />
            </Field>
            <Field name="Density, kg/m³">
              <Num value={m.densityKgPerM3} onChange={(densityKgPerM3) => setMaterial(i, { densityKgPerM3 })} />
            </Field>
            {book.materials.length > 1 ? (
              <button
                type="button"
                className={quiet}
                onClick={() => {
                  set({ materials: book.materials.filter((_, j) => j !== i) });
                  setKeys((k) => k.filter((_, j) => j !== i));
                }}
              >
                Remove {m.name || "metal"}
              </button>
            ) : null}
          </div>
          <div className="overflow-x-auto">
            <table className="text-left text-sm">
              <thead className="text-zinc-600 dark:text-zinc-400">
                <tr>
                  {["Thickness, mm", "Cutting speed, mm/min", "Pierce, seconds", ""].map((h) => (
                    <th key={h} className="pr-4 pb-1 font-normal">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {m.thicknesses.map((t, r) => {
                  const change = (c: Partial<typeof t>) =>
                    setMaterial(i, { thicknesses: m.thicknesses.map((x, j) => (j === r ? { ...x, ...c } : x)) });
                  return (
                    <tr key={keys[i]!.rows[r]}>
                      <td className="py-1 pr-4">
                        <Num label={`${m.name} thickness`} value={t.mm} onChange={(mm) => change({ mm })} />
                      </td>
                      <td className="py-1 pr-4">
                        <Num
                          label={`${m.name} speed`}
                          value={t.speedMmPerMinute}
                          onChange={(speedMmPerMinute) => change({ speedMmPerMinute })}
                        />
                      </td>
                      <td className="py-1 pr-4">
                        <Num label={`${m.name} pierce`} value={t.pierceSeconds} onChange={(pierceSeconds) => change({ pierceSeconds })} />
                      </td>
                      <td>
                        {m.thicknesses.length > 1 ? (
                          <button
                            type="button"
                            className={quiet}
                            onClick={() => {
                              setMaterial(i, { thicknesses: m.thicknesses.filter((_, j) => j !== r) });
                              setKeyRows(i, (rows) => rows.filter((_, j) => j !== r));
                            }}
                          >
                            Remove
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <button
            type="button"
            className={quiet}
            onClick={() => {
              const last = m.thicknesses.at(-1)!;
              setMaterial(i, { thicknesses: [...m.thicknesses, { ...last, mm: last.mm + 1 }] });
              setKeyRows(i, (rows) => [...rows, crypto.randomUUID()]);
            }}
          >
            Add a thickness
          </button>
        </section>
      ))}
      <button
        type="button"
        className={quiet}
        onClick={() => {
          set({
            materials: [
              ...book.materials,
              { name: "", densityKgPerM3: 7850, pricePerKg: 0, thicknesses: [{ mm: 1, speedMmPerMinute: 10_000, pierceSeconds: 0.5 }] },
            ],
          });
          setKeys((k) => [...k, { id: crypto.randomUUID(), rows: [crypto.randomUUID()] }]);
        }}
      >
        Add a metal
      </button>
      <Submit pending={pending} state={state}>
        Save the prices
      </Submit>
    </form>
  );
}
