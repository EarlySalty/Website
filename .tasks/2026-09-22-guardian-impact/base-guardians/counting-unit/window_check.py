import collections, json, time, urllib.request

URL = ("https://api.deadlock-api.com/v1/matches/metadata?min_match_id={low}&max_match_id={high}"
       "&include_info=true&include_objectives=true&include_player_info=false&match_mode=ranked&limit=100")
matches = {}
for step in range(10):
    low = 106000000 + step * 100000
    request = urllib.request.Request(URL.format(low=low, high=low + 99999), headers={"User-Agent": "blog-data-client"})
    with urllib.request.urlopen(request, timeout=120) as response:
        for match in json.load(response):
            matches[match["match_id"]] = match
    time.sleep(2)

tally = collections.Counter()
entries_per_lane_team = collections.Counter()
for match in matches.values():
    lanes = collections.Counter()
    for entry in match["objectives"]:
        if not entry["team_objective"].startswith("BarrackBossLane"):
            continue
        lanes[(entry["team"], entry["team_objective"])] += 1
        damage = entry["creep_damage"] + entry["player_damage"]
        timed = entry["destroyed_time_s"] > 0
        tally[("timed" if timed else "untimed") + ("_damage_ge_8000" if damage >= 8000 else "_damage_lt_8000")] += 1
    for count in lanes.values():
        entries_per_lane_team[count] += 1
print(json.dumps({
    "matches": len(matches),
    "first_start": min(m["start_time"] for m in matches.values()),
    "last_start": max(m["start_time"] for m in matches.values()),
    "entries": dict(tally),
    "entries_per_lane_and_team": dict(entries_per_lane_team),
}, indent=1))
