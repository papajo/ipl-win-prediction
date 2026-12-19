# IPL Beat the Model

A small standalone web game built on real second-innings chases from 2008–2026 IPL matches. You see a frozen moment mid-chase, slide to guess the chasing team's win %, and lock it in. Then a trained logistic regression model shows its own guess, the match result stamps the bar, and whoever was closer scores.

Each round is **10 random chases** with no repeats. At the end of a round you get a shareable 2×5 result grid (`Copy result`) and a `Play again` button. Your best score, streak, and past rounds are saved in this browser via a `ScoreStore` interface (`src/lib/score-store.ts`, key `ipl-game:v1`) so a shared server-backed leaderboard can be plugged in later without touching the game UI.

> A learning demo on 2008–2026 IPL data. Not a betting tool.

No AI or model API calls, no server, and no API keys required.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Next.js development server |
| `npm run build` | Build the production bundle |
| `npm run start` | Run the production build locally |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm test` | Run Vitest unit and parity tests (`vitest run`) |

## Live Check (`/live`)

Want to check a live IPL chase during the season? Open **`/live`**:

- **Manual Live Check (default, zero API keys):** enter any 2nd-innings chase (`batting`, `bowling`, `city`, `target`, `score`, `wickets`, `overs`) to get the model's instant win %. All 14 franchises from 2008–2026 (including `GT`, `LSG`, `PBKS`, `DC`, `RCB`) are trained directly in `model.json`, with legacy names aliased cleanly in `src/lib/predict.ts`.
- **Optional live feed (`/api/live`):** set `CRICKETDATA_API_KEY` in `.env.local` (or Vercel Environment Variables) to pull live T20/IPL matches from [CricketData.org](https://cricketdata.org/). Site-key responses are **edge-cached for 3 minutes** (`s-maxage=180, stale-while-revalidate=60`) to protect the 100 hits/day free tier across all visitors.
- **Bring Your Own Key (BYOK):** visitors can also click **Use your own key** on `/live` to paste their own free CricketData.org key (stored only in `localStorage`, sent via `x-cricketdata-api-key` header, and never cached on the shared CDN or logged).

## Regenerating the model & scenarios JSON

The raw CSVs, pickle model, and run-kit zip are kept **outside** this repository. Only the small exported JSON files live in `src/lib/`.

To regenerate them from the unzipped Kaggle 2008–2026 dataset (`ball_by_ball_data.csv`, `ipl_matches_data.csv`, `teams_data.csv`):

```bash
python3 -m venv /tmp/ipl-venv
/tmp/ipl-venv/bin/pip install pandas numpy scikit-learn
/tmp/ipl-venv/bin/python scripts/export_2026.py <dataset-dir>
```

(`scripts/export.py` is kept alongside it for regenerating from the original 2008–2019 run kit.)

Outputs written by `scripts/export_2026.py`:

- `src/lib/model.json` (~4.4 KB): one-hot categories, scaler mean/scale, logistic regression coefficients, intercept, and evaluation metrics.
- `src/lib/scenarios.json` (~97 KB): 300 chase snapshots (150 chased it / 150 fell short) sampled strictly from the **held-out test matches** (`GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42)` grouped by `match_id`), using **legal deliveries only** (wides and no-balls excluded).
- `src/lib/sanity-fixtures.json` (~1.3 KB): 4 sanity chases (including a modern `GT` vs `LSG` clash) with Python's probabilities for Vitest parity checks.

The TypeScript predictor (`src/lib/predict.ts`) reproduces the exact sklearn pipeline in pure TypeScript and is verified by Vitest against Python's output within `1e-6` for every scenario and sanity fixture.

## Model metrics (honest numbers)

Evaluated on held-out matches (238 test matches never seen during training):

| Metric | Old (2008–2019) | Current (2008–2026) |
| --- | --- | --- |
| **Matches used** | 752 | **1,187** (decisive matches) |
| **Held-out test matches** | 151 | **238** |
| **Accuracy** | 78.9% (`0.7885`) | **80.1%** (`0.8007`) |
| **Log loss** | `0.4735` | **`0.4298`** |
| **Baseline** (always chase) | 52.3% (`0.5226`) | **55.3%** (`0.5527`) |
| **Ball counting** | All deliveries (`cumcount`) | **Legal balls only** |

Renamed franchises share one canonical history (`DD`→`DC`, `KXIP`→`PBKS`, `DCh`→`SRH`, `Royal Challengers Bengaluru`→`Royal Challengers Bangalore`, `Rising Pune Supergiants`→`Rising Pune Supergiant`) so the model has full sample size for each team.

## Persistence (`ScoreStore`)

All reads and writes go through the async `ScoreStore` interface in `src/lib/score-store.ts`:

- `saveRound(round)`
- `getHistory()`
- `getBest()` — highest round score out of 10
- `getStreak()` — consecutive most recent rounds where you beat the model (`you > model`)

The current implementation uses `localStorage` under `ipl-game:v1`, is safe during SSR, and recovers cleanly from corrupt JSON.

## Data credit

- **2008–2026 Cricsheet-derived IPL dataset** (used for the current model and scenarios):
  <https://www.kaggle.com/datasets/maratheabhishek/ipl-dataset-2008-to-2025>
- **Original 2008–2019 run-kit dataset:**
  <https://raw.githubusercontent.com/ashutoshkrris/Data-Analysis-with-Python/master/zerotopandas-course-project-starter/dataset/>
