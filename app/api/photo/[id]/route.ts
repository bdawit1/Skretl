import type { NextRequest } from "next/server";
import { getPlayers } from "@/lib/players";

const WEEK = 60 * 60 * 24 * 7;
const UA = "SkrtelFanGame/1.0 (daily football guessing game)";

// Serves a player's photo from our own origin so the browser never sees where it came from.
// Photos are static files, so they don't count against the API request quota.
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/photo/[id]">) {
  const { id } = await ctx.params;
  try {
    const player = (await getPlayers()).find((p) => String(p.id) === id);
    if (!player) return notFound();

    const image =
      (player.photoUrl && (await fetchImage(player.photoUrl))) ||
      (await fetchWikipediaPhoto(player.n));
    if (!image) return notFound();

    return new Response(image.body, {
      headers: {
        "Content-Type": image.type,
        "Cache-Control": `public, max-age=86400, s-maxage=${WEEK}, stale-while-revalidate=${WEEK}`,
      },
    });
  } catch (err) {
    // Rate limits and outages aren't cached, so the photo shows up once the source recovers.
    console.error("[api/photo]", err);
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

// Missing photos are cached too, so a player without one doesn't trigger lookups on every game.
function notFound() {
  return new Response(null, { status: 404, headers: { "Cache-Control": `public, s-maxage=${WEEK}` } });
}

// Our own response is CDN-cached for a week, so upstream fetches skip Next's data cache
// (which would otherwise also keep error responses).
async function fetchImage(url: string) {
  const res = await fetch(url, { headers: { "User-Agent": UA }, cache: "no-store" });
  if (res.status === 429 || res.status >= 500) throw new Error(`Photo source busy: ${res.status}`);
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.startsWith("image/")) return null;
  return { body: await res.arrayBuffer(), type };
}

type WikiSummary = { type?: string; description?: string; thumbnail?: { source?: string } };

// About a quarter of players have no photo from the data provider. Wikipedia has most of
// them; a page only counts if Wikipedia describes the person as a footballer.
async function fetchWikipediaPhoto(name: string) {
  for (const title of [`${name} (footballer)`, name]) {
    const res = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replaceAll(" ", "_"))}`,
      { headers: { "User-Agent": UA }, cache: "no-store" },
    );
    if (res.status === 429 || res.status >= 500) throw new Error(`Wikipedia busy: ${res.status}`);
    if (!res.ok) continue;
    const page = (await res.json()) as WikiSummary;
    const src = page.thumbnail?.source;
    if (page.type === "standard" && /football/i.test(page.description ?? "") && src && isWikimedia(src)) {
      return fetchImage(src);
    }
  }
  return null;
}

function isWikimedia(src: string) {
  try {
    const u = new URL(src);
    return u.protocol === "https:" && (u.hostname === "wikimedia.org" || u.hostname.endsWith(".wikimedia.org"));
  } catch {
    return false;
  }
}
