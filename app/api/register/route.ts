import { NextResponse } from "next/server";
import { registerUser } from "@/lib/services/RegisterService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const statusByCode = { invite: 403, email_taken: 409, invalid_email: 400, password_short: 400 } as const;

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  try {
    const result = await registerUser(body);
    if (!result.ok) {
      return NextResponse.json({ error: result.code }, { status: statusByCode[result.code] });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    // Unique-email race between the pre-check and the insert.
    if (error instanceof Error && error.message.includes("UNIQUE")) {
      return NextResponse.json({ error: "email_taken" }, { status: 409 });
    }
    throw error;
  }
}
