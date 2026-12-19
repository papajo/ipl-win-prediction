"use client";

import { useMemo, useState } from "react";
import type { ChaseResult } from "@/lib/game";
import { explainPrediction } from "@/lib/predict";
import type { Scenario } from "@/lib/scenarios";

export default function RevealExplain({
  scenario,
  result,
  bat,
  bowl,
}: {
  scenario: Scenario;
  result: ChaseResult;
  bat: string;
  bowl: string;
}) {
  const gap = Math.abs(result.guess - result.model);
  const closeCall = gap <= 10;
  const [open, setOpen] = useState(closeCall || result.outcome === "model");

  const factors = useMemo(() => explainPrediction(scenario).slice(0, 5), [scenario]);
  const maxImpact = Math.max(...factors.map((f) => Math.abs(f.impact)), 0.1);

  const modelLeanBat = result.model >= 50;
  const youLeanBat = result.guess >= 50;
  const sameSide = modelLeanBat === youLeanBat;

  const topMatching = factors.filter((f) => (modelLeanBat ? f.impact > 0 : f.impact < 0)).slice(0, 2);
  const topNames = topMatching.map((f) => f.label).join(" and ");

  let summary = "";
  if (result.outcome === "tie") {
    summary = `Dead even (${gap.toFixed(1)} pts apart). Both read the chase the same way.`;
  } else if (closeCall && sameSide) {
    summary = `Close call (${Math.round(gap)} pts apart). Both backed ${modelLeanBat ? bat : bowl}${topNames ? ` — the model pushed harder on ${topNames}` : ""}.`;
  } else if (result.outcome === "model") {
    summary = `The model edged you by ${Math.round(result.youError - result.modelError)} pts${topNames ? `, leaning on ${topNames}` : ""}.`;
  } else {
    summary = `You out-read the model by ${Math.round(result.modelError - result.youError)} pts${topNames ? ` — it relied most on ${topNames}` : ""}.`;
  }

  return (
    <div className="explain-wrap">
      <button
        type="button"
        className={`btn-o explain-toggle ${open ? "is-open" : ""}`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? "Hide breakdown" : "Why the model said " + Math.round(result.model) + "%"}
        {closeCall && !open ? " · close call" : ""}
      </button>

      {open && (
        <section className="explain-card" aria-label="What drove the model's estimate">
          <div className="explain-hd">
            <span className="explain-k">What drove the model ({Math.round(result.model)}%)</span>
            {closeCall && <span className="explain-badge">Close call · {Math.round(gap)} pts apart</span>}
          </div>
          <p className="explain-summary">{summary}</p>
          <ul className="explain-list">
            {factors.map((f) => {
              const favorsBat = f.impact >= 0;
              const pct = Math.max(6, Math.round((Math.abs(f.impact) / maxImpact) * 100));
              return (
                <li key={f.key} className="explain-row">
                  <span className="explain-label">{f.label}</span>
                  <div className="explain-track" aria-hidden="true">
                    <div
                      className={`explain-bar ${favorsBat ? "pos" : "neg"}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className={`explain-dir mono ${favorsBat ? "pos" : "neg"}`}>
                    {favorsBat ? `+ ${bat}` : `− ${bowl}`}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="explain-foot">
            Exact log-odds contributions from the 2008–2026 logistic regression model. Green pushes toward{" "}
            {bat} winning; red pushes toward {bowl} holding on.
          </p>
        </section>
      )}
    </div>
  );
}
