import json
import sys
from urllib.parse import urlsplit

HOME = "/coaching"
COACH_ONLY = ("/coaching/coach",)
OWNER_ONLY = ("/coaching/leitung",)
NO_PROFILE_404 = "/coaching/api/coaching/platform/coaches/me"
ALLOWED_FAILED = {"owner": (f"404 {NO_PROFILE_404}",)}
REDIRECTS = {
    "/coaching/me?tab=a#x": "/coaching/mein-coaching?tab=a#x",
    "/coaching/dashboard?tab=a#x": "/coaching/coach?tab=a#x",
    "/coaching/overview?tab=a#x": "/coaching/coach?tab=a#x",
    "/coaching/coachees/rig-coachee-1?tab=a#x": "/coaching/coach/coachings?tab=a&spieler=rig-coachee-1#x",
}


def relative(url):
    parts = urlsplit(url)
    return parts.path + (f"?{parts.query}" if parts.query else "") + (f"#{parts.fragment}" if parts.fragment else "")


def under(path, prefixes):
    return any(path == prefix or path.startswith(prefix + "/") for prefix in prefixes)


def guarded(role, path):
    bare = urlsplit(path).path
    if role == "player" and under(bare, COACH_ONLY):
        return True
    return role in ("player", "coach") and under(bare, OWNER_ONLY)


def expected(role, path):
    target = REDIRECTS.get(path, path)
    if role == "visitor":
        return target
    if guarded(role, target):
        return HOME
    return target


def allowed_failure(role, entry):
    status, _, url = entry.partition(" ")
    return f"{status} {urlsplit(url).path}" in ALLOWED_FAILED.get(role, ())


def check(line):
    head, _, payload = line.partition("{")
    role = head.split()[0]
    data = json.loads("{" + payload)
    path = relative(data["url"])
    final = relative(data["finalUrl"])
    want = expected(role, path)
    problems = []
    if final != want:
        problems.append(f"finalUrl {final} want {want}")
    if want == HOME and urlsplit(path).path.rstrip("/") != HOME and not data["notice"]:
        problems.append("guard redirect without notice")
    if data["emDash"]:
        problems.append("em dash")
    if data["wide"]:
        problems.append(f"wide {data['wide']}")
    if data["scrollWidth"] != data["innerWidth"]:
        problems.append(f"scrollWidth {data['scrollWidth']} != innerWidth {data['innerWidth']}")
    failed = [entry for entry in data["failed"] if not allowed_failure(role, entry)]
    if failed:
        problems.append(f"failed {failed}")
    return f"{'OK  ' if not problems else 'FAIL'} {head.strip():<20} {path:<44} -> {final} {'; '.join(problems)}", not problems


def main():
    lines = [line for line in open(sys.argv[1], encoding="utf-8") if "{" in line]
    results = [check(line) for line in lines]
    for text, _ in results:
        print(text)
    fails = sum(1 for _, ok in results if not ok)
    print(f"# shots: {len(results)}, failures: {fails}")
    sys.exit(1 if fails or not results else 0)


main()
