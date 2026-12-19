"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ballsToOvers, evaluateLiveChase, oversToBalls } from "@/lib/live";
import { MODEL } from "@/lib/predict";
import { teamCode } from "@/lib/teams";
import type { LiveMatch } from "@/app/api/live/route";

const ALL_TEAMS = MODEL.categories.batting_team.filter((t): t is string => Boolean(t)).sort();

const ALL_CITIES = MODEL.categories.city.filter((c): c is string => Boolean(c));

const ACCURACY = `${(Math.round(MODEL.metrics.accuracy * 1000) / 10).toFixed(1)}%`;

const BYOK_STORAGE_KEY = "ipl-game:byok-cricketdata";

interface LiveApiResponse {
  configured: boolean;
  source?: "byok" | "site" | "none";
  fetchedAt?: string | null;
  matches: LiveMatch[];
  note?: string;
  error?: string;
}

function readStoredKey(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(BYOK_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function writeStoredKey(key: string) {
  if (typeof window === "undefined") return;
  try {
    if (key) window.localStorage.setItem(BYOK_STORAGE_KEY, key);
    else window.localStorage.removeItem(BYOK_STORAGE_KEY);
  } catch {
    /* private mode / unavailable storage */
  }
}

export default function LiveCheck() {
  const [batting, setBatting] = useState("Mumbai Indians");
  const [bowling, setBowling] = useState("Chennai Super Kings");
  const [city, setCity] = useState("Mumbai");
  const [target, setTarget] = useState(180);
  const [score, setScore] = useState(90);
  const [wickets, setWickets] = useState(3);
  const [oversInput, setOversInput] = useState("10.0");

  const [feed, setFeed] = useState<LiveApiResponse | null>(null);
  const [feedLoading, setFeedLoading] = useState(false);
  const [byokOpen, setByokOpen] = useState(false);
  const [byokDraft, setByokDraft] = useState("");
  const [byokSaved, setByokSaved] = useState("");

  const ballsBowled = useMemo(() => {
    const parsed = Number.parseFloat(oversInput);
    if (!Number.isFinite(parsed)) return 60;
    return oversToBalls(parsed);
  }, [oversInput]);

  const ballsLeft = 120 - ballsBowled;

  const evalResult = useMemo(
    () =>
      evaluateLiveChase({
        batting_team: batting,
        bowling_team: bowling,
        city,
        target,
        score,
        wickets_fallen: wickets,
        balls_left: ballsLeft,
      }),
    [batting, bowling, city, target, score, wickets, ballsLeft],
  );

  async function fetchLiveFeed(keyOverride?: string) {
    setFeedLoading(true);
    const key = keyOverride !== undefined ? keyOverride : byokSaved;
    const headers: HeadersInit = key ? { "x-cricketdata-api-key": key } : {};
    try {
      const res = await fetch("/api/live", { headers });
      const data = (await res.json()) as LiveApiResponse;
      setFeed(data);
    } catch {
      setFeed({ configured: false, matches: [], error: "Could not reach /api/live." });
    } finally {
      setFeedLoading(false);
    }
  }

  function saveByokKey() {
    const cleaned = byokDraft.trim();
    setByokSaved(cleaned);
    writeStoredKey(cleaned);
    void fetchLiveFeed(cleaned);
  }

  function clearByokKey() {
    setByokDraft("");
    setByokSaved("");
    writeStoredKey("");
    void fetchLiveFeed("");
  }

  useEffect(() => {
    let active = true;
    const stored = readStoredKey();
    const headers: HeadersInit = stored ? { "x-cricketdata-api-key": stored } : {};
    fetch("/api/live", { headers })
      .then((res) => res.json() as Promise<LiveApiResponse>)
      .then((data) => {
        if (!active) return;
        if (stored) {
          setByokSaved(stored);
          setByokDraft(stored);
        }
        setFeed(data);
      })
      .catch(() => {
        if (active) setFeed({ configured: false, matches: [], error: "Could not reach /api/live." });
      });
    return () => {
      active = false;
    };
  }, []);

  function applyLiveMatch(match: LiveMatch) {
    if (match.score.length < 2) return;
    const first = match.score[0];
    const second = match.score[1];
    const nextTarget = first.runs + 1;

    // Try matching the chasing team name from the second inning label.
    const secondName = second.inning.replace(/\s*Inning.*$/i, "").trim();
    const matchedBat = ALL_TEAMS.find((t) => secondName.toLowerCase().includes(t.toLowerCase())) ?? match.teams[1] ?? batting;
    const matchedBowl = match.teams.find((t) => t !== matchedBat) ?? bowling;

    setBatting(matchedBat);
    setBowling(matchedBowl);
    setTarget(nextTarget);
    setScore(second.runs);
    setWickets(Math.min(10, Math.max(0, second.wickets)));
    setOversInput(second.overs.toFixed(1));

    const matchedCity = ALL_CITIES.find((c) => match.venue.toLowerCase().includes(c.toLowerCase()));
    if (matchedCity) setCity(matchedCity);
  }

  const bat = teamCode(batting);
  const bowl = teamCode(bowling);

  return (
    <div className="wrap">
      <header className="hd">
        <Link href="/" className="wm wm-link">
          <b>beat</b> the model
        </Link>
        <nav className="nav" aria-label="Sections">
          <Link href="/">← Play 10 chases</Link>
          <span className="nav-current">Live Check</span>
        </nav>
      </header>

      <main className="live-main">
        <div className="eb">Live Check · What-if calculator</div>
        <h1 className="hl live-hl">Plug in any chase</h1>
        <p className="live-intro">
          Type a live IPL 2nd-innings score (or pull from the optional CricketData.org feed below) to see
          what our {ACCURACY}-accurate logistic regression model thinks right now.
        </p>

        <div className="strip">
          <div className="strip-score">
            <small>{city} · 2nd innings</small>
            <span className="tc">{bat}</span>{" "}
            <b>
              {score}/{wickets}
            </b>{" "}
            <span className="ov">{ballsToOvers(ballsBowled)} ov · v</span> <span className="tc">{bowl}</span>
          </div>
          <div>
            <small>Target</small>
            <b>{target}</b>
          </div>
          <div>
            <small>Runs left</small>
            <b>{Math.max(0, evalResult.runsLeft)}</b>
          </div>
          <div>
            <small>Balls left</small>
            <b>{Math.max(0, evalResult.ballsLeft)}</b>
          </div>
          <div>
            <small>Run rate / need</small>
            <b>
              {evalResult.crr.toFixed(2)}
              <span className="slash">/</span>
              {evalResult.rrr.toFixed(2)}
            </b>
          </div>
        </div>

        <section className="live-grid" aria-label="Live chase calculator">
          <div className="live-form">
            <label className="field">
              <span>Chasing team</span>
              <select value={batting} onChange={(e) => setBatting(e.target.value)}>
                {ALL_TEAMS.map((t) => (
                  <option key={t} value={t}>
                    {t} ({teamCode(t)})
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Bowling team</span>
              <select value={bowling} onChange={(e) => setBowling(e.target.value)}>
                {ALL_TEAMS.map((t) => (
                  <option key={t} value={t}>
                    {t} ({teamCode(t)})
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>City</span>
              <select value={city} onChange={(e) => setCity(e.target.value)}>
                {ALL_CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Target</span>
              <input
                type="number"
                min={1}
                max={350}
                value={target}
                onChange={(e) => setTarget(Number(e.target.value) || 0)}
              />
            </label>
            <label className="field">
              <span>Current score</span>
              <input
                type="number"
                min={0}
                max={350}
                value={score}
                onChange={(e) => setScore(Number(e.target.value) || 0)}
              />
            </label>
            <label className="field">
              <span>Wickets fallen</span>
              <input
                type="number"
                min={0}
                max={10}
                value={wickets}
                onChange={(e) => setWickets(Math.min(10, Math.max(0, Number(e.target.value) || 0)))}
              />
            </label>
            <label className="field">
              <span>Overs bowled (e.g. 10.3)</span>
              <input
                type="text"
                inputMode="decimal"
                value={oversInput}
                onChange={(e) => setOversInput(e.target.value)}
              />
            </label>
          </div>

          <div className="card live-output" aria-live="polite">
            <div className="k">
              <span>Model estimate</span>
              <span>{evalResult.status.replace("_", " ")}</span>
            </div>
            <div className="live-pct tnum">
              {evalResult.percent}
              <small>%</small>
            </div>
            <p>
              {evalResult.status === "chased"
                ? `${bat} have already reached the target.`
                : evalResult.status === "fell_short"
                  ? `${bat} are out of balls or wickets.`
                  : evalResult.status === "invalid"
                    ? "Enter a positive target and valid score."
                    : `${bat} chance to chase ${target} against ${bowl}.`}
            </p>
            <div className="live-meter" aria-hidden="true">
              <div className="live-meter-fill" style={{ width: `${evalResult.percent}%` }} />
            </div>
            {evalResult.unseenInputs.length > 0 && (
              <p className="live-warn">
                Not in 2008–2026 training set ({evalResult.unseenInputs.join(", ")}) — treated as neutral
                baseline category.
              </p>
            )}
          </div>
        </section>

        <section className="tbl live-feed" aria-labelledby="live-feed-h">
          <div className="live-feed-hd">
            <div>
              <h2 id="live-feed-h">
                Live IPL Feed{" "}
                <span className="badge">
                  {feed?.source === "byok"
                    ? "Your key (BYOK)"
                    : feed?.source === "site"
                      ? "Site key · cached 3 min"
                      : "CricketData.org · optional"}
                </span>
              </h2>
              <p className="muted small">
                Site key is edge-cached for 3 minutes. Or use your own free key (100 hits/day) stored only in this browser.
              </p>
            </div>
            <div className="live-feed-actions">
              <button
                type="button"
                className={`btn-o ${byokOpen ? "is-open" : ""}`}
                onClick={() => setByokOpen((v) => !v)}
              >
                {byokSaved ? "Manage key" : "Use your own key"}
              </button>
              <button type="button" className="btn-o" onClick={() => fetchLiveFeed()} disabled={feedLoading}>
                {feedLoading ? "Checking…" : "Refresh feed"}
              </button>
            </div>
          </div>

          {byokOpen && (
            <div className="byok-box">
              <label className="field">
                <span>Your CricketData.org API key (saved only in this browser)</span>
                <input
                  type="password"
                  autoComplete="off"
                  placeholder="Paste API key…"
                  value={byokDraft}
                  onChange={(e) => setByokDraft(e.target.value)}
                />
              </label>
              <div className="byok-actions">
                <button type="button" className="btn-y live-load-btn" onClick={saveByokKey}>
                  Save &amp; refresh
                </button>
                {byokSaved && (
                  <button type="button" className="btn-o live-load-btn" onClick={clearByokKey}>
                    Clear key
                  </button>
                )}
              </div>
              <p className="muted small">
                Free key at{" "}
                <a href="https://cricketdata.org/" target="_blank" rel="noreferrer">
                  cricketdata.org
                </a>{" "}
                (100 hits/day). Sent as a request header to <code>/api/live</code> and never cached on the shared CDN or logged.
              </p>
            </div>
          )}

          {!feed && <p className="muted small">Checking live feed status…</p>}
          {feed && !feed.configured && (
            <p className="live-note">
              {feed.note ??
                "No CRICKETDATA_API_KEY configured. Manual Live Check above works with zero API keys."}
            </p>
          )}
          {feed?.error && <p className="live-error">{feed.error}</p>}
          {feed?.configured && !feed.error && feed.matches.length === 0 && (
            <p className="muted small">No live T20/IPL matches returned right now.</p>
          )}
          {feed?.configured && feed.matches.length > 0 && (
            <ul className="live-matches">
              {feed.matches.map((m) => (
                <li key={m.id} className="live-match">
                  <div>
                    <b>{m.name}</b>
                    <div className="muted small">
                      {m.status} {m.venue ? `· ${m.venue}` : ""}
                    </div>
                  </div>
                  <div className="live-match-right">
                    {m.score.map((s) => (
                      <span key={s.inning} className="mono small">
                        {s.runs}/{s.wickets} ({s.overs} ov)
                      </span>
                    ))}
                    {m.score.length >= 2 && (
                      <button type="button" className="btn-y live-load-btn" onClick={() => applyLiveMatch(m)}>
                        Load chase
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
