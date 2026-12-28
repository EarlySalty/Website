import json, sys, duckdb
d = sys.argv[1]
def gametime(clock, tick):
    nearest = min(clock, key=lambda k: abs(k - tick))
    assert abs(nearest - tick) <= 64
    return clock[nearest]


TEAM = {2: "Team0", 3: "Team1"}
LANE = {1: 1, 4: 3, 6: 4}
meta = json.load(open(d + "/meta.json"))
out, tally = [], {"both_dead": 0, "one_dead": 0, "none_dead": 0, "matches": 0, "guardians_per_lane_team": set(), "entries_per_lane_team": set(), "guardian_max_health": set()}
for m in sorted(meta, key=lambda m: m["match_id"]):
    mid = m["match_id"]
    kills = duckdb.sql(f"select entity_killed, tick, gametime from '{d}/{mid}.0.parquet'").fetchall()
    clock = {tick: g for _, tick, g in kills}
    rows = duckdb.sql(f"select entity_index, m_iTeamNum, m_iLane, dead_tick, max_health from '{d}/{mid}.1.parquet' where m_iTeamNum is not null").fetchall()
    if not rows:
        continue
    tally["matches"] += 1
    entries = {}
    for o in m["objectives"]:
        if o["team_objective"].startswith("BarrackBossLane"):
            entries.setdefault((o["team"], int(o["team_objective"][-1])), []).append(o["destroyed_time_s"])
    groups = {}
    for _, team, lane, dead, max_health in rows:
        tally["guardian_max_health"].add(max_health)
        groups.setdefault((TEAM[team], LANE[lane]), []).append(dead)
    for key, deaths in sorted(groups.items()):
        times = sorted(gametime(clock, t) for t in deaths if t is not None)
        dead = len(times)
        tally["guardians_per_lane_team"].add(len(deaths))
        tally["entries_per_lane_team"].add(len(entries.get(key, [])))
        tally[("none_dead", "one_dead", "both_dead")[min(dead, 2)]] += 1
        out.append({"match_id": mid, "team": key[0], "lane": key[1], "guardians": len(deaths), "death_gametime_s": [round(t, 1) for t in times], "metadata_destroyed_time_s": entries.get(key, [])})
tally["guardians_per_lane_team"] = sorted(tally["guardians_per_lane_team"])
tally["entries_per_lane_team"] = sorted(tally["entries_per_lane_team"])
tally["guardian_max_health"] = sorted(tally["guardian_max_health"])
offsets = {}
for row in out:
    times, entry = row["death_gametime_s"], row["metadata_destroyed_time_s"]
    if len(times) == 2 and entry and entry[0]:
        first, second = offsets.setdefault(row["match_id"], ([], []))
        first.append(times[0] - entry[0])
        second.append(times[1] - entry[0])
tally["offset_spread_first_death_s"] = {k: round(max(v[0]) - min(v[0]), 1) for k, v in offsets.items()}
tally["offset_spread_second_death_s"] = {k: round(max(v[1]) - min(v[1]), 1) for k, v in offsets.items()}
print(json.dumps({"tally": tally, "lanes": out}, indent=1))
