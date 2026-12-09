export const SESSION_COOKIE = "growsuite_session";
const SESSION_LIFETIME = 30 * 24 * 60 * 60 * 1000;

async function signature(value: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function createSession(secret: string): Promise<{ value: string; maxAge: number }> {
  const expires = String(Date.now() + SESSION_LIFETIME);
  return { value: `${expires}.${await signature(expires, secret)}`, maxAge: SESSION_LIFETIME / 1000 };
}

export async function validSession(value: string | undefined, secret: string): Promise<boolean> {
  if (!value) return false;
  const match = /^(\d{13})\.([a-f0-9]{64})$/.exec(value);
  if (!match) return false;
  const expires = Number(match[1]);
  if (expires <= Date.now() || expires > Date.now() + SESSION_LIFETIME) return false;
  const expected = await signature(match[1], secret);
  let difference = 0;
  for (let index = 0; index < expected.length; index++) difference |= expected.charCodeAt(index) ^ match[2].charCodeAt(index);
  return difference === 0;
}
