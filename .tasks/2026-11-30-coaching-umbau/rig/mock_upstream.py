import http.server
import json
import sys
from urllib.parse import urlsplit

ACCOUNT_ID = 4242
HEROES = [
    {"id": 13, "name": "Haze"},
    {"id": 6, "name": "Abrams"},
    {"id": 15, "name": "Bebop"},
]


def entry(hero_id, start, kills, deaths, assists, outcome):
    return {
        "account_id": ACCOUNT_ID,
        "match_id": start,
        "hero_id": hero_id,
        "start_time": start,
        "player_kills": kills,
        "player_deaths": deaths,
        "player_assists": assists,
        "match_duration_s": 1800 + (start % 600),
        "player_match_outcome": outcome,
    }


HISTORY = [
    entry(13, 1764400000, 9, 3, 11, 1),
    entry(13, 1764300000, 4, 7, 5, 2),
    entry(6, 1764200000, 6, 2, 14, 1),
    entry(13, 1764100000, 2, 8, 4, 2),
    entry(15, 1764000000, 7, 5, 9, 1),
]


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (self.command, self.path))

    def reply(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/v1/assets/heroes":
            return self.reply(200, HEROES)
        if path == "/v1/players/%d/match-history" % ACCOUNT_ID:
            return self.reply(200, HISTORY)
        if path.startswith("/v1/players/") and path.endswith("/match-history"):
            return self.reply(404, [])
        self.reply(404, {"error": "not found"})

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length:
            self.rfile.read(length)
        if urlsplit(self.path).path == "/internal/coaching/v1/no-show-ban":
            return self.reply(200, {"banned": False})
        self.reply(404, {"error": "not found"})


def main():
    port = int(sys.argv[1])
    http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()


if __name__ == "__main__":
    main()
