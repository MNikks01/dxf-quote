import http from "k6/http";
import { check } from "k6";

// Needs an API with raised RATE_LIMIT_PER_MINUTE and UPLOAD_RATE_LIMIT_PER_MINUTE, and the shop from load/seed.sql.
// Usage: k6 run -e BASE=http://localhost:3000 -e KEY=dxq_... load/k6.js
const { BASE, KEY } = __ENV;
const params = (name) => ({ headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" }, tags: { name } });
const drawing = open("../samples/bracket.dxf");

const steady = (exec, rate) => ({
  executor: "constant-arrival-rate",
  exec,
  rate,
  timeUnit: "1s",
  duration: "40s",
  preAllocatedVUs: 20,
  maxVUs: 60,
});
export const options = {
  scenarios: { upload: steady("upload", 10), quote: steady("quote", 20), list: steady("list", 10), pdf: steady("pdf", 5) },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    dropped_iterations: ["count<5"],
    "http_req_duration{name:upload}": ["p(95)<500"],
    "http_req_duration{name:quote}": ["p(95)<200"],
    "http_req_duration{name:list}": ["p(95)<200"],
    "http_req_duration{name:pdf}": ["p(95)<500"],
  },
};

export function setup() {
  return { ids: http.get(`${BASE}/v1/quotes?limit=100`, params("setup")).json("quotes.#.id") };
}
const ok = (res, status = 200) => check(res, { ok: (r) => r.status === status });
const any = (ids) => ids[Math.floor(Math.random() * ids.length)];
export const upload = () => {
  const body = { fileName: "bracket.dxf", dxf: drawing, material: "Mild steel", thicknessMm: 3, quantity: 1 + (__ITER % 200) };
  ok(http.post(`${BASE}/v1/quotes`, JSON.stringify(body), params("upload")), 201);
};
export const quote = ({ ids }) => ok(http.get(`${BASE}/v1/quotes/${any(ids)}`, params("quote")));
export const list = () => ok(http.get(`${BASE}/v1/quotes?limit=20`, params("list")));
export const pdf = ({ ids }) => ok(http.get(`${BASE}/v1/quotes/${any(ids)}/quote.pdf`, params("pdf")));
