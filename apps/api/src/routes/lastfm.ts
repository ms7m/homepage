import type { Env } from "../index";
import { getSpotifyToken } from "../lib/metadata";

const BASE = "https://ws.audioscrobbler.com/2.0/";
const PLACEHOLDER = "2a96cbd8b46e442fc41c2b86b821562f";
const CACHE_KEY = "lastfm:stats";
const LAST_GOOD_KEY = "lastfm:stats:last-good";
const FAILURE_KEY = "lastfm:stats:failure";
const CACHE_TTL_SECONDS = 2 * 60 * 60; // 2 hours
const FAILURE_TTL_SECONDS = 5 * 60; // back off from last.fm after an error

async function lastfmCall(params: Record<string, string>, env: Env): Promise<any> {
  const qs = new URLSearchParams({
    ...params,
    user: env.LASTFM_USER?.trim() ?? "",
    api_key: env.LASTFM_API_KEY?.trim() ?? "",
    format: "json",
  });
  const res = await fetch(`${BASE}?${qs}`, {
    headers: { "User-Agent": "mikka.link/1.0" },
  });
  const text = await res.text();
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`last.fm ${params.method}: HTTP ${res.status}, non-JSON body: ${text.slice(0, 200)}`);
  }
  if (!res.ok || data?.error) {
    throw new Error(`last.fm ${params.method}: HTTP ${res.status}, error ${data?.error}: ${data?.message}`);
  }
  return data;
}

function bestImage(images: any[]): string {
  if (!Array.isArray(images)) return "";
  for (const size of ["extralarge", "large", "medium"]) {
    const img = images.find((i: any) => i.size === size);
    const url: string = img?.["#text"] ?? "";
    if (url && !url.includes(PLACEHOLDER)) return url;
  }
  return "";
}

async function resolveTrackArt(artist: string, track: string, apiKey: string): Promise<string> {
  const res = await fetch(
    `${BASE}?method=track.getinfo&artist=${encodeURIComponent(artist)}&track=${encodeURIComponent(track)}&api_key=${apiKey}&format=json`
  );
  const data = (await res.json()) as any;
  return bestImage(data.track?.album?.image ?? []);
}

async function resolveArtistImage(artistName: string, env: Env): Promise<string> {
  try {
    const access_token = await getSpotifyToken(env);

    const searchRes = await fetch(
      `https://api.spotify.com/v1/search?q=${encodeURIComponent(artistName)}&type=artist&limit=1`,
      { headers: { Authorization: `Bearer ${access_token}` } }
    );
    if (!searchRes.ok) return "";
    const data = (await searchRes.json()) as any;
    return data.artists?.items?.[0]?.images?.[0]?.url ?? "";
  } catch {
    return "";
  }
}

async function fetchFresh(env: Env) {
  // Since 2026-12-01 Last.fm returns error 33 ("Pro Required") for these read
  // methods unless the API key owner has an active Pro subscription.
  const [userData, topTrackData, topArtistData] = await Promise.all([
    lastfmCall({ method: "user.getinfo" }, env),
    lastfmCall({ method: "user.gettoptracks", period: "7day", limit: "1" }, env),
    lastfmCall({ method: "user.gettopartists", period: "7day", limit: "1" }, env),
  ]);

  const u = userData.user;
  const user = u ? { totalScrobbles: Number(u.playcount).toLocaleString("en-US") } : null;

  const rawTrack = topTrackData.toptracks?.track?.[0] ?? null;
  const rawArtist = topArtistData.topartists?.artist?.[0] ?? null;

  let trackArt = "";
  if (rawTrack) {
    try { trackArt = await resolveTrackArt(rawTrack.artist.name, rawTrack.name, env.LASTFM_API_KEY); } catch {}
  }

  let artistImageUrl = "";
  if (rawArtist) {
    try { artistImageUrl = await resolveArtistImage(rawArtist.name, env); } catch {}
  }

  return {
    user,
    topTrack: rawTrack
      ? {
          name: rawTrack.name,
          artist: rawTrack.artist.name,
          artUrl: trackArt,
          url: rawTrack.url,
          playcount: rawTrack.playcount,
        }
      : null,
    topArtist: rawArtist
      ? {
          name: rawArtist.name,
          url: rawArtist.url,
          playcount: rawArtist.playcount,
          imageUrl: artistImageUrl,
        }
      : null,
  };
}

export async function handleLastFm(_request: Request, env: Env): Promise<Response> {
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    });

  try {
    const cached = await env.ALBUMS.get(CACHE_KEY);
    if (cached) return json(JSON.parse(cached));

    const recentFailure = await env.ALBUMS.get(FAILURE_KEY);
    if (recentFailure) throw new Error(recentFailure);

    const data = await fetchFresh(env);
    if (!data.user) throw new Error("last.fm returned no user data");
    const body = JSON.stringify(data);
    await Promise.all([
      env.ALBUMS.put(CACHE_KEY, body, { expirationTtl: CACHE_TTL_SECONDS }),
      env.ALBUMS.put(LAST_GOOD_KEY, body),
    ]);
    return json(data);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("lastfm fetch failed:", message);
    await env.ALBUMS.put(FAILURE_KEY, message, { expirationTtl: FAILURE_TTL_SECONDS }).catch(() => {});
    // Serve the last good payload instead of caching an empty one.
    const lastGood = await env.ALBUMS.get(LAST_GOOD_KEY).catch(() => null);
    if (lastGood) return json(JSON.parse(lastGood));
    return json({ user: null, topTrack: null, topArtist: null, error: message }, 502);
  }
}
