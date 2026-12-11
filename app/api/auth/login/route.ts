import { scryptSync, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, createSession } from "../../../../lib/auth-session";

export async function POST(request: NextRequest) {
  const secret = process.env.GROWSUITE_AUTH_SECRET;
  const salt = process.env.GROWSUITE_PASSWORD_SALT;
  const hash = process.env.GROWSUITE_PASSWORD_HASH;
  if (process.env.GROWSUITE_AUTH_ENABLED !== "true" || !secret || !salt || !hash) {
    return new NextResponse("Authentication is unavailable", { status: 503 });
  }

  const form = await request.formData();
  const password = form.get("password");
  if (typeof password !== "string" || password.length > 1024) return new NextResponse(null, { status: 303, headers: { Location: "/login?error=1" } });
  const matches = (candidate: string | undefined, candidateSalt: string | undefined) => {
    if (!candidateSalt) return false;
    const actual = scryptSync(password, candidateSalt, 32);
    const expected = Buffer.from(candidate || "", "hex");
    return expected.length === 32 && timingSafeEqual(actual, expected);
  };
  const role = matches(hash, salt) ? "owner" : matches(process.env.GROWSUITE_VIEWER_PASSWORD_HASH, process.env.GROWSUITE_VIEWER_PASSWORD_SALT) ? "viewer" : null;
  if (!role) return new NextResponse(null, { status: 303, headers: { Location: "/login?error=1" } });

  const session = await createSession(secret, role, process.env.GROWSUITE_VIEWER_PASSWORD_HASH);
  const response = new NextResponse(null, { status: 303, headers: { Location: process.env.GROWSUITE_WORKSPACE_PATH || "/" } });
  response.cookies.set(SESSION_COOKIE, session.value, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: session.maxAge });
  return response;
}
