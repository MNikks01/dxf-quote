import path from "node:path";
import { expect, test } from "@playwright/test";

// The web app's own key must belong to a shop whose prices may be replaced.
const password = process.env.SHOP_PASSWORD ?? "";
const sample = (name: string) => path.join(import.meta.dirname, "../../../samples", name);

test("a shop sets its prices, a buyer uploads, orders, and an unclear drawing is priced by hand", async ({ browser }) => {
  const shop = await (await browser.newContext({ httpCredentials: { username: "shop", password } })).newPage();
  await shop.goto("/shop/prices");
  await shop.getByLabel("Name").fill("Example Laser Works");
  await shop.getByRole("button", { name: "Save the prices" }).click();
  await expect(shop.getByText("Saved. New quotes use these prices.")).toBeVisible();

  const buyer = await (await browser.newContext()).newPage();
  await buyer.goto("/");
  // Refused first, and the corrected form keeps its file and goes through.
  await buyer.getByLabel("Drawing").setInputFiles({ name: "notes.dxf", mimeType: "text/plain", buffer: Buffer.from("hello\n") });
  await buyer.getByRole("button", { name: "Get a price" }).click();
  await expect(buyer.getByText("This is not a DXF file, or it is damaged.")).toBeVisible();
  await buyer.getByLabel("Drawing").setInputFiles(sample("bracket.dxf"));
  await buyer.getByLabel("Metal and thickness").selectOption("Mild steel|3");
  await buyer.getByLabel("How many").fill("20");
  await buyer.getByRole("button", { name: "Get a price" }).click();
  await expect(buyer.getByText("160 x 100 mm, 6 holes")).toBeVisible();
  // What a part costs the shop must not reach the buyer, on the page or in the data behind it.
  expect((await buyer.content()).toLowerCase()).not.toContain("markup");
  const pdf = await buyer.request.get(`${buyer.url()}/pdf`);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  await buyer.getByLabel("Your name or company").fill("Asha Rao");
  await buyer.getByLabel("Email").fill("asha@example.com");
  await buyer.getByRole("button", { name: /^Order for/ }).click();
  await expect(buyer.getByText(/^Ordered\. Ready by/)).toBeVisible();

  await buyer.getByRole("link", { name: "New quote" }).click();
  await buyer.getByLabel("Drawing").setInputFiles(sample("open-outline.dxf"));
  await buyer.getByRole("button", { name: "Get a price" }).click();
  await expect(buyer.getByText("A person needs to look at this drawing")).toBeVisible();

  await shop.goto("/shop?status=review");
  await shop.getByRole("row").nth(1).getByRole("link").click();
  await shop.getByLabel(/^Price per part/).fill("250");
  await shop.getByLabel("Working days until ready").fill("3");
  await shop.getByRole("button", { name: "Save the price" }).click();
  await expect(shop.getByText("Priced by hand")).toBeVisible();
  await buyer.reload();
  await expect(buyer.getByRole("button", { name: /^Order for/ })).toBeVisible();

  await shop.goto("/shop?status=accepted");
  await expect(shop.getByText("Asha Rao").first()).toBeVisible();
});

test("the shop's pages and actions need the password", async ({ browser, request }) => {
  for (const url of ["/shop", "/shop/prices", "/shop/q/00000000-0000-4000-8000-000000000000/dxf"])
    expect((await request.get(url)).status(), url).toBe(401);
  const wrong = await browser.newContext({ httpCredentials: { username: "shop", password: "wrong" } });
  expect((await wrong.request.get("/shop")).status()).toBe(401);
});
