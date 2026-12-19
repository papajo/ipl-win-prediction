import { NextResponse } from "next/server";

/**
 * Server-side proxy for CricketData.org (CricAPI) live matches.
 *
 * Key resolution order:
 *  1. Optional BYOK header `x-cricketdata-api-key` (never cached on shared CDN, never stored).
 *  2. Site env var `CRICKETDATA_API_KEY` (shared edge cache for 3 min to protect the
 *     100 hits/day free tier across all visitors).
 *
 * When neither key is available, returns `{ configured: false, matches: [] }` so manual
 * Live Check stays fully usable.
 */

export interface LiveMatchScore {
  inning: string;
  runs: number;
  wickets: number;
  overs: number;
}

export interface LiveMatch {
  id: string;
  name: string;
  status: string;
  venue: string;
  teams: string[];
  score: LiveMatchScore[];
  matchStarted: boolean;
  matchEnded: boolean;
}

interface CricApiMatch {
  id?: string;
  name?: string;
  status?: string;
  venue?: string;
  teams?: string[];
  score?: Array<{ inning?: string; r?: number; w?: number; o?: number }>;
  matchStarted?: boolean;
  matchEnded?: boolean;
  matchType?: string;
}

const CACHE_SECONDS = 180; // 3 minutes (gentle on 100 hits/day free tier)
const SHARED_CACHE_HEADER = `public, s-maxage=${CACHE_SECONDS}, stale-while-revalidate=60`;

function isIplMatch(m: CricApiMatch): boolean {
  const name = (m.name ?? "").toLowerCase();
  const venue = (m.venue ?? "").toLowerCase();
  return name.includes("indian premier league") || name.includes(" ipl") || venue.includes("india");
}

function normalizeMatch(m: CricApiMatch): LiveMatch {
  return {
    id: String(m.id ?? ""),
    name: m.name ?? "Match",
    status: m.status ?? "",
    venue: m.venue ?? "",
    teams: Array.isArray(m.teams) ? m.teams : [],
    score: Array.isArray(m.score)
      ? m.score.map((s) => ({
          inning: String(s.inning ?? ""),
          runs: Number(s.r ?? 0),
          wickets: Number(s.w ?? 0),
          overs: Number(s.o ?? 0),
        }))
      : [],
    matchStarted: Boolean(m.matchStarted),
    matchEnded: Boolean(m.matchEnded),
  };
}

export async function GET(req: Request) {
  const userKey = req.headers.get("x-cricketdata-api-key")?.trim() || "";
  const siteKey = process.env.CRICKETDATA_API_KEY?.trim() || "";
  const usingUserKey = Boolean(userKey);
  const apiKey = userKey || siteKey;

  if (!apiKey) {
    return NextResponse.json(
      {
        configured: false,
        source: "none",
        fetchedAt: null,
        matches: [] as LiveMatch[],
        note: "Set CRICKETDATA_API_KEY on the server or paste your own free CricketData.org key below. Manual Live Check always works without a key.",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const url = `https://api.cricapi.com/v1/currentMatches?apikey=${encodeURIComponent(apiKey)}&offset=0`;
    const res = await fetch(
      url,
      usingUserKey ? { cache: "no-store" } : { next: { revalidate: CACHE_SECONDS } },
    );

    if (!res.ok) {
      return NextResponse.json(
        {
          configured: true,
          source: usingUserKey ? "byok" : "site",
          fetchedAt: null,
          matches: [],
          error: `Upstream returned HTTP ${res.status}`,
        },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }

    const json = (await res.json()) as { status?: string; reason?: string; data?: CricApiMatch[] };
    if (json.status !== "success" || !Array.isArray(json.data)) {
      return NextResponse.json(
        {
          configured: true,
          source: usingUserKey ? "byok" : "site",
          fetchedAt: null,
          matches: [],
          error: json.reason ?? "Unexpected response from CricketData API.",
        },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }

    const all = json.data.filter((m) => m.matchType === "t20");
    const ipl = all.filter(isIplMatch);
    const chosen = (ipl.length > 0 ? ipl : all).slice(0, 6).map(normalizeMatch);

    return NextResponse.json(
      {
        configured: true as const,
        source: usingUserKey ? "byok" : "site",
        fetchedAt: new Date().toISOString(),
        matches: chosen,
      },
      {
        headers: {
          "Cache-Control": usingUserKey ? "no-store" : SHARED_CACHE_HEADER,
        },
      },
    );
  } catch {
    return NextResponse.json(
      {
        configured: true,
        source: usingUserKey ? "byok" : "site",
        fetchedAt: null,
        matches: [],
        error: "Could not reach CricketData API.",
      },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
