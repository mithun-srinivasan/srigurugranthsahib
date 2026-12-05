/**
 * app/shabad-of-day/route.ts
 * ---------------------------------------------------------------------------
 * GET route handler for the Shabad of the Day (item 11).
 *
 * Returns the same shabad for everyone on a given calendar date
 * (deterministic by date-keyed Ang derivation), with s-maxage /
 * stale-while-revalidate cache headers so all viewers see the same shabad
 * and CDNs can cache it.
 *
 * The client ShabadOfDayCard can fetch from this endpoint. The card keeps its
 * localStorage date-keyed cache for offline fallback.
 */

import { getDeterministicShabadOfDay } from "@/lib/data";

// Cache until the next IST midnight (IST = UTC+5:30, no DST) to match
// getDeterministicShabadOfDay's IST day boundary.
function endOfDaySeconds(): number {
  const DAY = 86_400;
  const IST_OFFSET = 19_800;
  const istNow = Math.floor(Date.now() / 1000) + IST_OFFSET;
  return Math.max(1, DAY - (istNow % DAY));
}

export async function GET(): Promise<Response> {
  try {
    const shabad = await getDeterministicShabadOfDay();
    if (!shabad) {
      return Response.json({ error: "Shabad unavailable" }, { status: 502 });
    }

    return Response.json(shabad, {
      headers: {
        "Cache-Control": `public, s-maxage=${endOfDaySeconds()}, stale-while-revalidate=60`,
      },
    });
  } catch {
    return Response.json({ error: "Shabad unavailable" }, { status: 502 });
  }
}
