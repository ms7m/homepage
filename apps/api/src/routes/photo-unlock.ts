import type { Env } from "../index";

// Releases the AES key for the locked photos on blog.mikka.link/lyss, but only
// for the right birthday. The check lives here (not in the page) so nobody can
// try every date offline: wrong guesses are capped per IP and in total.
//
// Secrets: LYSS_BIRTHDAY and LYSS_PHOTO_KEY (base64, 32 bytes).
// LYSS_BIRTHDAY is either an exact date ("YYYY-MM-DD") or a month-day range
// that ignores the year ("MM-DD..MM-DD", e.g. "10-10..10-13").

const IP_LIMIT = 5; // wrong guesses per IP per window
const IP_WINDOW_SECONDS = 60 * 60;
const GLOBAL_LIMIT = 40; // wrong guesses from everyone per window
const GLOBAL_WINDOW_SECONDS = 24 * 60 * 60;

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra },
  });

function matches(date: string, rule: string): boolean {
  const range = rule.match(/^(\d{2}-\d{2})\.\.(\d{2}-\d{2})$/);
  if (range) {
    const md = date.slice(5); // "MM-DD"
    return md >= range[1] && md <= range[2];
  }
  return date === rule;
}

async function sha256(text: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
}

async function hex(text: string): Promise<string> {
  return [...new Uint8Array(await sha256(text))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

interface Counter {
  n: number;
  until: number; // epoch seconds when the window ends
}

async function readCounter(env: Env, key: string): Promise<Counter | null> {
  const c = await env.ALBUMS.get<Counter>(key, "json");
  return c && c.until > Date.now() / 1000 ? c : null;
}

async function bump(env: Env, key: string, current: Counter | null, windowSeconds: number) {
  const now = Math.floor(Date.now() / 1000);
  const next: Counter = current ? { n: current.n + 1, until: current.until } : { n: 1, until: now + windowSeconds };
  // KV TTLs must be at least 60s.
  await env.ALBUMS.put(key, JSON.stringify(next), { expirationTtl: Math.max(60, next.until - now) });
  return next;
}

export async function handlePhotoUnlock(request: Request, env: Env): Promise<Response> {
  const birthday = env.LYSS_BIRTHDAY?.trim();
  const photoKey = env.LYSS_PHOTO_KEY?.trim();
  if (!birthday || !photoKey) return json({ error: "not_configured" }, 503);

  let date = "";
  try {
    date = String(((await request.json()) as { date?: unknown })?.date ?? "").trim();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: "bad_request" }, 400);

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const ipKey = `lyss:unlock:ip:${await hex(ip)}`;
  const globalKey = "lyss:unlock:global";
  const [ipCount, globalCount] = await Promise.all([readCounter(env, ipKey), readCounter(env, globalKey)]);

  const now = Date.now() / 1000;
  if (ipCount && ipCount.n >= IP_LIMIT) {
    const wait = Math.ceil(ipCount.until - now);
    return json({ error: "too_many", retryAfter: wait }, 429, { "Retry-After": String(wait) });
  }
  if (globalCount && globalCount.n >= GLOBAL_LIMIT) {
    const wait = Math.ceil(globalCount.until - now);
    return json({ error: "too_many", retryAfter: wait }, 429, { "Retry-After": String(wait) });
  }

  const ok = matches(date, birthday);
  if (ok) return json({ key: photoKey });

  const [ipNext] = await Promise.all([
    bump(env, ipKey, ipCount, IP_WINDOW_SECONDS),
    bump(env, globalKey, globalCount, GLOBAL_WINDOW_SECONDS),
  ]);
  return json({ error: "wrong", remaining: Math.max(0, IP_LIMIT - ipNext.n) }, 401);
}
