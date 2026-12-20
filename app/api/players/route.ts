import { getPlayers } from "@/lib/players";

// A cold load pages through the whole league, which can take a while on the free plan.
export const maxDuration = 60;

export async function GET() {
  try {
    // Photo URLs would reveal the data provider, so they are stripped here.
    const players = (await getPlayers()).map((record) => {
      const { photoUrl, ...p } = record;
      void photoUrl;
      return p;
    });
    return Response.json(
      { players },
      { headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" } },
    );
  } catch (err) {
    // Details stay in the server log; players only see a generic message.
    console.error("[api/players]", err);
    return Response.json(
      { error: "Player data is unavailable right now." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
