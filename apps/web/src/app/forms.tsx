"use client";

import { startTransition, useActionState, useState, type FormEvent, type ReactNode } from "react";
import { box, button, input, quiet } from "@/lib/styles";
import { accept, markDone, remove, setPrice, upload, type FormState } from "./actions";

const initial: FormState = { error: null, done: 0 };
export const Field = ({ name, children }: { name: string; children: ReactNode }) => (
  <label className="flex flex-col gap-1 text-sm">
    {name}
    {children}
  </label>
);
export function Submit({
  pending,
  state,
  busy = "Saving…",
  children,
}: {
  pending: boolean;
  state: FormState;
  busy?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button disabled={pending} className={button}>
        {pending ? busy : children}
      </button>
      <p role="status" className={`text-sm ${state.error ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>
        {state.error ?? state.message}
      </p>
    </div>
  );
}

export interface Metal {
  name: string;
  mm: number[];
}
export function UploadForm({ metals, maxQuantity, requestKey }: { metals: Metal[]; maxQuantity: number; requestKey: string }) {
  const [state, action, pending] = useActionState(upload, initial);
  // React empties a form after its action, and the chosen file with it. This keeps both for a second try.
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    startTransition(() => action(form));
  };
  return (
    <form action={action} onSubmit={submit} className={box}>
      <input type="hidden" name="key" value={state.key ?? requestKey} />
      <Field name="Drawing (DXF, up to 2 MB, one flat part at full size)">
        <input name="file" type="file" accept=".dxf" required className={`${input} py-2`} />
      </Field>
      <div className="flex flex-wrap gap-3">
        <Field name="Metal and thickness">
          <select name="metal" className={input}>
            {metals.map((m) => (
              <optgroup key={m.name} label={m.name}>
                {m.mm.map((mm) => (
                  <option key={mm} value={`${m.name}|${mm}`}>
                    {m.name}, {mm} mm
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </Field>
        <Field name="How many">
          <input name="quantity" type="number" required min={1} max={maxQuantity} defaultValue={10} className={`${input} w-28`} />
        </Field>
        <Field name="Units">
          <select name="units" className={input} aria-invalid={state.needsUnits}>
            <option value="">As the file says</option>
            <option value="mm">Millimetres</option>
            <option value="cm">Centimetres</option>
            <option value="in">Inches</option>
          </select>
        </Field>
      </div>
      <Submit pending={pending} state={state} busy="Reading the drawing…">
        Get a price
      </Submit>
    </form>
  );
}

export function AcceptForm({ id, total }: { id: string; total: string }) {
  const [state, action, pending] = useActionState(accept, initial);
  return (
    <form action={action} className={box}>
      <h2 className="text-lg font-semibold">Order at this price</h2>
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-wrap gap-3">
        <Field name="Your name or company">
          <input name="name" required maxLength={120} autoComplete="organization" className={input} />
        </Field>
        <Field name="Email">
          <input name="email" type="email" required maxLength={254} autoComplete="email" className={input} />
        </Field>
      </div>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">The shop sees your name, email and drawing. Nothing is paid here.</p>
      <Submit pending={pending} state={state} busy="Ordering…">
        Order for {total}
      </Submit>
    </form>
  );
}

export function PriceForm({ id, currency }: { id: string; currency: string }) {
  const [state, action, pending] = useActionState(setPrice, initial);
  return (
    <form action={action} className={box}>
      <h2 className="text-lg font-semibold">Set a price yourself</h2>
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-wrap gap-3">
        <Field name={`Price per part, before tax (${currency})`}>
          <input name="unitPrice" type="number" required min={0.01} step="0.01" className={input} />
        </Field>
        <Field name="Working days until ready">
          <input name="leadDays" type="number" required min={0} max={260} className={input} />
        </Field>
      </div>
      <Submit pending={pending} state={state}>
        Save the price
      </Submit>
    </form>
  );
}

export function ShopButtons({ id, accepted }: { id: string; accepted: boolean }) {
  const [state, action, pending] = useActionState(markDone, initial);
  const [sure, setSure] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-3">
      {accepted ? (
        <form action={action}>
          <input type="hidden" name="id" value={id} />
          <button disabled={pending} className={quiet}>
            Mark as done
          </button>
        </form>
      ) : null}
      {sure ? (
        <form action={remove} className="flex items-center gap-2 text-xs">
          <input type="hidden" name="id" value={id} />
          This cannot be undone.
          <button className={`${quiet} text-red-700 dark:text-red-400`}>Delete the quote, its drawing and the buyer</button>
          <button type="button" onClick={() => setSure(false)} className={quiet}>
            Keep it
          </button>
        </form>
      ) : (
        <button type="button" onClick={() => setSure(true)} className={quiet}>
          Delete
        </button>
      )}
      <span role="status" className="text-xs text-red-700 dark:text-red-400">
        {state.error}
      </span>
    </div>
  );
}
