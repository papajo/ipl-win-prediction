"use client";

import { useState } from "react";
import { getCoachInsight, winRateText, type CoachPlayer } from "@/lib/coach";
import { scenarioId, type Scenario } from "@/lib/scenarios";

function ballClass(b: string): string {
  if (b === "W") return "ball-pill w";
  if (b === "6") return "ball-pill six";
  if (b === "4") return "ball-pill four";
  if (b.startsWith("Wd") || b.startsWith("Nb")) return "ball-pill extra";
  if (b === "0") return "ball-pill dot";
  return "ball-pill";
}

function PlayerCard({ p }: { p: CoachPlayer }) {
  const roleLabel = p.role === "batting" ? "At crease" : p.role === "bowling" ? "Bowling" : "Out";
  const sr =
    p.role !== "bowling" && p.now.balls > 0
      ? ((p.now.runs / p.now.balls) * 100).toFixed(0)
      : null;

  return (
    <div className="coach-player">
      <div className="coach-player-hd">
        <div>
          <div className="coach-player-name">{p.name}</div>
          {p.style && <div className="coach-player-style">{p.style}</div>}
        </div>
        <span className={`coach-role ${p.role}`}>{roleLabel}</span>
      </div>

      {p.role === "bowling" ? (
        <div className="coach-stats-grid">
          <div>
            <small>Today so far</small>
            <b className="mono">
              {p.now.wickets}/{p.now.runs} <span>({p.now.overs})</span>
            </b>
          </div>
          <div>
            <small>Prior IPL career</small>
            {p.prior ? (
              <b className="mono">
                {p.prior.wickets} wkts <span>· econ {p.prior.econ.toFixed(2)}</span>
              </b>
            ) : (
              <b className="muted small">Debut / no prior data</b>
            )}
          </div>
        </div>
      ) : (
        <div className="coach-stats-grid">
          <div>
            <small>{p.role === "out" ? `Out (${p.now.out ?? "out"})` : "Today so far"}</small>
            <b className="mono">
              {p.now.runs} ({p.now.balls})
              {sr ? <span> · SR {sr}</span> : null}
            </b>
            <div className="coach-sub muted small">
              {p.now.fours} fours · {p.now.sixes} sixes
            </div>
          </div>
          <div>
            <small>Prior IPL career</small>
            {p.prior ? (
              <>
                <b className="mono">
                  {p.prior.runs} runs <span>· SR {p.prior.sr.toFixed(1)}</span>
                </b>
                <div className="coach-sub muted small">{p.prior.innings} prior innings</div>
              </>
            ) : (
              <b className="muted small">Debut / no prior data</b>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function CoachPanel({
  scenario,
  bat,
  bowl,
}: {
  scenario: Scenario;
  bat: string;
  bowl: string;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"match" | "players">("match");
  const [pIdx, setPIdx] = useState(0);

  const insight = getCoachInsight(scenarioId(scenario));
  if (!insight) return null;

  const maxRuns = Math.max(scenario.rrr, ...insight.overs.map(([r]) => r), 1);
  const activePlayer = insight.players[Math.min(pIdx, insight.players.length - 1)];

  return (
    <div className="coach-wrap">
      <button
        type="button"
        className={`btn-o coach-toggle ${open ? "is-open" : ""}`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? "Hide Coach" : "Ask Coach · past data"}
      </button>

      {open && (
        <section className="coach-drawer" aria-label="Coach past data">
          <div className="coach-tabs" role="tablist" aria-label="Coach views">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "match"}
              className={`coach-tab ${tab === "match" ? "active" : ""}`}
              onClick={() => setTab("match")}
            >
              Match
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "players"}
              className={`coach-tab ${tab === "players" ? "active" : ""}`}
              onClick={() => setTab("players")}
            >
              Players ({insight.players.length})
            </button>
          </div>

          {tab === "match" ? (
            <div className="coach-match">
              <div className="coach-chart">
                <div className="coach-chart-hd">
                  <span>Runs per over (so far)</span>
                  <span className="mono">need {scenario.rrr.toFixed(1)} / ov</span>
                </div>
                <div className="coach-bars">
                  <div
                    className="coach-rrr-line"
                    style={{ bottom: `${Math.min(92, (scenario.rrr / maxRuns) * 100)}%` }}
                    aria-hidden="true"
                  />
                  {insight.overs.map(([runs, wkts], i) => (
                    <div
                      key={i}
                      className="coach-bar-col"
                      title={`Over ${i + 1}: ${runs} runs${wkts ? `, ${wkts} wkt` : ""}`}
                    >
                      <div
                        className="coach-bar-fill"
                        style={{ height: `${Math.max(4, (runs / maxRuns) * 100)}%` }}
                      >
                        {wkts > 0 && <span className="coach-wkt-dot" aria-label={`${wkts} wicket`} />}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="coach-chart-ft">
                  <span>Over 1</span>
                  <span>● = wicket</span>
                  <span>Over {insight.overs.length}</span>
                </div>
              </div>

              <div className="coach-last12">
                <small>Last {insight.last12.length} deliveries</small>
                <div className="ball-pills">
                  {insight.last12.map((b, i) => (
                    <span key={i} className={ballClass(b)}>
                      {b}
                    </span>
                  ))}
                </div>
              </div>

              <div className="coach-baselines">
                <div>
                  <small>{scenario.city} chases (prior)</small>
                  <b className="mono">{winRateText(insight.venue)}</b>
                </div>
                <div>
                  <small>
                    {bat} chasing vs {bowl} (prior)
                  </small>
                  <b className="mono">{winRateText(insight.h2h)}</b>
                </div>
              </div>
            </div>
          ) : (
            <div className="coach-players">
              <PlayerCard p={activePlayer} />
              <div className="coach-pager">
                <button
                  type="button"
                  className="btn-o coach-page-btn"
                  disabled={pIdx === 0}
                  onClick={() => setPIdx((i) => Math.max(0, i - 1))}
                >
                  ← Prev
                </button>
                <span className="mono small">
                  {pIdx + 1} / {insight.players.length}
                </span>
                <button
                  type="button"
                  className="btn-o coach-page-btn"
                  disabled={pIdx >= insight.players.length - 1}
                  onClick={() => setPIdx((i) => Math.min(insight.players.length - 1, i + 1))}
                >
                  Next →
                </button>
              </div>
            </div>
          )}

          <p className="coach-foot">
            Spoiler-free: only balls already bowled &amp; matches played before {scenario.date}.
          </p>
        </section>
      )}
    </div>
  );
}
