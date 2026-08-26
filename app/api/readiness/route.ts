import { getRawDb } from "@/db";
import { getBucket, getSecretsMasterKey } from "@/db/runtime";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const check = await getRawDb().prepare("SELECT 1 AS ready").first<{ ready: number }>();
    getBucket();
    if (Number(check?.ready) !== 1 || !getSecretsMasterKey()) throw new Error("not_ready");
    return Response.json(
      { status: "ready" },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { status: "not_ready" },
      { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "10" } },
    );
  }
}
