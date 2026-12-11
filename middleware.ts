import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, sessionRole } from "./lib/auth-session";

export async function middleware(request: NextRequest) {
  if (process.env.GROWSUITE_AUTH_ENABLED !== "true") return NextResponse.next();
  const secret = process.env.GROWSUITE_AUTH_SECRET;
  if (!secret) return new NextResponse("Authentication is unavailable", { status: 503 });

  const path = request.nextUrl.pathname;
  if (path === "/login" || path === "/api/auth/login") return NextResponse.next();
  const role = await sessionRole(request.cookies.get(SESSION_COOKIE)?.value, secret, process.env.GROWSUITE_VIEWER_PASSWORD_HASH);
  if (role === "owner") return NextResponse.next();
  if (role === "viewer") {
    if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return NextResponse.next();
    return NextResponse.json({ error: "This login is view only." }, { status: 403 });
  }
  if (path.startsWith("/api/")) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.redirect(new URL("/login", process.env.GROWSUITE_PUBLIC_ORIGIN || request.url));
}

export const config = { matcher: ["/((?!_next/static).*)"] };
