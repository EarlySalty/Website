import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import duckdb

BASE = Path(__file__).resolve().parent
TASK = BASE.parent
QUERIES = {name: (BASE / "queries" / f"{name}.sql").read_text() for name in ("audit", "first", "milestones", "counts")}
QUERIES["window"] = (TASK / "base_window.sql").read_text()


def plain(value):
    return value.isoformat() if isinstance(value, datetime) else value


def run(db, sql: str, retrieved_at: str) -> dict:
    cursor = db.execute(sql)
    columns = [c[0] for c in cursor.description]
    rows = [[plain(v) for v in row] for row in cursor.fetchall()]
    return {"success": True, "truncated": False, "rowCount": len(rows), "columns": columns, "rows": rows,
            "retrieved_at": retrieved_at}


def dump_files(manifest: dict) -> dict:
    table = manifest["tables"]["match_player"]
    keys = [{"key": f["key"], "kind": f["kind"], "rows": f["rows"] if f.get("partition") == 106 else f["rows_by_partition"]["106"]}
            for f in table["files"]
            if f["generation"] == table["generation"]
            and (f.get("partition") == 106 or f.get("rows_by_partition", {}).get("106"))]
    return {"source": manifest["public_url"] + "/v2/manifest.json", "generated_at": manifest["generated_at"],
            "watermark_hi": table["watermark_hi"], "generation": table["generation"], "partition": 106,
            "rows": sum(k["rows"] for k in keys), "files": keys}


def main(manifest_path: str, database: str) -> None:
    manifest = json.loads(Path(manifest_path).read_text())
    files = dump_files(manifest)
    db = duckdb.connect(database, read_only=True)
    db.execute("SET TimeZone='UTC'")
    loaded = db.execute("SELECT count(*), sum(rows), count(*) FILTER (rows <> expected) FROM files_done").fetchone()
    assert loaded == (len(files["files"]), files["rows"], 0), loaded
    assert db.execute("SELECT count(*) FROM match_player").fetchone()[0] == files["rows"]
    retrieved_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    for name, sql in QUERIES.items():
        result = run(db, sql, retrieved_at)
        (TASK / f"base_{name}.json").write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n")
        print(name, result["rowCount"], "rows")
    (BASE / "dump_files.json").write_text(json.dumps(files, indent=1) + "\n")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
