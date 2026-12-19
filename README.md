# DXF Quote

Instant quotes for a sheet-metal shop. A buyer uploads a DXF drawing and gets a price, a ready date and a PDF quote in seconds. A drawing that is not clear gets no guess: it goes to a person.

![dxf-quote demo](docs/demo.gif)

## Features

- **Reads the drawing:** lines, arcs, circles, polylines, ellipses and splines from a DXF text file, in the units it states. It works out the size, the area, the length to cut and the number of pierces, and shows the outline back to the buyer.
- **Finds problems:** open outlines, several parts in one file, blocks and other shapes it cannot read, and parts that do not fit the shop's sheet. These go to the shop with the reason. Lines drawn twice are counted once.
- **Prices by arithmetic,** from the shop's own price book: metal by weight and by how many parts fit a sheet, machine time, setup, markup, smallest order and tax. The shop sees each figure. The buyer sees the price, and what it would be at other quantities.
- **Promises a date it can keep:** working days and holidays, plus the machine time of every order already accepted.
- **Orders:** the buyer accepts at the quoted price until it expires. Later changes to the price book do not change a quote.
- **Pricing by hand:** the shop sets a price and a lead time for a drawing in review, and the buyer's page shows it.

| Endpoint                              | Auth    | Purpose                                                          |
| ------------------------------------- | ------- | ---------------------------------------------------------------- |
| `GET`, `PUT /v1/price-book`           | API key | The shop's metals, rates, sheet, calendar and tax                |
| `POST /v1/quotes`                     | API key | Read a drawing and price it. Takes an `Idempotency-Key`          |
| `GET /v1/quotes?status&limit&offset`  | API key | Quotes, newest first, with a count per status                    |
| `GET /v1/quotes/:id`                  | API key | One quote, with its costs and ready date                         |
| `GET /v1/quotes/:id/quote.pdf`        | API key | The quote as a PDF                                               |
| `GET /v1/quotes/:id/drawing.dxf`      | API key | The drawing as it was uploaded                                   |
| `POST /v1/quotes/:id/price`           | API key | Price a drawing in review by hand                                |
| `POST /v1/quotes/:id/accept`          | API key | Order at the quoted price. A repeat returns the same order       |
| `POST /v1/quotes/:id/done`            | API key | The order is finished, so its machine time is free               |
| `DELETE /v1/quotes/:id`               | API key | Delete a quote with its drawing and buyer                        |
| `GET /healthz`, `/readyz`, `/metrics` | no      | Liveness, readiness (Postgres; fails while draining), Prometheus |

Each API key is one shop and sees only its own quotes. Another shop's quotes return 404.

**Frontend:** built, because the upload page is the product. `/` takes a drawing and `/q/:id` is the buyer's quote. `/shop` and `/shop/prices` are for the shop and need `SHOP_PASSWORD`. The Next.js app calls the API server-side with the shop's API key, which never reaches the browser.

## Run

```bash
cp .env.example .env                          # set POSTGRES_PASSWORD and SHOP_PASSWORD
docker compose up -d --build --wait           # postgres, api on :3000, web on :3001
docker compose exec api node dist/keys.js web # prints an API key once: put it in .env as WEB_API_KEY
docker compose up -d --wait web
```

Open http://localhost:3001/shop/prices, replace the example figures with your own and save. Then upload a drawing from `samples/` on http://localhost:3001.

Development needs Node 24, pnpm 12 and Docker:

```bash
pnpm install && pnpm lint && pnpm typecheck && pnpm build
DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres pnpm test  # integration tests skip without it
scripts/smoke.sh http://localhost:3000 dxq_... demo                          # replaces that key's prices: use a spare key
cd apps/web && SHOP_PASSWORD=... pnpm e2e                                    # Playwright, against the stack
```

## Tech

```
apps/api/   Express 5: TypeScript (ESM, strict), Postgres 17 via pg, zod, pino, prom-client, pdfkit, Sentry
  src/modules/drawings/     dxf.ts (reads the file), part.ts (joins outlines, finds holes and problems)
  src/modules/pricing/      price.ts, calendar.ts, the price book
  src/modules/quotes/       quotes, orders, the PDF
  src/modules/auth/, health/
apps/web/   Next.js 16 (App Router, React 19, Tailwind 4), server-rendered; writes via server actions
samples/    two drawings that get a price and one that does not
ops/prometheus/  scrape config, p95/p99 recording rules, alerts
scripts/    smoke.sh, backup.sh, restore.sh, backup-restore-test.sh
load/       seed.sql, k6.js
```

**Type safety:** TypeScript strict with `noUncheckedIndexedAccess`, and typescript-eslint's type-checked rules. Every SQL query has a typed row. zod validates env, requests, the price book, and every API response the web app reads. Money is whole hundredths, never fractions.

**Operations:**

- **Orders:** accepting locks the shop's row, so two buyers cannot be promised the same machine time. The same lock numbers the quotes.
- **Reading a drawing** runs in the API process. Limits on size, shapes and points keep the worst file tested at about 0.2 s. Uploads are limited to 60 a minute per shop.
- **Timeouts:** SQL statements stop after 10 s, and the web app's calls to the API after 10 s. No other service is called.
- **Database pool:** `DB_POOL_MAX` is 10 per process. Keep API replicas × 10 below Postgres `max_connections` (100 by default, so up to 9).
- **Shutdown:** SIGTERM fails readiness, drains requests, then closes the pool under `SHUTDOWN_TIMEOUT_MS`. `docker compose stop` exits 0 for every service.
- **What to watch:** `ops/prometheus/alerts.yml` covers the API down, 5xx rate, p99 latency, readiness, slow drawings, and over half of the drawings needing a person. `docker compose --profile monitoring up` starts Prometheus on :9090. Errors go to Sentry when `SENTRY_DSN` is set.
- **Rollback:** images are tagged with the git SHA, so a rollback redeploys the previous tag. Migrations only add (expand, then contract in a later release), so the previous image still runs.
- **Backups:** `backup.sh` and `restore.sh` use `pg_dump` and `pg_restore`. `backup-restore-test.sh` restores into a scratch database and compares row counts.

**Security:** a quote's address holds a random id and works as its password, so it is kept out of search engines and referrers. Buyers never receive the shop's costs or markup. The shop's password is checked on its pages and again in each of its actions. Drawings are only ever returned as downloads. API keys are random, stored as SHA-256 hashes and shown once. CORS allows only `CORS_ORIGINS` (none by default). Credential headers are redacted from logs, and clients never see 5xx details. Containers run as non-root, read-only, with all capabilities dropped. `.trivyignore` lists two busybox findings that had no published fix, with an expiry date.

**Measured** (API on the host, Postgres in Docker, MacBook, k6 for 40 s, one shop with 20,000 quotes): 1,803 requests at 45 per second with 0 failures. p95 was 28 ms to read and price a drawing, 15 ms for one quote, 26 ms for the list and 20 ms for a PDF.

## Tradeoffs

- **Not tried with a real shop:** the figures in the example price book are made up. Compare some past jobs with your own prices before showing it to buyers.
- **Flat cutting only:** bend lines are noted and not priced. There is no finishing, delivery or payment.
- **One part per file,** as a DXF text file. Blocks, binary DXF and DWG are not read. Outlines that cross each other are not detected.
- **Simple layout:** parts are placed in straight rows, either way round. Real nesting fits more on a sheet, so prices lean high for odd shapes.
- **One machine:** all orders share one queue of machine minutes.
- **Nobody is notified:** the shop watches `/shop`, and the buyer comes back to the quote's page.
- **One password for the shop,** with no limit on guesses beyond its length, so use a long one or put `/shop` behind SSO. The upload limit is shared by all of a shop's buyers.
- **Quotes are kept until deleted,** with the buyer's name and email.
- **PDF letters:** the built-in fonts cover Western European text. Other letters print as "?".
- **No AI:** every figure is arithmetic, so it can be checked.
