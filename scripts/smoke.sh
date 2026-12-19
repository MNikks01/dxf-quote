#!/usr/bin/env bash
# Smoke test a deployed stack: health, readiness, and (with an API key) that the key works. With "demo" as the third
# argument also the main flow: set the example prices, upload the drawings in samples/, get a price and a PDF, order,
# and price one by hand. "demo" replaces that key's prices, so never use it with a real shop's key.
# Usage: scripts/smoke.sh <base-url> [api-key] [demo]
set -euo pipefail
BASE="${1:?usage: smoke.sh <base-url> [api-key] [demo]}"
KEY="${2:-}"
DEMO="${3:-}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
fail() { echo "SMOKE FAIL: $*" >&2; exit 1; }
status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

[ "$(status "$BASE/healthz")" = 200 ] || fail "healthz"
[ "$(status "$BASE/readyz")" = 200 ] || fail "readyz"
[ "$(status "$BASE/v1/quotes")" = 401 ] || fail "quotes were served without a key"

if [ -n "$KEY" ]; then
  AUTH=(-H "authorization: Bearer $KEY" -H "content-type: application/json")
  send() { curl -sf -X "$1" "$BASE$2" "${AUTH[@]}" -d "$3"; }
  get() { curl -sf "$BASE$1" "${AUTH[@]}"; }
  get /v1/quotes | grep -q '"quotes":' || fail "quote list"

  if [ "$DEMO" = demo ]; then
    upload() {
      node -e 'const [file, dxf] = process.argv.slice(1);
        console.log(JSON.stringify({ fileName: file, dxf: require("fs").readFileSync(dxf, "utf8"), material: "Mild steel", thicknessMm: 3, quantity: 20 }))' \
        "$1.dxf" "$ROOT/samples/$1.dxf" | curl -sf "$BASE/v1/quotes" "${AUTH[@]}" -d @-
    }
    id() { grep -o '"id":"[0-9a-f-]*"' | head -1 | cut -d'"' -f4; }
    send PUT /v1/price-book "$(cat "$ROOT/apps/web/src/lib/example-prices.json")" >/dev/null || fail "save prices"
    QUOTE="$(upload bracket)" || fail "upload"
    echo "$QUOTE" | grep -q '"status":"priced"' || fail "a clean drawing got no price: $(echo "$QUOTE" | head -c 500)"
    ID="$(echo "$QUOTE" | id)"
    get "/v1/quotes/$ID/quote.pdf" | head -c 5 | grep -q '%PDF-' || fail "pdf"
    send POST "/v1/quotes/$ID/accept" '{"name":"Smoke Test","email":"smoke@example.com"}' | grep -q '"status":"accepted"' || fail "order"
    OPEN="$(upload open-outline)" || fail "upload of an open outline"
    echo "$OPEN" | grep -q '"status":"review"' || fail "an open outline was priced"
    ID="$(echo "$OPEN" | id)"
    [ "$(status "$BASE/v1/quotes/$ID/accept" "${AUTH[@]}" -d '{"name":"x","email":"x@example.com"}')" = 409 ] || fail "ordered without a price"
    send POST "/v1/quotes/$ID/price" '{"unitPrice":250,"leadDays":3}' | grep -q '"status":"priced"' || fail "price by hand"
  fi
fi
echo "smoke ok: $BASE"
