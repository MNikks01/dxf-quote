import { createHash, timingSafeEqual } from "node:crypto";

const sha = (s: string) => createHash("sha256").update(s).digest();

/** Whether a Basic `Authorization` header holds the shop's password. Any user name will do. Without a password set, nobody gets in. */
export function isShop(header: string | null, password = process.env.SHOP_PASSWORD): boolean {
  const given = /^Basic ([\w+/=]+)$/i.exec(header ?? "")?.[1];
  if (!password || !given) return false;
  const text = Buffer.from(given, "base64").toString("utf8");
  return timingSafeEqual(sha(text.slice(text.indexOf(":") + 1)), sha(password));
}
