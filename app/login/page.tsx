import type { Metadata } from "next";

export const metadata: Metadata = { title: "site login" };

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, color: "#edf0e9", background: "#101411" }}>
      <form action="/api/auth/login" method="post" style={{ width: "min(100%, 380px)", display: "grid", gap: 18, padding: 32, background: "#191f1a", border: "1px solid #2a342c", borderRadius: 18 }}>
        <div style={{ fontFamily: "Fraunces, Georgia, serif", fontSize: 30 }}>Site Login</div>
        <p style={{ color: "#a1aaa0" }}>Enter the owner or viewer password to open the workspace.</p>
        <label htmlFor="password" style={{ display: "grid", gap: 8 }}>Password
          <input id="password" name="password" type="password" autoComplete="current-password" required autoFocus style={{ width: "100%", padding: 12, color: "#edf0e9", background: "#151a16", border: "1px solid #48574a", borderRadius: 8, fontSize: 16 }} />
        </label>
        {error && <p role="alert" style={{ color: "#f0a4a1" }}>That password didn’t work. Try again.</p>}
        <button type="submit" style={{ padding: 12, border: 0, borderRadius: 8, background: "#a4cba6", color: "#172419", fontSize: 16, fontWeight: 700 }}>Sign in</button>
      </form>
    </main>
  );
}
