import { MODEL } from "@/lib/predict";

const DATA_URL =
  "https://raw.githubusercontent.com/ashutoshkrris/Data-Analysis-with-Python/master/zerotopandas-course-project-starter/dataset/";

export default function Footer() {
  const m = MODEL.metrics;
  return (
    <footer className="ft wrap">
      <p>
        <b>A learning demo on 2008–2019 IPL data. Not a betting tool.</b>
      </p>
      <p>
        Model: logistic regression, {(Math.round(m.accuracy * 1000) / 10).toFixed(1)}% accurate on held-out matches
        (always backing the chasing side gets {(m.baseline * 100).toFixed(1)}%) · {m.matches_used} matches
        used · chases here come only from the {m.test_matches} matches it never trained on.
      </p>
      <p>
        Data: <a href={DATA_URL}>public IPL matches + deliveries dataset</a>. Team names as they were then.
      </p>
    </footer>
  );
}
