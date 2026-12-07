import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

/** GET /api/health → { ok: true, databaseTime } when the database answers. */
export async function GET() {
  await connection(); // run on every request, never at build time

  const { data, error } = await createAdminClient().rpc("health_check");
  if (error) {
    console.error("Health check failed:", error.message);
    return Response.json({ ok: false, error: "Database not reachable" }, { status: 503 });
  }
  return Response.json({ ok: true, databaseTime: data });
}
