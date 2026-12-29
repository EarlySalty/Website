#!/usr/bin/env python3
"""Single-run export of every number used in the play-frequency blog post.

Writes blog_data.json. All values come from one DuckDB session over the GCS
high-elo dataset (v12b scalars + account sidecar), evaluation window
2026-10-27 .. 2026-12-25 after a 30-day burn-in.
"""
import json
import math
from pathlib import Path

import duckdb

SCRATCH = Path(__file__).resolve().parent
DATA = SCRATCH / "data"
RAW = DATA / "v12b_scalars_raw.parquet"
SIDE = DATA / "account_features_sidecar.parquet"
OUT = SCRATCH / "blog_data.json"
EVAL_START = "2026-10-27 00:00:00+00"
Z = 1.96


def wilson(w, n):
    if not n:
        return [None, None]
    p = w / n
    d = 1 + Z * Z / n
    c = (p + Z * Z / (2 * n)) / d
    h = Z * math.sqrt((p * (1 - p) + Z * Z / (4 * n)) / n) / d
    return [round(100 * (c - h), 2), round(100 * (c + h), 2)]


def rows(con, sql):
    cur = con.execute(sql)
    cols = [c[0] for c in cur.description]
    return [dict(zip(cols, r)) for r in cur.fetchall()]


def wr_rows(con, sql):
    out = []
    for r in rows(con, sql):
        r["wr"] = round(100 * r["wins"] / r["n"], 2)
        r["ci"] = wilson(r["wins"], r["n"])
        for k, v in list(r.items()):
            if isinstance(v, float) and k not in ("wr",):
                r[k] = round(v, 3)
        out.append(r)
    return out


con = duckdb.connect()
con.execute("SET threads TO 8;")

con.execute(f"""
CREATE TEMP TABLE clean AS
WITH d AS (
  SELECT DISTINCT ON (match_id, player_slot)
    match_id, account_id, player_slot, start_time, start_ts, duration_s, hero_id,
    CASE WHEN team='Team0' THEN 0 ELSE 1 END AS team_id,
    CASE WHEN won THEN 1 ELSE 0 END AS won_i,
    CAST(player_rank_initial_display_rank AS INTEGER) AS display_rank,
    CASE WHEN player_rank_initial_display_rank BETWEEN 11 AND 116 AND (player_rank_initial_display_rank % 10) BETWEEN 1 AND 6
         THEN CAST(((player_rank_initial_display_rank // 10) - 1) * 6 + (player_rank_initial_display_rank % 10) AS INTEGER) END AS rank_ord
  FROM read_parquet('{RAW}')
  WHERE match_mode='Ranked' AND game_mode='Normal' AND not_scored=false
    AND winning_team IN ('Team0','Team1') AND team IN ('Team0','Team1') AND duration_s >= 300
),
vm AS (SELECT match_id FROM d GROUP BY 1 HAVING count(*)=12 AND sum(team_id)=6)
SELECT d.*,
  CAST(s.pre_matches_30d AS INTEGER) AS m30,
  CAST(s.pre_matches_total AS INTEGER) AS m_total,
  CAST(s.pre_days_since_first_seen AS DOUBLE) AS tenure_d,
  CAST(s.pre_hero_matches AS INTEGER) AS hero_m,
  CAST(s.pre_hero_share AS DOUBLE) AS hero_share,
  CAST(s.pre_wr_20 AS DOUBLE) AS wr20
FROM d JOIN vm USING (match_id)
LEFT JOIN read_parquet('{SIDE}') s ON s.match_id = d.match_id AND s.player_slot = d.player_slot
""")

con.execute("""
CREATE TEMP TABLE seq AS
WITH a AS (
  SELECT *,
    CAST(start_time AT TIME ZONE 'UTC' AS DATE) AS utc_date,
    LAG(start_ts + duration_s) OVER w AS prev_end,
    LAG(match_id) OVER w AS prev_mid,
    LAG(team_id) OVER w AS prev_team,
    LAG(won_i, 1) OVER w AS w1, LAG(won_i, 2) OVER w AS w2, LAG(won_i, 3) OVER w AS w3,
    COUNT(*) OVER (PARTITION BY account_id ORDER BY start_ts RANGE BETWEEN 2592000 PRECEDING AND 1 PRECEDING) AS l30,
    COUNT(*) OVER (PARTITION BY account_id ORDER BY start_ts RANGE BETWEEN 604800 PRECEDING AND 1 PRECEDING) AS l7
  FROM clean
  WINDOW w AS (PARTITION BY account_id ORDER BY start_ts, match_id)
),
b AS (
  SELECT *,
    CASE WHEN prev_end IS NULL THEN NULL ELSE GREATEST(0, start_ts - prev_end) / 3600.0 END AS gap_h,
    CASE WHEN prev_end IS NULL OR start_ts - prev_end > 14400 THEN 1 ELSE 0 END AS new_sess
  FROM a
),
c AS (SELECT *, SUM(new_sess) OVER (PARTITION BY account_id ORDER BY start_ts, match_id) AS sess FROM b)
SELECT *,
  ROW_NUMBER() OVER (PARTITION BY account_id, sess ORDER BY start_ts, match_id) AS sess_game,
  ROW_NUMBER() OVER (PARTITION BY account_id, utc_date ORDER BY start_ts, match_id) AS day_game,
  COUNT(*) OVER (PARTITION BY account_id, utc_date) AS day_total
FROM c
""")

con.execute("""
CREATE TEMP TABLE days30 AS
WITH da AS (SELECT DISTINCT account_id, utc_date FROM seq)
SELECT account_id, utc_date,
  COUNT(*) OVER (PARTITION BY account_id ORDER BY utc_date
                 RANGE BETWEEN INTERVAL 30 DAYS PRECEDING AND INTERVAL 1 DAY PRECEDING) AS active_days
FROM da
""")

con.execute("""
CREATE TEMP TABLE mates AS
SELECT a.match_id, a.player_slot, COUNT(b.account_id) AS ret_mates
FROM seq a JOIN seq b
  ON a.match_id = b.match_id AND a.team_id = b.team_id AND a.account_id <> b.account_id
 AND a.prev_mid IS NOT NULL AND a.prev_mid = b.prev_mid AND a.prev_team = b.prev_team
GROUP BY 1, 2
""")

con.execute(f"""
CREATE TEMP TABLE ev AS
SELECT s.*, COALESCE(d.active_days, 0) AS active_days, COALESCE(m.ret_mates, 0) AS ret_mates,
  CASE WHEN s.tenure_d >= 30 THEN 1 ELSE 0 END AS veteran
FROM seq s
LEFT JOIN days30 d ON s.account_id = d.account_id AND s.utc_date = d.utc_date
LEFT JOIN mates m ON s.match_id = m.match_id AND s.player_slot = m.player_slot
WHERE s.start_time >= TIMESTAMP '{EVAL_START}'
""")

out = {}

f = rows(con, """
SELECT
  (SELECT count(DISTINCT match_id) FROM clean) AS matches_all,
  (SELECT count(DISTINCT account_id) FROM clean) AS accounts_all,
  count(DISTINCT match_id) AS matches_eval,
  count(*) AS player_matches_eval,
  count(DISTINCT account_id) AS accounts_eval,
  count(*) FILTER (WHERE veteran = 1) AS player_matches_veteran,
  count(DISTINCT account_id) FILTER (WHERE veteran = 1) AS accounts_veteran,
  count(*) FILTER (WHERE m30 IS NULL) AS no_sidecar,
  avg(CASE WHEN team_id = 0 THEN won_i END) AS team0_wr,
  strftime(min(start_time AT TIME ZONE 'UTC'), '%Y-%m-%d') AS first_day,
  strftime(max(start_time AT TIME ZONE 'UTC'), '%Y-%m-%d') AS last_day
FROM ev
""")[0]
f["team0_wr"] = round(100 * f["team0_wr"], 2)
out["fakten"] = f

BUCKET = """
CASE
  WHEN m30 BETWEEN 1 AND 6 THEN 1
  WHEN m30 BETWEEN 7 AND 15 THEN 2
  WHEN m30 BETWEEN 16 AND 24 THEN 3
  WHEN m30 BETWEEN 25 AND 35 THEN 4
  WHEN m30 BETWEEN 36 AND 60 THEN 5
  WHEN m30 BETWEEN 61 AND 120 THEN 6
  WHEN m30 BETWEEN 121 AND 210 THEN 7
  WHEN m30 >= 211 THEN 8
END
"""
for key, cond in [("frequenz_veteranen", "veteran = 1"), ("frequenz_ascendant", "veteran = 1 AND display_rank >= 101")]:
    out[key] = wr_rows(con, f"""
      SELECT {BUCKET} AS stufe, count(*) AS n, count(DISTINCT account_id) AS accounts, sum(won_i) AS wins,
             avg(wr20) * 100 AS wr20, avg(rank_ord) AS rang
      FROM ev WHERE {cond} AND m30 >= 1 GROUP BY 1 ORDER BY 1
    """)

out["routine"] = wr_rows(con, """
  SELECT CASE WHEN active_days >= 18 THEN 1 WHEN active_days >= 12 THEN 2 WHEN active_days >= 7 THEN 3 ELSE 4 END AS stufe,
         count(*) AS n, count(DISTINCT account_id) AS accounts, sum(won_i) AS wins,
         avg(l30) AS spiele30, avg(active_days) AS tage
  FROM ev WHERE veteran = 1 AND l30 BETWEEN 20 AND 40 GROUP BY 1 ORDER BY 1
""")

# naive "days with exactly one game" vs first game on longer days (UTC days)
out["ein_spiel_tage"] = wr_rows(con, """
  SELECT CASE WHEN day_total = 1 THEN 1 ELSE 2 END AS stufe, count(*) AS n, sum(won_i) AS wins
  FROM ev WHERE day_game = 1 GROUP BY 1 ORDER BY 1
""")
out["stopp_nach_spiel1"] = [
    {"gewonnen": r[0], "n": r[1], "stopp": round(100 * r[2], 2)}
    for r in con.execute("""
      SELECT won_i, count(*), avg(CASE WHEN day_total = 1 THEN 1.0 ELSE 0.0 END)
      FROM ev WHERE day_game = 1 GROUP BY 1 ORDER BY 1
    """).fetchall()
]

# within-player (account-demeaned), accounts with >= 20 eval matches
con.execute("""
CREATE TEMP TABLE fe AS
WITH pm AS (SELECT account_id, avg(won_i) AS p FROM ev GROUP BY 1 HAVING count(*) >= 20)
SELECT ev.*, ev.won_i - pm.p AS dw FROM ev JOIN pm USING (account_id)
""")
fe_info = con.execute("SELECT count(*), count(DISTINCT account_id) FROM fe").fetchone()
out["fakten"]["fe_rows"] = fe_info[0]
out["fakten"]["fe_accounts"] = fe_info[1]


def fe(expr, where="TRUE"):
    res = []
    for r in con.execute(f"""
        SELECT {expr} AS stufe, count(*), avg(dw) * 100, stddev_samp(dw) / sqrt(count(*)) * 100
        FROM fe WHERE {where} GROUP BY 1 ORDER BY 1
    """).fetchall():
        res.append({"stufe": r[0], "n": r[1], "delta": round(r[2], 2), "ci": [round(r[2] - Z * r[3], 2), round(r[2] + Z * r[3], 2)]})
    return res


out["fe_woche"] = fe("""CASE WHEN l7 = 0 THEN 0 WHEN l7 <= 3 THEN 1 WHEN l7 <= 8 THEN 2 WHEN l7 <= 16 THEN 3
                          WHEN l7 <= 30 THEN 4 WHEN l7 <= 50 THEN 5 ELSE 6 END""")
out["fe_session"] = fe("""CASE WHEN sess_game <= 5 THEN sess_game WHEN sess_game <= 7 THEN 6
                            WHEN sess_game <= 10 THEN 7 ELSE 8 END""")
out["fe_pause"] = fe("""CASE WHEN gap_h < 0.5 THEN 0 WHEN gap_h < 2 THEN 1 WHEN gap_h < 12 THEN 2 WHEN gap_h < 24 THEN 3
                          WHEN gap_h < 72 THEN 4 WHEN gap_h < 168 THEN 5 WHEN gap_h < 336 THEN 6 ELSE 7 END""", "gap_h IS NOT NULL")
out["fe_held"] = fe("""CASE WHEN hero_m = 0 THEN 0 WHEN hero_m <= 4 THEN 1 WHEN hero_m <= 14 THEN 2 WHEN hero_m <= 39 THEN 3
                         WHEN hero_m <= 99 THEN 4 ELSE 5 END""", "hero_m IS NOT NULL")

# tilt: same session (gap <= 4h), baseline = same player's win rate on OTHER days
out["tilt"] = []
for r in con.execute("""
WITH ds AS (SELECT account_id, utc_date, count(*) AS n, sum(won_i) AS w FROM ev GROUP BY 1, 2),
tot AS (SELECT account_id, sum(n) AS n, sum(w) AS w FROM ds GROUP BY 1),
lodo AS (
  SELECT ds.account_id, ds.utc_date, (tot.w - ds.w) * 1.0 / (tot.n - ds.n) AS base
  FROM ds JOIN tot USING (account_id) WHERE tot.n - ds.n >= 20
),
x AS (
  SELECT CASE
      WHEN w1 = 0 AND w2 = 0 AND w3 = 0 THEN -3 WHEN w1 = 0 AND w2 = 0 THEN -2 WHEN w1 = 0 THEN -1
      WHEN w1 = 1 AND w2 = 1 AND w3 = 1 THEN 3 WHEN w1 = 1 AND w2 = 1 THEN 2 ELSE 1 END AS stufe,
    ev.won_i, lodo.base
  FROM ev JOIN lodo ON ev.account_id = lodo.account_id AND ev.utc_date = lodo.utc_date
  WHERE ev.sess_game >= 2 AND ev.w1 IS NOT NULL
)
SELECT stufe, count(*), avg(won_i) * 100, avg(base) * 100, avg(won_i - base) * 100,
       stddev_samp(won_i - base) / sqrt(count(*)) * 100
FROM x GROUP BY 1 ORDER BY 1
""").fetchall():
    out["tilt"].append({"stufe": r[0], "n": r[1], "wr": round(r[2], 2), "basis": round(r[3], 2),
                        "delta": round(r[4], 2), "ci": [round(r[4] - Z * r[5], 2), round(r[4] + Z * r[5], 2)]})

# hero experience, player level
out["held_spiele"] = wr_rows(con, """
  SELECT CASE WHEN hero_m = 0 THEN 0 WHEN hero_m <= 4 THEN 1 WHEN hero_m <= 14 THEN 2 WHEN hero_m <= 39 THEN 3
              WHEN hero_m <= 99 THEN 4 WHEN hero_m <= 249 THEN 5 ELSE 6 END AS stufe,
         count(*) AS n, sum(won_i) AS wins
  FROM ev WHERE hero_m IS NOT NULL GROUP BY 1 ORDER BY 1
""")
out["held_anteil"] = wr_rows(con, """
  SELECT CASE WHEN hero_share < 0.05 THEN 0 WHEN hero_share < 0.15 THEN 1 WHEN hero_share < 0.30 THEN 2
              WHEN hero_share < 0.55 THEN 3 WHEN hero_share < 0.80 THEN 4 ELSE 5 END AS stufe,
         count(*) AS n, sum(won_i) AS wins
  FROM ev WHERE m_total >= 20 AND hero_share IS NOT NULL GROUP BY 1 ORDER BY 1
""")

# team level: team with >= 1 such player vs team with none (both sides counted)
con.execute("""
CREATE TEMP TABLE teams AS
SELECT match_id, team_id, max(won_i) AS won, count(*) AS n, avg(rank_ord) AS rang,
  sum(CASE WHEN veteran = 1 AND m30 BETWEEN 1 AND 6 THEN 1 ELSE 0 END) AS woche,
  sum(CASE WHEN veteran = 1 AND m30 BETWEEN 25 AND 35 THEN 1 ELSE 0 END) AS tag,
  sum(CASE WHEN m30 >= 121 THEN 1 ELSE 0 END) AS grinder,
  sum(CASE WHEN gap_h >= 168 THEN 1 ELSE 0 END) AS pause7,
  sum(CASE WHEN sess_game >= 8 THEN 1 ELSE 0 END) AS marathon,
  sum(CASE WHEN sess_game >= 2 AND w1 = 0 AND w2 = 0 AND w3 = 0 THEN 1 ELSE 0 END) AS tilt3,
  sum(CASE WHEN hero_m = 0 THEN 1 ELSE 0 END) AS erstes,
  sum(CASE WHEN m_total >= 20 AND hero_share < 0.05 THEN 1 ELSE 0 END) AS fremd,
  sum(CASE WHEN ret_mates >= 1 THEN 1 ELSE 0 END) AS gruppe
FROM ev GROUP BY 1, 2
""")
out["team"] = []
for col in ["gruppe", "woche", "tag", "pause7", "grinder", "marathon", "tilt3", "erstes", "fremd"]:
    r = con.execute(f"""
      SELECT count(*), sum(a.won),
             count(*) FILTER (WHERE abs(a.rang - b.rang) <= 0.5), sum(a.won) FILTER (WHERE abs(a.rang - b.rang) <= 0.5)
      FROM teams a JOIN teams b ON a.match_id = b.match_id AND a.team_id <> b.team_id
      WHERE a.n = 6 AND b.n = 6 AND a.{col} >= 1 AND b.{col} = 0
    """).fetchone()
    out["team"].append({"merkmal": col, "n": r[0], "wr": round(100 * r[1] / r[0], 2), "ci": wilson(r[1], r[0]),
                        "n_gleich": r[2], "wr_gleich": round(100 * r[3] / r[2], 2), "ci_gleich": wilson(r[3], r[2])})

OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False, default=str))
print(json.dumps(out, indent=1, ensure_ascii=False, default=str))
