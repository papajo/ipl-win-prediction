# IPL Beat the Model

A small standalone web game built on real second-innings chases from 2008–2019 IPL matches. You see a frozen moment mid-chase, slide to guess the chasing team's win %, and lock it in. Then a trained logistic regression model shows its own guess, the match result stamps the bar, and whoever was closer scores.

Each round is **10 random chases** with no repeats. At the end of a round you get a shareable 2×5 result grid (`Copy result`) and a `Play again` button. Your best score, streak, and past rounds are saved in this browser via a `ScoreStore` interface (`src/lib/score-store.ts`, key `ipl-game:v1`) so a shared server-backed leaderboard can be plugged in later without touching the game UI.

> A learning demo on 2008–2019 IPL data. Not a betting tool.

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

- **Manual Live Check (default, zero API keys):** enter any 2nd-innings chase (`batting`, `bowling`, `city`, `target`, `score`, `wickets`, `overs`) to get the model's instant win %. Post-2019 teams (`GT`, `LSG`, `PBKS`, `RCB`) are supported and flagged as unseen baseline categories since the model trained on 2008–2019 data.
- **Optional live feed (`/api/live`):** set `CRICKETDATA_API_KEY` in `.env.local` to pull live T20/IPL matches from [CricketData.org](https://cricketdata.org/). Because the free tier allows **100 hits/day**, responses are cached server-side for **3 minutes**. When no key is set, `/api/live` returns `{ configured: false }` and the manual calculator stays fully usable.

## Regenerating the model & scenarios JSON

The raw CSVs, pickle model, and run-kit zip are kept **outside** this repository. Only the small exported JSON files live in `src/lib/`.

To regenerate them from an unzipped `ipl-win-predictor-run-kit`:

```bash
python3 -m venv /tmp/ipl-venv
/tmp/ipl-venv/bin/pip install -r <kit-dir>/requirements.txt
/tmp/ipl-venv/bin/python scripts/export.py <kit-dir>
```

If the shipped `output/model.pkl` fails to load under your installed `scikit-learn` version, `scripts/export.py` automatically retrains deterministically using the kit's `train.py --no-rf` (`random_state=42`).

Outputs written by `scripts/export.py`:

- `src/lib/model.json` (~4 KB): one-hot categories, scaler mean/scale, logistic regression coefficients, intercept, and evaluation metrics.
- `src/lib/scenarios.json` (~95 KB): 300 chase snapshots (150 chased it / 150 fell short) sampled strictly from the **held-out test matches** (`GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42)` grouped by `match_id`).
- `src/lib/sanity-fixtures.json` (~1 KB): the 4 sanity chases from the kit's `predict_example.py` with Python's probabilities for Vitest parity checks.

The TypeScript predictor (`src/lib/predict.ts`) reproduces the exact sklearn pipeline in pure TypeScript and is verified by Vitest against Python's output within `1e-6` for every scenario and sanity fixture.

## Model metrics (honest numbers)

Evaluated on held-out matches (151 test matches never seen during training):

- **Model:** Logistic Regression (`ColumnTransformer[OneHotEncoder(handle_unknown="ignore"), StandardScaler] -> LogisticRegression`)
- **Accuracy:** **78.9%** (`0.7885`)
- **Log loss:** `0.4735`
- **Baseline** (always predicting the chasing team wins): **52.3%** (`0.5226`)
- **Matches used:** 752 (2008–2019), 83,992 second-innings chase rows (`66,892` train / `17,100` test)

Team names are shown as they appeared in each historical season (e.g., `DD` for Delhi Daredevils, `DC` for Delhi Capitals, `DCh` for Deccan Chargers, `KXIP` for Kings XI Punjab, `RPS` for both Rising Pune Supergiant spellings).

*Note on balls/overs counting:* `train.py` counts deliveries with `cumcount()`, so wides and no-balls are included in `balls_bowled`/`overs` to match the trained model's feature engineering verbatim.

## Persistence (`ScoreStore`)

All reads and writes go through the async `ScoreStore` interface in `src/lib/score-store.ts`:

- `saveRound(round)`
- `getHistory()`
- `getBest()` — highest round score out of 10
- `getStreak()` — consecutive most recent rounds where you beat the model (`you > model`)

The current implementation uses `localStorage` under `ipl-game:v1`, is safe during SSR, and recovers cleanly from corrupt JSON.

## Data credit

Public IPL `matches.csv` + `deliveries.csv` (2008–2019, 756 matches):
<https://raw.githubusercontent.com/ashutoshkrris/Data-Analysis-with-Python/master/zerotopandas-course-project-starter/dataset/>
