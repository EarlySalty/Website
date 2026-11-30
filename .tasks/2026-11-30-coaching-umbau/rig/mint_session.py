import base64
import hashlib
import hmac
import json
import sys
import time

ROLES = {
    "player": ("900000000000000101", "rig_spieler_eins", "Spieler Eins"),
    "player2": ("900000000000000102", "rig_spieler_zwei", "Spieler Zwei"),
    "coach": ("900000000000000001", "rig_coach_voll", "Coach Voll"),
    "coach-empty": ("900000000000000002", "rig_coach_leer", "Coach Leer"),
    "coach-vacation": ("900000000000000003", "rig_coach_urlaub", "Coach Urlaub"),
    "owner": ("662995601738170389", "rig_owner", "Owner"),
}


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def mint(secret, role):
    user_id, username, display = ROLES[role]
    now = int(time.time())
    claims = {
        "sub": user_id,
        "username": username,
        "display_name": display,
        "avatar_url": None,
        "role": "user",
        "iss": "ddc-auth",
        "aud": "ddc-web",
        "iat": now,
        "exp": now + 24 * 3600,
        "kind": None,
        "state_id": None,
        "next": None,
    }
    header = b64(json.dumps({"typ": "JWT", "alg": "HS256"}, separators=(",", ":")).encode())
    payload = b64(json.dumps(claims, separators=(",", ":")).encode())
    signing = (header + "." + payload).encode()
    signature = b64(hmac.new(secret.encode(), signing, hashlib.sha256).digest())
    return header + "." + payload + "." + signature


def main():
    secret_file, role = sys.argv[1], sys.argv[2]
    if role == "visitor":
        return
    if role not in ROLES:
        sys.exit("unknown role %s; known: visitor %s" % (role, " ".join(ROLES)))
    with open(secret_file) as handle:
        secret = handle.read().strip()
    print(mint(secret, role))


if __name__ == "__main__":
    main()
