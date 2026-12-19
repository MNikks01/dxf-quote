import PDFDocument from "pdfkit";
import type { PriceBook } from "../pricing/book.js";
import { today } from "../pricing/calendar.js";
import type { Quote } from "./repository.js";
import type { Timing } from "./service.js";

/** The built-in PDF fonts cover Western European letters only, so anything else is shown as a question mark. */
const latin = (s: string) => s.replace(/[^\n\x20-\x7e\xa0-\xff]/g, "?");
export const money = (cents: number, currency: string) =>
  `${currency} ${(cents / 100).toLocaleString(currency === "INR" ? "en-IN" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = (day: string) =>
  new Date(day).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export const quoteNumber = (n: number) => `Q-${String(n).padStart(4, "0")}`;

/** The quote as one A4 page. The caller pipes the stream. It shows what the buyer pays, never what it costs the shop. */
export function quotePdf(quote: Quote, timing: Timing, book: PriceBook): PDFKit.PDFDocument {
  const p = quote.price!;
  const ordered = quote.status !== "priced";
  const doc = new PDFDocument({
    size: "A4",
    margin: 50,
    info: { Title: `Quote ${quoteNumber(quote.number)}`, Author: latin(book.shopName) },
  });
  const on = (time: string) => date(today(book.timeZone, new Date(time)));
  const left = 50;
  const right = 545;
  doc.font("Helvetica-Bold").fontSize(18).text(latin(book.shopName), left, 50, { width: 300 });
  doc.font("Helvetica").fontSize(9).fillColor("#555").text(latin(book.shopDetails), { width: 300 });
  const top = doc.y;
  doc
    .fillColor("#000")
    .font("Helvetica-Bold")
    .fontSize(14)
    .text(`Quote ${quoteNumber(quote.number)}`, 345, 52, { width: 200, align: "right" });
  doc
    .font("Helvetica")
    .fontSize(9)
    .text(`Date: ${on(quote.createdAt)}`, { width: 200, align: "right" })
    .text(ordered ? `Ordered: ${on(quote.acceptedAt!)}` : `Valid until: ${date(quote.validUntil!)}`, {
      width: 200,
      align: "right",
    });
  if (quote.buyerName) doc.text(`For: ${latin(quote.buyerName)}`, { width: 200, align: "right" });

  let y = Math.max(top, doc.y) + 20;
  const row = (label: string, text: string, bold = false) => {
    doc.font("Helvetica").fontSize(10).fillColor("#555").text(label, left, y, { width: 140 });
    doc
      .font(bold ? "Helvetica-Bold" : "Helvetica")
      .fillColor("#000")
      .text(latin(text), left + 150, y, { width: right - left - 150 });
    y = doc.y + 5;
  };
  row("Drawing", quote.fileName);
  row("Material", `${quote.material}, ${quote.thicknessMm} mm`);
  if (quote.part) {
    const { width, height, holes } = quote.part;
    row("Part", `${width.toFixed(1)} x ${height.toFixed(1)} mm, ${holes} ${holes === 1 ? "hole" : "holes"}`);
  }
  row("Quantity", String(quote.quantity));
  row("Ready", ordered ? `by ${date(timing.readyBy!)}` : `by ${date(timing.readyBy!)}, if ordered today`, true);

  if (quote.part) {
    const box = { x: left, y: y + 8, w: right - left, h: 250 };
    doc.rect(box.x, box.y, box.w, box.h).lineWidth(0.5).stroke("#ccc");
    const scale = Math.min((box.w - 30) / quote.part.width, (box.h - 30) / quote.part.height);
    doc
      .save()
      .translate(box.x + (box.w - quote.part.width * scale) / 2, box.y + (box.h - quote.part.height * scale) / 2)
      .scale(scale)
      .path(quote.part.path)
      .lineWidth(0.8 / scale)
      .fillAndStroke("#e8edf2", "#1f2937", "even-odd")
      .restore();
    y = box.y + box.h;
  }
  y += 20;
  const amount = (label: string, cents: number, bold = false) => {
    doc
      .font(bold ? "Helvetica-Bold" : "Helvetica")
      .fontSize(bold ? 12 : 10)
      .fillColor("#000");
    doc.text(latin(label), left, y, { width: 300 });
    doc.text(money(cents, p.currency), 345, y, { width: 200, align: "right" });
    y = doc.y + 6;
  };
  amount("Price per part", p.unit);
  amount(`${quote.quantity} ${quote.quantity === 1 ? "part" : "parts"}`, p.subtotal);
  amount(`${p.taxName} ${p.taxPercent}%`, p.tax);
  doc.moveTo(left, y).lineTo(right, y).lineWidth(0.5).stroke("#999");
  y += 8;
  amount("Total", p.total, true);
  doc.font("Helvetica").fontSize(8).fillColor("#555");
  doc.text("Flat cutting only: no bending, finishing or delivery. This is a quote, not a tax invoice.", left, y + 12, {
    width: right - left,
  });
  doc.end();
  return doc;
}
