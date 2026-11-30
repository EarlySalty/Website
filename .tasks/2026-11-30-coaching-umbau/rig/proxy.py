import http.client
import http.server
import mimetypes
import os
import sys
from urllib.parse import urlsplit

DROP_REQUEST_HEADERS = {
    "host",
    "connection",
    "keep-alive",
    "transfer-encoding",
    "x-admin-validated",
    "x-admin-user",
    "x-internal-token",
    "x-forwarded-for",
    "x-forwarded-proto",
}
DROP_RESPONSE_HEADERS = {"connection", "keep-alive", "transfer-encoding"}


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    backend_port = 0
    spa_root = ""
    brand_root = ""
    heroes_root = ""

    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (self.command, self.path))

    def route(self):
        path = urlsplit(self.path).path
        if path.startswith("/coaching/api/"):
            return self.forward()
        if self.command in ("GET", "HEAD") and (path == "/coaching" or path.startswith("/coaching/")):
            return self.serve_static(self.spa_root, path[len("/coaching"):], True)
        if self.command in ("GET", "HEAD") and path.startswith("/brand/"):
            return self.serve_static(self.brand_root, path[len("/brand"):], False)
        if self.command in ("GET", "HEAD") and path.startswith("/heroes/"):
            return self.serve_static(self.heroes_root, path[len("/heroes"):], False)
        self.reply(404, b"Not Found", "text/plain")

    do_GET = do_HEAD = do_POST = do_PUT = do_PATCH = do_DELETE = do_OPTIONS = route

    def forward(self):
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else None
        headers = {k: v for k, v in self.headers.items() if k.lower() not in DROP_REQUEST_HEADERS}
        headers["Host"] = self.headers.get("Host", "127.0.0.1")
        headers["X-Forwarded-Proto"] = "http"
        conn = http.client.HTTPConnection("127.0.0.1", self.backend_port, timeout=60)
        try:
            conn.request(self.command, self.path[len("/coaching"):], body=body, headers=headers)
            resp = conn.getresponse()
            data = resp.read()
        except OSError as err:
            self.reply(502, ("backend unreachable: %s" % err).encode(), "text/plain")
            return
        finally:
            conn.close()
        self.send_response(resp.status)
        for key, value in resp.getheaders():
            if key.lower() not in DROP_RESPONSE_HEADERS and key.lower() != "content-length":
                self.send_header(key, value)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def serve_static(self, base, rel, spa_fallback):
        root = os.path.realpath(base)
        candidates = [rel, rel.rstrip("/") + "/index.html", "/index.html"] if spa_fallback else [rel]
        for candidate in candidates:
            full = os.path.realpath(os.path.join(root, candidate.lstrip("/")))
            if (full == root or full.startswith(root + os.sep)) and os.path.isfile(full):
                with open(full, "rb") as handle:
                    data = handle.read()
                ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
                self.reply(200, data, ctype)
                return
        self.reply(404, b"Not Found", "text/plain")

    def reply(self, status, data, ctype):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)


def main():
    Handler.backend_port = int(sys.argv[2])
    Handler.spa_root = sys.argv[3]
    Handler.brand_root = sys.argv[4]
    Handler.heroes_root = sys.argv[5]
    listen_port = int(sys.argv[1])
    http.server.ThreadingHTTPServer(("127.0.0.1", listen_port), Handler).serve_forever()


if __name__ == "__main__":
    main()
