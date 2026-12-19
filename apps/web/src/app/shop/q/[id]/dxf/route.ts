import { apiFile, Id } from "@/lib/api";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Id.safeParse((await params).id);
  return (id.success && (await apiFile(`/v1/quotes/${id.data}/drawing.dxf`))) || new Response("Not found", { status: 404 });
}
