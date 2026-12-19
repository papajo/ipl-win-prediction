"use client";

import { useState } from "react";
import { shareText, tally, type ChaseResult, type Outcome } from "@/lib/game";
import type { Stats } from "./Game";

const SQUARE_LABEL: Record<Outcome, string> = { you: "your point", model: "model's point", tie: "tie" };

export default function EndScreen({
  results,
  stats,
  accuracy,
  onPlayAgain,
}: {
  results: ChaseResult[];
  stats: Stats;
  accuracy: string;
  onPlayAgain: () => void;
}) {
  const t = tally(results);
  const [copy, setCopy] = useState<"idle" | "ok" | "fail">("idle");

  const verdict =
    t.you > t.model ? "You beat the model." : t.you < t.model ? "The model takes this one." : "Dead level.";
  const sub =
    t.you > t.model
      ? "You out-read it today."
      : t.you < t.model
        ? "Have another go."
        : "Nothing between you.";

  async function copyResult() {
    const url = window.location.href.split("#")[0];
    try {
      await navigator.clipboard.writeText(shareText(results.map((r) => r.outcome), t, url));
      setCopy("ok");
    } catch {
      setCopy("fail");
    }
  }

  return (
    <main className="end">
      <div className="eb">
        {results.length} of {results.length} chases played
      </div>
      <h1 className="end-score tnum" aria-label={`You ${t.you}, model ${t.model}`}>
        {t.you}–{t.model}
      </h1>
      <h2 className="end-verdict">{verdict}</h2>
      <p className="end-sub">
        Model {accuracy} accurate on held-out matches. {sub}
        <br />
        Average miss: you {Math.round(t.youAvgError)} pts, model {Math.round(t.modelAvgError)} pts
        {t.ties ? ` · ${t.ties} tie${t.ties > 1 ? "s" : ""}` : ""}.
      </p>

      <div className="share">
        <div className="share-hd mono">
          <span>beat the model · IPL</span>
          <span>
            {t.you}–{t.model}
          </span>
        </div>
        <ol className="grid" aria-label="Round grid">
          {results.map((r, i) => (
            <li key={i} className={`sq ${r.outcome}`} aria-label={`Chase ${i + 1}: ${SQUARE_LABEL[r.outcome]}`} />
          ))}
        </ol>
        <div className="legend mono" aria-hidden="true">
          <span>□ you</span>
          <span>■ model</span>
          <span>▨ tie</span>
        </div>
      </div>

      <button type="button" className="btn-y wide" onClick={copyResult}>
        {copy === "ok" ? "Copied ✓" : "Copy result"}
      </button>
      <p className="fine" role="status">
        {copy === "fail" ? "Couldn't reach the clipboard. Try again, or screenshot the grid." : ""}
      </p>
      <button type="button" className="btn-o wide" onClick={onPlayAgain}>
        Play again
      </button>

      <div className="end-stats">
        <div>
          <b>{stats.streak}</b>
          <small>Round streak</small>
        </div>
        <div>
          <b>{stats.best === null ? "–" : `${stats.best}/10`}</b>
          <small>Best</small>
        </div>
        <div>
          <b className="muted">soon</b>
          <small>Leaderboard</small>
        </div>
      </div>
    </main>
  );
}
