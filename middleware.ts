import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, validSession } from "./lib/auth-session";

export async function middleware(request: NextRequest) {
  if (process.env.GROWSUITE_AUTH_ENABLED !== "true") return NextResponse.next();
  const secret = process.env.GROWSUITE_AUTH_SECRET;
  if (!secret) return new NextResponse("Authentication is unavailable", { status: 503 });

  const path = request.nextUrl.pathname;
  if (path === "/login" || path === "/api/auth/login") return NextResponse.next();
  if (await validSession(request.cookies.get(SESSION_COOKIE)?.value, secret)) return NextResponse.next();
  if (path.startsWith("/api/")) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.redirect(new URL("/login", process.env.GROWSUITE_PUBLIC_ORIGIN || request.url));
}

export const config = { matcher: ["/((?!_next/static).*)"] };
