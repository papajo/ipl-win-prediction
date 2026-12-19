import { NextResponse } from "next/server";

/**
 * Optional server-side proxy for CricketData.org (CricAPI) live matches.
 *
 * - Set `CRICKETDATA_API_KEY` in `.env.local` (or hosting env) to enable live feed.
 * - Free tier allows 100 hits/day, so responses are cached in memory for 3 minutes.
 * - When no key is configured, returns `{ configured: false, matches: [] }` so the
 *   UI stays fully usable with manual Live Check mode.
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

const CACHE_TTL_MS = 180_000; // 3 minutes (gentle on 100 hits/day free tier)
let cache: { fetchedAt: number; payload: { configured: true; cached: boolean; fetchedAt: string; matches: LiveMatch[] } } | null = null;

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

export async function GET() {
  const apiKey = process.env.CRICKETDATA_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json({
      configured: false,
      cached: false,
      fetchedAt: null,
      matches: [] as LiveMatch[],
      note: "Set CRICKETDATA_API_KEY in .env.local to pull live IPL scores (free tier: 100 hits/day, cached for 3 min). Manual Live Check works without a key.",
    });
  }

  const now = Date.now();
  if (cache && now - cache.fetchedAt < CACHE_TTL_MS) {
    return NextResponse.json({ ...cache.payload, cached: true });
  }

  try {
    const url = `https://api.cricapi.com/v1/currentMatches?apikey=${encodeURIComponent(apiKey)}&offset=0`;
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) {
      return NextResponse.json(
        { configured: true, cached: false, fetchedAt: null, matches: [], error: `Upstream returned HTTP ${res.status}` },
        { status: 502 },
      );
    }

    const json = (await res.json()) as { status?: string; reason?: string; data?: CricApiMatch[] };
    if (json.status !== "success" || !Array.isArray(json.data)) {
      return NextResponse.json(
        { configured: true, cached: false, fetchedAt: null, matches: [], error: json.reason ?? "Unexpected response from CricketData API." },
        { status: 502 },
      );
    }

    const all = json.data.filter((m) => m.matchType === "t20");
    const ipl = all.filter(isIplMatch);
    const chosen = (ipl.length > 0 ? ipl : all).slice(0, 6).map(normalizeMatch);

    const payload = {
      configured: true as const,
      cached: false,
      fetchedAt: new Date(now).toISOString(),
      matches: chosen,
    };
    cache = { fetchedAt: now, payload };
    return NextResponse.json(payload);
  } catch {
    return NextResponse.json(
      { configured: true, cached: false, fetchedAt: null, matches: [], error: "Could not reach CricketData API." },
      { status: 502 },
    );
  }
}
