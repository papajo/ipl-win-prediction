import { MODEL } from "@/lib/predict";

const DATA_URL = "https://www.kaggle.com/datasets/maratheabhishek/ipl-dataset-2008-to-2025";

export default function Footer() {
  const m = MODEL.metrics;
  return (
    <footer className="ft wrap">
      <p>
        <b>A learning demo on 2008–2026 IPL data. Not a betting tool.</b>
      </p>
      <p>
        Model: logistic regression, {(Math.round(m.accuracy * 1000) / 10).toFixed(1)}% accurate on held-out matches
        (always backing the chasing side gets {(Math.round(m.baseline * 1000) / 10).toFixed(1)}%) · {m.matches_used} matches
        used · chases here come only from the {m.test_matches} matches it never trained on.
      </p>
      <p>
        Data: <a href={DATA_URL}>Cricsheet-derived IPL matches + ball-by-ball dataset (2008–2026)</a>.
      </p>
    </footer>
  );
}
