import { NextResponse, type NextRequest } from "next/server";
import { isShop } from "@/lib/shop";

/** Asks for the shop's password on every page under /shop. The server actions check it again themselves. */
export function proxy(request: NextRequest) {
  if (isShop(request.headers.get("authorization"))) return NextResponse.next();
  const text = process.env.SHOP_PASSWORD ? "The shop's password is needed." : "Set SHOP_PASSWORD to use the shop's pages.";
  return new NextResponse(text, { status: 401, headers: { "www-authenticate": 'Basic realm="Shop", charset="UTF-8"' } });
}
export const config = { matcher: ["/shop", "/shop/:path*"] };
