import type { NextRequest } from "next/server";
import { getPlayers } from "@/lib/players";

const WEEK = 60 * 60 * 24 * 7;

// Serves a player's photo from our own origin so the browser never sees where it came from.
// Which photo to use is worked out during the weekly data refresh (see attachPhotos).
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/photo/[id]">) {
  const { id } = await ctx.params;
  try {
    const player = (await getPlayers()).find((p) => String(p.id) === id);
    if (!player?.photo || !player.photoUrl) {
      return new Response(null, { status: 404, headers: { "Cache-Control": "public, s-maxage=86400" } });
    }

    const res = await fetch(player.photoUrl, {
      headers: { "User-Agent": "SkrtelFanGame/1.0 (daily football guessing game)" },
      cache: "no-store",
    });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.startsWith("image/")) throw new Error(`Photo fetch failed: ${res.status}`);

    return new Response(await res.arrayBuffer(), {
      headers: {
        "Content-Type": type,
        "Cache-Control": `public, max-age=86400, s-maxage=${WEEK}, stale-while-revalidate=${WEEK}`,
      },
    });
  } catch (err) {
    // Not cached, so a passing upstream hiccup doesn't hide the photo for a week.
    console.error("[api/photo]", err);
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
