"""Generate compact, spoiler-free Coach data for every scenario in src/lib/scenarios.json.

Usage:
    python scripts/export_coach.py <dataset-dir>

Writes:
    src/lib/coach.json  keyed by "<match_id>-<balls_left>"

Strict no-leakage guarantees:
  - In-match stats (runs/over, last 12 balls, batter/bowler figures) use ONLY
    deliveries with legal balls_bowled <= the scenario's snapshot point.
  - Historical stats (venue chase %, head-to-head chase %, player career SR/econ)
    use ONLY matches played strictly BEFORE the scenario's match_date.
  - Never includes match outcome or future deliveries.
"""
import json
import sys
from pathlib import Path

import pandas as pd

REPO = Path(__file__).resolve().parent.parent
LIB = REPO / "src" / "lib"

CITY_FIXES = {"Bangalore": "Bengaluru"}


def fmt_ball(row) -> str:
    if bool(row["is_wicket"]) and str(row["wicket_kind"] or "") != "retired hurt":
        return "W"
    if bool(row["is_wide_ball"]):
        r = int(row["total_runs"])
        return f"Wd{r}" if r > 1 else "Wd"
    if bool(row["is_no_ball"]):
        r = int(row["batter_runs"])
        return f"Nb+{r}" if r > 0 else "Nb"
    return str(int(row["total_runs"]))


def overs_str(legal_balls: int) -> str:
    return f"{legal_balls // 6}.{legal_balls % 6}"


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    dataset_dir = Path(sys.argv[1]).expanduser().resolve()
    if REPO in dataset_dir.parents or dataset_dir == REPO:
        sys.exit("Keep the dataset outside the repo.")

    scenarios = json.loads((LIB / "scenarios.json").read_text())
    target_match_ids = {s["match_id"] for s in scenarios}

    matches = pd.read_csv(dataset_dir / "ipl_matches_data.csv")
    matches["city"] = matches["city"].replace(CITY_FIXES)
    matches = matches[matches["result"] == "win"].copy()
    matches["match_date"] = pd.to_datetime(matches["match_date"])
    matches_by_id = matches.set_index("match_id")

    teams = pd.read_csv(dataset_dir / "teams_data.csv")
    team_map = dict(zip(teams["team_id"], teams["team_name"]))

    players_df = pd.read_csv(dataset_dir / "players-data-updated.csv")
    style_bat = dict(zip(players_df["player_name"], players_df["bat_style"].fillna("")))
    style_bowl = dict(zip(players_df["player_name"], players_df["bowl_style"].fillna("")))

    balls = pd.read_csv(dataset_dir / "ball_by_ball_data.csv", low_memory=False)
    balls = balls[~balls["is_super_over"].astype(bool)].copy()
    balls = balls[balls["match_id"].isin(matches_by_id.index)].copy()
    balls["is_legal"] = ((~balls["is_wide_ball"].astype(bool)) & (~balls["is_no_ball"].astype(bool))).astype(int)
    balls["is_wkt"] = (balls["is_wicket"].astype(bool) & (balls["wicket_kind"].fillna("") != "retired hurt")).astype(int)
    balls["is_wide"] = balls["is_wide_ball"].astype(bool).astype(int)
    balls["is_noball"] = balls["is_no_ball"].astype(bool).astype(int)
    balls["bowl_runs"] = balls["total_runs"] - balls["bye_runs"].fillna(0) - balls["leg_bye_runs"].fillna(0) - balls["penalty_runs"].fillna(0)

    # Pre-aggregate per-match chase outcome for venue & H2H baselines.
    chase_rows = (
        balls[balls["innings"] == 2]
        .groupby("match_id", as_index=False)[["team_batting", "team_bowling"]]
        .first()
        .merge(matches[["match_id", "match_date", "city", "match_winner"]], on="match_id")
    )
    chase_rows["batting_team"] = chase_rows["team_batting"].map(team_map)
    chase_rows["bowling_team"] = chase_rows["team_bowling"].map(team_map)
    chase_rows["won"] = (chase_rows["team_batting"] == chase_rows["match_winner"]).astype(int)

    # Pre-aggregate per-(match_id, player) batting & bowling stats for fast chronological priors.
    bat_match = (
        balls.groupby(["match_id", "batter"], as_index=False)
        .agg(runs=("batter_runs", "sum"), balls=("is_legal", "sum"))
        .merge(matches[["match_id", "match_date"]], on="match_id")
    )
    # Count legal balls faced (exclude wides only; no-balls count as ball faced in general, keep simple: exclude wides).
    bat_balls_legal = balls[balls["is_wide"] == 0].groupby(["match_id", "batter"]).size().rename("balls_faced")
    bat_match = bat_match.set_index(["match_id", "batter"]).drop(columns=["balls"]).join(bat_balls_legal).fillna({"balls_faced": 0}).reset_index()

    bowl_match = (
        balls.groupby(["match_id", "bowler"], as_index=False)
        .agg(runs=("bowl_runs", "sum"), balls=("is_legal", "sum"), wickets=("is_wkt", "sum"))
        .merge(matches[["match_id", "match_date"]], on="match_id")
    )
    # Exclude run outs from bowler's wickets.
    ro = balls[(balls["is_wkt"] == 1) & (balls["wicket_kind"].isin(["run out", "retired hurt", "retired out", "obstructing the field"]))]
    ro_cnt = ro.groupby(["match_id", "bowler"]).size().rename("non_bowl_wkts")
    bowl_match = bowl_match.set_index(["match_id", "bowler"]).join(ro_cnt).fillna({"non_bowl_wkts": 0}).reset_index()
    bowl_match["wickets"] = (bowl_match["wickets"] - bowl_match["non_bowl_wkts"]).clip(lower=0)

    # Filter chase deliveries for just our 300 scenario matches.
    target_chase = balls[(balls["innings"] == 2) & (balls["match_id"].isin(target_match_ids))].copy()
    target_chase = target_chase.sort_values(["match_id", "over_number", "ball_number"])
    target_chase["balls_bowled"] = target_chase.groupby("match_id")["is_legal"].cumsum()
    chase_by_match = {mid: grp for mid, grp in target_chase.groupby("match_id")}

    # Index prior player tables for speed.
    bat_by_player = {p: g for p, g in bat_match.groupby("batter")}
    bowl_by_player = {p: g for p, g in bowl_match.groupby("bowler")}

    def prior_bat(name: str, before_date):
        g = bat_by_player.get(name)
        if g is None:
            return None
        sub = g[g["match_date"] < before_date]
        if sub.empty:
            return None
        r = int(sub["runs"].sum())
        b = int(sub["balls_faced"].sum())
        inn = int(len(sub))
        return {"runs": r, "balls": b, "innings": inn, "sr": round((r / b) * 100, 1) if b > 0 else 0.0}

    def prior_bowl(name: str, before_date):
        g = bowl_by_player.get(name)
        if g is None:
            return None
        sub = g[g["match_date"] < before_date]
        if sub.empty:
            return None
        r = int(sub["runs"].sum())
        b = int(sub["balls"].sum())
        w = int(sub["wickets"].sum())
        return {"wickets": w, "balls": b, "runs": r, "econ": round((r / (b / 6)), 2) if b > 0 else 0.0}

    coach = {}
    for s in scenarios:
        mid = s["match_id"]
        sid = f"{mid}-{s['balls_left']}"
        s_date = pd.to_datetime(s["date"])
        target_bb = 120 - s["balls_left"]

        grp = chase_by_match[mid]
        sub = grp[grp["balls_bowled"] <= target_bb]

        # Runs & wickets per completed over.
        overs_list = []
        if not sub.empty:
            ov_grp = sub.groupby("over_number", sort=True).agg(r=("total_runs", "sum"), w=("is_wkt", "sum"))
            overs_list = [[int(row.r), int(row.w)] for row in ov_grp.itertuples()]

        # Last 12 deliveries (legal + extras).
        last12 = [fmt_ball(row) for _, row in sub.tail(12).iterrows()]

        # Venue and head-to-head chase win rates strictly before this match date.
        prior_all = chase_rows[chase_rows["match_date"] < s_date]
        v_sub = prior_all[prior_all["city"] == s["city"]]
        venue_stat = {"won": int(v_sub["won"].sum()), "total": int(len(v_sub))}

        h_sub = prior_all[
            (prior_all["batting_team"] == s["batting_team"])
            & (prior_all["bowling_team"] == s["bowling_team"])
        ]
        h2h_stat = {"won": int(h_sub["won"].sum()), "total": int(len(h_sub))}

        # Identify current players at the crease and bowler from the last delivery.
        last_row = sub.iloc[-1]
        cur_bat = str(last_row["batter"])
        cur_non = str(last_row["non_striker"])
        cur_bowl = str(last_row["bowler"])

        # In-match batter figures up to this moment.
        dismissed_names = set(sub.loc[sub["is_wkt"] == 1, "player_out"].dropna().astype(str).tolist())
        dismissed_kind = {}
        for _, dr in sub[sub["is_wkt"] == 1].iterrows():
            po = dr["player_out"]
            if pd.notna(po):
                dismissed_kind[str(po)] = str(dr["wicket_kind"] or "out")

        def bat_now(name: str):
            pb = sub[sub["batter"] == name]
            r = int(pb["batter_runs"].sum())
            b = int((pb["is_wide"] == 0).sum())
            f4 = int((pb["batter_runs"] == 4).sum())
            f6 = int((pb["batter_runs"] == 6).sum())
            return {"runs": r, "balls": b, "fours": f4, "sixes": f6, "out": dismissed_kind.get(name)}

        def bowl_now(name: str):
            pb = sub[sub["bowler"] == name]
            r = int(pb["bowl_runs"].sum())
            b = int(pb["is_legal"].sum())
            non_b = int(pb[(pb["is_wkt"] == 1) & (pb["wicket_kind"].isin(["run out", "retired hurt", "retired out", "obstructing the field"]))].shape[0])
            w = max(0, int(pb["is_wkt"].sum()) - non_b)
            return {"overs": overs_str(b), "runs": r, "wickets": w}

        player_cards = []
        seen = set()

        # Active batters (if not just dismissed on the very last ball, keep first).
        for nm in (cur_bat, cur_non):
            if nm in seen or nm in dismissed_names:
                continue
            seen.add(nm)
            player_cards.append({
                "name": nm,
                "role": "batting",
                "style": str(style_bat.get(nm, "")),
                "now": bat_now(nm),
                "prior": prior_bat(nm, s_date),
            })

        # Current bowler.
        seen.add(cur_bowl)
        player_cards.append({
            "name": cur_bowl,
            "role": "bowling",
            "style": str(style_bowl.get(cur_bowl, "")),
            "now": bowl_now(cur_bowl),
            "prior": prior_bowl(cur_bowl, s_date),
        })

        # Up to 3 top dismissed batters in this chase so far.
        out_candidates = [nm for nm in dismissed_names if nm not in seen]
        out_cards = []
        for nm in out_candidates:
            out_cards.append({
                "name": nm,
                "role": "out",
                "style": str(style_bat.get(nm, "")),
                "now": bat_now(nm),
                "prior": prior_bat(nm, s_date),
            })
        out_cards.sort(key=lambda c: -c["now"]["runs"])
        player_cards.extend(out_cards[:3])

        coach[sid] = {
            "overs": overs_list,
            "last12": last12,
            "venue": venue_stat,
            "h2h": h2h_stat,
            "players": player_cards,
        }

    out_path = LIB / "coach.json"
    text = json.dumps(coach, separators=(",", ":"))
    out_path.write_text(text + "\n")
    print(f"wrote {out_path.relative_to(REPO)} ({out_path.stat().st_size / 1024:.1f} KB) for {len(coach)} scenarios")


if __name__ == "__main__":
    main()
