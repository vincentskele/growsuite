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
  if (typeof password !== "string" || password.length > 1024) return NextResponse.redirect(new URL("/login?error=1", request.url), 303);
  const actual = scryptSync(password, salt, 32);
  const expected = Buffer.from(hash, "hex");
  if (expected.length !== 32 || !timingSafeEqual(actual, expected)) return NextResponse.redirect(new URL("/login?error=1", request.url), 303);

  const session = await createSession(secret);
  const response = NextResponse.redirect(new URL("/", request.url), 303);
  response.cookies.set(SESSION_COOKIE, session.value, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: session.maxAge });
  return response;
}
