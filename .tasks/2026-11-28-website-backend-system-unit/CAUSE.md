# Website backend lacked group deadlock-brain-db

Goal: the backend reaches the Brain socket /run/deadlock-brain-postgresql (5446) through a group granted by a repo-owned unit, without `sg` and without a hand-made drop-in.

Acceptance: MainPID is ddc-website-backend with gid 979 in Groups; stop and start are clean; /api/public/patch-timeline and /events answer 200 with "Minor Update - 11-27-2026" or newer.

## Four layers

- Mechanism: the backend ran as a `systemd --user` unit. The user manager user@1000 started 2026-11-24 07:03; nathanael joined group 979 on 2026-11-26 08:27 (/etc/group mtime). Every process under the user manager inherits the stale group set (manager Groups: 4 24 27 30 46 101 1000). A user manager has no CAP_SETGID: `systemd-run --user -p SupplementaryGroups=deadlock-brain-db id` exits 216/GROUP. The launcher therefore re-execed through `sg`, which forked, and a drop-in KillMode=control-group kept stop working.
- Why possible: the unit definition lived only in ~/.config/systemd/user, outside any repo, so nothing declared the group the service needs and the deploy path could not grant it.
- Why unnoticed: the launcher silently fell back to `sg`, so the missing group never failed loudly.
- Twins: the dl-brain MCP server (Deadlock-Brain mcp/server.py) is spawned under T3 through `sg deadlock-brain-db`; it inherits the same stale user-manager credentials and no unit can fix it. Only a restart of user@1000 (or a reboot) gives the user manager group 979. The Deadlock-Bots `dl-brain-feeder` user unit has the same `sg` fallback (`scripts/run_brain_feeder.sh:57`); both twins are open in claude-config `orchestrierung/OFFENE-URSACHEN.md` (row of 2026-11-28 on `sg` under user@1000). No other service uses a drop-in for DB groups; the Brain system units get 979 through initgroups.

## Fix

- deploy/systemd/deadlock-website-backend.service: system unit, User=nathanael, SupplementaryGroups=deadlock-brain-db, merged from the old unit plus drop-ins 10, 20, 30 and 50.
- deploy/systemd/deadlock-website-backend-failure-notify.service replaces OnFailure=unit-failure-notify@ (a system OnFailure cannot start a user unit).
- deploy/systemd/deadlock-website-backend-restart.{service,timer}: the 06:00 restart as system units.
- scripts/install_backend_units.sh installs the units; scripts/deploy_builds_backend.sh runs it and restarts through system systemctl.
- scripts/run_builds_backend.sh refuses to start without the group instead of falling back to `sg`.

## Live cutover 2026-11-28 20:25

Old user unit, drop-ins and timer moved to ~/.config/systemd/user-retired-20261128-website-backend. System unit active, MainPID comm ddc-website-bac, Groups contain 979, stop 0.08 s result success with no listener left on 8772, both public patch endpoints 200 with "Minor Update - 11-27-2026".

## Known limit

dl-unit-failure-notify reads only `journalctl --user`, so for this system unit it sends the generic cause text instead of a classified cause.
