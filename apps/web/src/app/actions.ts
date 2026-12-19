"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { apiDelete, apiPost, apiPut, Id } from "@/lib/api";
import { isShop } from "@/lib/shop";

export type FormState = { error: string | null; done: number; message?: string; needsUnits?: boolean; key?: string };

const field = (form: FormData, name: string) => {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
};
type Result = Awaited<ReturnType<typeof apiPut>>;
function after(prev: FormState, res: Result, message: string): FormState {
  if (!res.ok) return { done: prev.done, error: res.error };
  revalidatePath("/", "layout");
  return { error: null, done: prev.done + 1, message };
}
/** An action can be posted to any page, so the password on /shop does not protect it. This does. */
async function shopOnly() {
  if (!isShop((await headers()).get("authorization"))) throw new Error("The shop's password is needed");
}

export async function upload(prev: FormState, form: FormData): Promise<FormState> {
  // A new key with each refusal, so that a corrected form is not taken for a retry of the refused one.
  const fail = (error: string): FormState => ({ done: prev.done, error, key: randomUUID() });
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Choose a DXF file.");
  if (file.size > 2_000_000) return fail("The file is over 2 MB.");
  const [material, mm] = field(form, "metal").split("|");
  const units = field(form, "units");
  const res = await apiPost(
    "/v1/quotes",
    {
      fileName: file.name.slice(-120),
      dxf: await file.text(),
      ...(units ? { units } : {}),
      material,
      thicknessMm: Number(mm),
      quantity: Number(field(form, "quantity")),
    },
    { "idempotency-key": z.uuid().parse(field(form, "key")) },
  );
  if (!res.ok) return { ...fail(res.error), needsUnits: res.error.includes("which units") };
  redirect(`/q/${z.object({ id: Id }).parse(res.data).id}`);
}

export async function accept(prev: FormState, form: FormData): Promise<FormState> {
  const id = Id.parse(field(form, "id"));
  return after(prev, await apiPost(`/v1/quotes/${id}/accept`, { name: field(form, "name"), email: field(form, "email") }), "Ordered.");
}

export async function setPrice(prev: FormState, form: FormData): Promise<FormState> {
  await shopOnly();
  const id = Id.parse(field(form, "id"));
  const body = { unitPrice: Number(field(form, "unitPrice")), leadDays: Number(field(form, "leadDays")) };
  return after(prev, await apiPost(`/v1/quotes/${id}/price`, body), "Saved. The buyer's page now shows this price.");
}

export async function markDone(prev: FormState, form: FormData): Promise<FormState> {
  await shopOnly();
  return after(prev, await apiPost(`/v1/quotes/${Id.parse(field(form, "id"))}/done`, {}), "Done.");
}

export async function remove(form: FormData): Promise<void> {
  await shopOnly();
  await apiDelete(`/v1/quotes/${Id.parse(field(form, "id"))}`);
  revalidatePath("/", "layout");
  redirect("/shop");
}

export async function savePrices(prev: FormState, form: FormData): Promise<FormState> {
  await shopOnly();
  let book: unknown;
  try {
    book = JSON.parse(field(form, "book"));
  } catch {
    return { done: prev.done, error: "The prices could not be read. Reload the page and try again." };
  }
  return after(prev, await apiPut("/v1/price-book", book), "Saved. New quotes use these prices.");
}
