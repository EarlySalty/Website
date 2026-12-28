import json, sys, time, urllib.request, urllib.error
API = "https://api.deadlock-api.com/v1/matches/demo/query"
QUERIES = [
    "SELECT tick, entity_killed, entity_killed_class, objective_team, bosses_remaining, gametime, objective_mask_change FROM BossKilledEvent ORDER BY tick",
    "SELECT entity_index, \"m_iTeamNum\", \"m_iLane\", min(tick) AS first_tick, max(tick) AS last_tick, min(CASE WHEN \"m_iHealth\" <= 0 OR \"m_lifeState\" <> 0 THEN tick END) AS dead_tick, max(\"m_iMaxHealth\") AS max_health FROM CNPC_BarrackBoss GROUP BY entity_index, \"m_iTeamNum\", \"m_iLane\" ORDER BY 2, 3, 1",
]
def call(url, body=None):
    req = urllib.request.Request(url, data=None if body is None else json.dumps(body).encode(), headers={"User-Agent": "blog-data-client", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()
for match_id in map(int, sys.argv[2:]):
    try:
        job = json.loads(call(API, {"match_id": match_id, "queries": QUERIES, "format": "parquet"}))
        for _ in range(60):
            status = json.loads(call(f"{API}/{job['job_id']}"))
            if status["status"] in ("done", "failed"):
                break
            time.sleep(5)
        print(match_id, status["status"], status.get("error"))
        with open(f"{sys.argv[1]}/{match_id}.status.json", "w") as f:
            json.dump(status, f, indent=1)
        for i, url in enumerate(status.get("result_urls") or []):
            with open(f"{sys.argv[1]}/{match_id}.{i}.parquet", "wb") as f:
                f.write(call(url))
    except urllib.error.HTTPError as e:
        print(match_id, e.code, e.read()[:300])
