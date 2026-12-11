export const SESSION_COOKIE = "growsuite_session";
export type SessionRole = "owner" | "viewer";
const SESSION_LIFETIME = 30 * 24 * 60 * 60 * 1000;

async function signature(value: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function createSession(secret: string, role: SessionRole = "owner", viewerHash?: string): Promise<{ value: string; maxAge: number }> {
  const expires = String(Date.now() + SESSION_LIFETIME);
  const payload = `${role}.${expires}`;
  if (role === "viewer" && !viewerHash) throw new Error("Viewer login is unavailable");
  const signingKey = role === "viewer" ? `${secret}:${viewerHash}` : secret;
  return { value: `${payload}.${await signature(payload, signingKey)}`, maxAge: SESSION_LIFETIME / 1000 };
}

export async function sessionRole(value: string | undefined, secret: string, viewerHash?: string): Promise<SessionRole | null> {
  if (!value) return null;
  const match = /^(?:(owner|viewer)\.)?(\d{13})\.([a-f0-9]{64})$/.exec(value);
  if (!match) return null;
  const expires = Number(match[2]);
  if (expires <= Date.now() || expires > Date.now() + SESSION_LIFETIME) return null;
  if (match[1] === "viewer" && !viewerHash) return null;
  // Existing signed sessions have no role and remain owner sessions until expiry.
  const signingKey = match[1] === "viewer" ? `${secret}:${viewerHash}` : secret;
  const expected = await signature(match[1] ? `${match[1]}.${match[2]}` : match[2], signingKey);
  let difference = 0;
  for (let index = 0; index < expected.length; index++) difference |= expected.charCodeAt(index) ^ match[3].charCodeAt(index);
  return difference === 0 ? (match[1] as SessionRole || "owner") : null;
}
