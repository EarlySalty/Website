import json, sys, time, duckdb
from concurrent.futures import ThreadPoolExecutor
manifest = json.load(open(sys.argv[1]))
files = [f for f in manifest['tables']['match_player']['files']
         if f['generation'] == 3 and (f.get('partition') == 106 or f.get('rows_by_partition', {}).get('106'))]
db = duckdb.connect(sys.argv[2])
db.execute('LOAD httpfs'); db.execute('LOAD vortex')
db.execute("SET http_retries=6")
select = ('SELECT match_id, player_slot, created_at, winning_team::VARCHAR AS winning_team, average_badge, duration_s, '
          'game_mode_version, team::VARCHAR AS team, abandon_match_time_s, "objectives.team_objective"::VARCHAR[] AS "objectives.team_objective", '
          '"objectives.team"::VARCHAR[] AS "objectives.team", "objectives.destroyed_time_s", "stats.time_stamp_s", "stats.net_worth", '
          'game_mode::VARCHAR AS game_mode, match_mode::VARCHAR AS match_mode, match_outcome::VARCHAR AS match_outcome, start_time '
          'FROM read_vortex(?) WHERE match_id >= 106000000 AND match_id < 107000000')
db.execute('CREATE TABLE IF NOT EXISTS files_done(key VARCHAR, rows BIGINT, expected BIGINT)')
done = {r[0] for r in db.execute('SELECT key FROM files_done').fetchall()}
url = lambda f: manifest['public_url'] + '/' + f['key']
if not db.execute("SELECT count(*) FROM information_schema.tables WHERE table_name='match_player'").fetchone()[0]:
    db.execute('CREATE TABLE match_player AS ' + select + ' LIMIT 0', [url(files[0])])
def load(f):
    cursor = db.cursor()
    expected = f['rows'] if f.get('partition') == 106 else f['rows_by_partition']['106']
    for attempt in range(3):
        try:
            started = time.time()
            cursor.execute('BEGIN')
            rows = cursor.execute('INSERT INTO match_player ' + select, [url(f)]).fetchone()[0]
            cursor.execute('INSERT INTO files_done VALUES (?, ?, ?)', [f['key'], rows, expected])
            cursor.execute('COMMIT')
            print(f['kind'], f['key'].rsplit('/', 1)[1], rows, expected, f'{time.time() - started:.0f}s', flush=True)
            return
        except Exception as error:
            cursor.execute('ROLLBACK')
            print('retry', f['key'], str(error)[:200], flush=True)
            time.sleep(10)
    raise RuntimeError(f['key'])
with ThreadPoolExecutor(3) as pool:
    list(pool.map(load, [f for f in files if f['key'] not in done]))
print(db.execute('SELECT count(*), sum(rows), sum(expected), count(*) FILTER (rows <> expected) FROM files_done').fetchone(), len(files))
