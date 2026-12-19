import type { Stats } from "./Game";

function Icon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#b3261e" strokeWidth="1.6" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  rounds: "M12 3a9 9 0 100 18 9 9 0 000-18zM5 9c4 2 10 2 14 0M5 15c4-2 10-2 14 0",
  beat: "M4 18l5-6 4 3 7-9",
  best: "M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z",
  streak: "M12 3c1 4 6 6 6 11a6 6 0 01-12 0c0-3 2-4 2-7 2 1 3 3 3 5 1-2 1-6 1-9z",
};

export default function Standings({ stats }: { stats: Stats }) {
  const { history, best, streak } = stats;
  const beat = history.filter((r) => r.you > r.model).length;
  const recent = history.slice(-8).reverse();
  const fmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

  return (
    <section className="tbl" id="standings" aria-labelledby="standings-h">
      <div className="tr h">
        <span>#</span>
        <span id="standings-h">
          Leaderboard <span className="badge">shared leaderboard coming soon</span>
        </span>
        <span>
          <Icon d={ICONS.rounds} />
          Rounds
        </span>
        <span>
          <Icon d={ICONS.beat} />
          Beat model
        </span>
        <span>
          <Icon d={ICONS.best} />
          Best
        </span>
        <span>
          <Icon d={ICONS.streak} />
          Streak
        </span>
      </div>
      <div className="tr">
        <span>–</span>
        <span>
          <b>You</b> <span className="muted small">· saved on this device</span>
        </span>
        <span>{history.length}</span>
        <span>{history.length ? `${Math.round((beat / history.length) * 100)}%` : "–"}</span>
        <span>{best === null ? "–" : `${best}/10`}</span>
        <span>{streak}</span>
      </div>
      {recent.length > 0 && (
        <div className="recent">
          <span className="muted small">Your last rounds:</span>
          <ol>
            {recent.map((r) => (
              <li
                key={r.id}
                className={r.you > r.model ? "won" : ""}
                title={`${fmt.format(new Date(r.playedAt))}: you ${r.you}, model ${r.model}`}
              >
                {r.you}–{r.model}
              </li>
            ))}
          </ol>
        </div>
      )}
      <div className="cut">
        <i />✂ the shared leaderboard arrives later
        <i />
      </div>
      <div aria-hidden="true">
        <div className="tr gh">
          <span>1</span>
          <span>Player one</span>
          <span>40</span>
          <span>71%</span>
          <span>9/10</span>
          <span>12</span>
        </div>
        <div className="tr gh last">
          <span>2</span>
          <span>Player two</span>
          <span>33</span>
          <span>66%</span>
          <span>9/10</span>
          <span>8</span>
        </div>
      </div>
    </section>
  );
}
