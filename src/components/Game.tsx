"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useRef, useState } from "react";
import { browser } from "react-dom";
import {
  pickRound,
  ROUND_LENGTH,
  scoreChase,
  tally,
  type ChaseResult,
  type Outcome,
} from "@/lib/game";
import { MODEL, winProbability } from "@/lib/predict";
import { SCENARIOS, scenarioId, type Scenario } from "@/lib/scenarios";
import { createLocalStore, type RoundRecord, type ScoreStore } from "@/lib/score-store";
import { teamCode } from "@/lib/teams";
import CoachPanel from "./CoachPanel";
import EndScreen from "./EndScreen";
import HowTo from "./HowTo";
import RevealExplain from "./RevealExplain";
import Standings from "./Standings";

type Phase = "guess" | "reveal" | "done";

export interface Stats {
  history: RoundRecord[];
  best: number | null;
  streak: number;
}

// The UI reads and writes scores only through the ScoreStore interface.
const store: ScoreStore = createLocalStore();

/** Matches the CSS reveal timeline (see .reveal-* animation delays in globals.css). */
const REVEAL_MS = 1900;

const ACCURACY = `${(Math.round(MODEL.metrics.accuracy * 1000) / 10).toFixed(1)}%`;

export default function Game() {
  // Each round is a random deck and scores live in this browser, so skip the server render.
  use(browser("Each round is a random deck of chases, and scores are saved in this browser."));

  const [deck, setDeck] = useState<Scenario[]>(() => pickRound(SCENARIOS));
  const [index, setIndex] = useState(0);
  const [guess, setGuess] = useState(50);
  const [phase, setPhase] = useState<Phase>("guess");
  const [results, setResults] = useState<ChaseResult[]>([]);
  const [stats, setStats] = useState<Stats>({ history: [], best: null, streak: 0 });

  const sliderRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  const refreshStats = useCallback(async () => {
    const [history, best, streak] = await Promise.all([
      store.getHistory(),
      store.getBest(),
      store.getStreak(),
    ]);
    setStats({ history, best, streak });
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([store.getHistory(), store.getBest(), store.getStreak()]).then(
      ([history, best, streak]) => {
        if (active) setStats({ history, best, streak });
      },
    );
    return () => {
      active = false;
    };
  }, []);

  // Keyboard flow: slider on a new chase, "Next chase" once the reveal has played.
  useEffect(() => {
    if (phase === "guess" && index > 0) sliderRef.current?.focus();
    if (phase !== "reveal") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = window.setTimeout(() => nextRef.current?.focus({ preventScroll: true }), reduced ? 0 : REVEAL_MS);
    return () => window.clearTimeout(t);
  }, [phase, index]);

  const chase = deck[index];
  const result = phase === "reveal" ? results[index] : undefined;
  const scoreNow = tally(results);

  async function lockIn() {
    const modelPct = winProbability(chase) * 100;
    const r = scoreChase(scenarioId(chase), guess, modelPct, chase.result);
    const next = [...results, r];
    setResults(next);
    setPhase("reveal");
    if (next.length === deck.length) {
      const t = tally(next);
      await store.saveRound({
        id: crypto.randomUUID(),
        playedAt: new Date().toISOString(),
        you: t.you,
        model: t.model,
        ties: t.ties,
        outcomes: next.map((x) => x.outcome),
        youAvgError: t.youAvgError,
        modelAvgError: t.modelAvgError,
        scenarioIds: next.map((x) => x.scenarioId),
      });
      await refreshStats();
    }
  }

  function nextChase() {
    if (results.length >= deck.length) {
      setPhase("done");
      window.scrollTo({ top: 0 });
      return;
    }
    setIndex(index + 1);
    setGuess(50);
    setPhase("guess");
  }

  function playAgain() {
    setDeck(pickRound(SCENARIOS));
    setIndex(0);
    setResults([]);
    setGuess(50);
    setPhase("guess");
    window.scrollTo({ top: 0 });
  }

  const bat = teamCode(chase.batting_team);
  const bowl = teamCode(chase.bowling_team);

  return (
    <div className="wrap" data-phase={phase}>
      <header className="hd">
        <div className="wm">
          <b>beat</b> the model
        </div>
        <nav className="nav" aria-label="Sections">
          <Link href="/live">Live Check</Link>
          <a href="#how">How to play</a>
          <a href="#standings">
            Leaderboard<span className="soon">soon</span>
          </a>
          <a href="#standings">Your stats</a>
        </nav>
        <span className="hd-score mono" aria-hidden="true">
          {scoreNow.you}–{scoreNow.model}
        </span>
      </header>

      {phase === "done" ? (
        <EndScreen results={results} stats={stats} accuracy={ACCURACY} onPlayAgain={playAgain} />
      ) : (
        <main>
          <div className="top">
            <div className="top-q">
              <div className="eb">
                Ball {index + 1} of {ROUND_LENGTH} · IPL {chase.season} · {chase.city}
                {phase === "reveal" ? " · reveal" : ""}
              </div>
              <h1 className="hl">
                Can {bat} chase {chase.target} against {bowl}?
              </h1>
            </div>
            <RoundBar results={results} current={index} phase={phase} stats={stats} />
          </div>

          <ChaseStrip s={chase} bat={bat} bowl={bowl} />

          <section className={`play ${phase}`} key={`${index}-${phase}`} aria-label="Your guess">
            <div className={`nums ${result ? "two" : ""}`}>
              <div>
                <div className="n tnum" aria-hidden={!result}>
                  {guess}
                  <small>%</small>
                </div>
                <div className="nl">
                  {result ? (
                    <>
                      <b>You</b> · locked in
                    </>
                  ) : (
                    <>
                      your call: <b>{guess >= 50 ? `${bat} chase it` : `${bowl} hold on`}</b>
                    </>
                  )}
                </div>
              </div>
              {result && (
                <div className="reveal-model">
                  <div className="n o tnum">
                    {Math.round(result.model)}
                    <small>%</small>
                  </div>
                  <div className="nl">
                    <b>Model</b> · {ACCURACY} accurate on held-out matches
                  </div>
                </div>
              )}
            </div>

            <div className="side">
              {result ? (
                <RevealCard
                  r={result}
                  s={chase}
                  bat={bat}
                  before={tally(results.slice(0, -1))}
                  after={scoreNow}
                  ball={index + 1}
                  last={results.length >= deck.length}
                  nextRef={nextRef}
                  onNext={nextChase}
                />
              ) : (
                <div className="lockbox">
                  <button type="button" className="btn-y" onClick={lockIn}>
                    Lock in {guess}%
                  </button>
                  <p className="fine">
                    Slide the bar: right means {bat} get there, left means {bowl} hold on.
                  </p>
                </div>
              )}
            </div>

            <Bar
              guess={guess}
              setGuess={setGuess}
              result={result}
              bat={bat}
              bowl={bowl}
              sliderRef={sliderRef}
            />
          </section>

          {phase === "guess" && <CoachPanel key={scenarioId(chase)} scenario={chase} bat={bat} bowl={bowl} />}
          {phase === "reveal" && result && (
            <RevealExplain key={`ex-${scenarioId(chase)}`} scenario={chase} result={result} bat={bat} bowl={bowl} />
          )}

          <RoundMetaPhone stats={stats} />
        </main>
      )}

      <Standings stats={stats} />
      <HowTo />
    </div>
  );
}

function RoundBar({
  results,
  current,
  phase,
  stats,
}: {
  results: ChaseResult[];
  current: number;
  phase: Phase;
  stats: Stats;
}) {
  const cls = (o: Outcome) => (o === "you" ? "y" : o === "model" ? "m" : "t");
  return (
    <div className="roundbar">
      <ol className="balls" aria-label="This round">
        {Array.from({ length: ROUND_LENGTH }, (_, i) => {
          const r = results[i];
          const now = !r && i === current && phase === "guess";
          const label = r
            ? `Chase ${i + 1}: ${r.outcome === "you" ? "your point" : r.outcome === "model" ? "model's point" : "tie"}`
            : now
              ? `Chase ${i + 1}: now`
              : `Chase ${i + 1}: to play`;
          return (
            <li key={i} className={`bt ${r ? cls(r.outcome) : now ? "now" : ""}`} aria-label={label}>
              {i + 1}
            </li>
          );
        })}
      </ol>
      <div className="bl">
        <span>
          <b>yellow</b> = your point · <b>black</b> = model&apos;s
        </span>
        <span className="bl-stats">
          Streak <b className="mono">{stats.streak}</b> · Best{" "}
          <b className="mono">{stats.best === null ? "–" : `${stats.best}/10`}</b>
        </span>
      </div>
    </div>
  );
}

function RoundMetaPhone({ stats }: { stats: Stats }) {
  return (
    <div className="meta-phone">
      <span>
        Streak <b className="mono">{stats.streak}</b>
      </span>
      <span>
        Best <b className="mono">{stats.best === null ? "–" : `${stats.best}/10`}</b>
      </span>
      <span>
        <Link href="/live" className="live-phone-link">
          Live Check →
        </Link>
      </span>
    </div>
  );
}

function ChaseStrip({ s, bat, bowl }: { s: Scenario; bat: string; bowl: string }) {
  return (
    <div className="strip" title={`${s.venue}, ${s.date}`}>
      <div className="strip-score">
        <small>{s.city} · 2nd innings</small>
        <span className="tc">{bat}</span>{" "}
        <b>
          {s.score}/{s.wickets_fallen}
        </b>{" "}
        <span className="ov">{s.overs} ov · v</span> <span className="tc">{bowl}</span>
      </div>
      <div>
        <small>Target</small>
        <b>{s.target}</b>
      </div>
      <div>
        <small>Runs left</small>
        <b>{s.runs_left}</b>
      </div>
      <div>
        <small>Balls left</small>
        <b>{s.balls_left}</b>
      </div>
      <div>
        <small>Run rate / need</small>
        <b>
          {s.crr.toFixed(2)}
          <span className="slash">/</span>
          {s.rrr.toFixed(2)}
        </b>
      </div>
    </div>
  );
}

function Bar({
  guess,
  setGuess,
  result,
  bat,
  bowl,
  sliderRef,
}: {
  guess: number;
  setGuess: (n: number) => void;
  result?: ChaseResult;
  bat: string;
  bowl: string;
  sliderRef: React.RefObject<HTMLInputElement | null>;
}) {
  const modelPos = result ? result.model : 0;
  const close = result ? Math.abs(result.guess - result.model) < 9 : false;
  const stampNear = result
    ? result.truth === 100
      ? Math.max(result.guess, result.model) > 78
      : Math.min(result.guess, result.model) < 22
    : false;
  return (
    <div className="bar" style={{ "--p": guess } as React.CSSProperties}>
      <div className="scale">
        {result && (
          <>
            <div className={`mk mk-model reveal-mk2 ${close ? "raised" : ""}`} style={{ left: `${modelPos}%` }}>
              Model<b>{Math.round(result.model)}%</b>▼
            </div>
            <div className="mk mk-you reveal-mk1" style={{ left: `${result.guess}%` }}>
              You<b>{result.guess}%</b>▼
            </div>
            <div
              className={`stamp reveal-stamp ${result.truth === 100 ? "win" : "loss"} ${stampNear ? "raised" : ""}`}
              aria-hidden="true"
            >
              {result.truth === 100 ? "Chased it ✓" : "Fell short ✗"}
            </div>
          </>
        )}
        <div className="track" />
        <div className={`fill ${result ? "locked" : ""}`} />
        {result && <div className="tick reveal-mk2" style={{ left: `${modelPos}%` }} />}
        {!result && (
          <input
            ref={sliderRef}
            className="slider"
            type="range"
            min={0}
            max={100}
            step={1}
            value={guess}
            onChange={(e) => setGuess(Number(e.target.value))}
            aria-label={`Your guess: chance that ${bat} chase it`}
            aria-valuetext={`${guess}% ${bat} chase it`}
          />
        )}
      </div>
      <div className="ends">
        <span>
          ◀ <b>{bowl}</b> hold on (0%)
        </span>
        <span>
          (100%) <b>{bat}</b> chase it ▶
        </span>
      </div>
    </div>
  );
}

function fmtErr(a: number, b: number) {
  const ra = Math.round(a);
  const rb = Math.round(b);
  return ra === rb && Math.abs(a - b) > 0 ? [a.toFixed(1), b.toFixed(1)] : [String(ra), String(rb)];
}

function Tick({ from, to }: { from: number; to: number }) {
  if (from === to) return <span className="tickn">{to}</span>;
  return (
    <span className="tickn roll" aria-label={String(to)}>
      <span aria-hidden="true">
        <span>{from}</span>
        <span>{to}</span>
      </span>
    </span>
  );
}

function RevealCard({
  r,
  s,
  bat,
  before,
  after,
  ball,
  last,
  nextRef,
  onNext,
}: {
  r: ChaseResult;
  s: Scenario;
  bat: string;
  before: { you: number; model: number };
  after: { you: number; model: number };
  ball: number;
  last: boolean;
  nextRef: React.RefObject<HTMLButtonElement | null>;
  onNext: () => void;
}) {
  const [you, model] = fmtErr(r.youError, r.modelError);
  const title = r.outcome === "you" ? "Point to you" : r.outcome === "model" ? "Point to the model" : "Tie · no point";
  const what = s.result === 1 ? `${bat} chased it.` : `${bat} fell short.`;
  return (
    <div className="card reveal-card">
      <div className="k">
        <span>{title}</span>
        <span>
          ball {ball} / {ROUND_LENGTH}
        </span>
      </div>
      <div className="s tnum">
        <Tick from={before.you} to={after.you} />
        <span className="w">you</span>–<Tick from={before.model} to={after.model} />
        <span className="w">model</span>
      </div>
      <p>
        <b>{what}</b> You were {you} off, the model {model} off.
      </p>
      <p className="sr-only" role="status">
        {what} {title}. You {after.you}, model {after.model}.
      </p>
      <button type="button" className="next reveal-next" ref={nextRef} onClick={onNext}>
        {last ? "See your round →" : "Next chase →"}
      </button>
    </div>
  );
}
