import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "showroom-erp",
    timestamp: new Date().toISOString(),
  });
}
