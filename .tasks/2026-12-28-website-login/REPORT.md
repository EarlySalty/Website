# Website login claims and backend tests before merge (2026-12-28)

Brief: `Documents/.tasks/2026-12-28-offene-arbeit/D-website-login.md`.

## decode_jwt accepted tokens without our issuer and audience

- Live before the fix (2026-12-28): `/api/auth/me` returned a user for short-lived tokens signed with the live key with a foreign issuer, a foreign audience and neither claim.
- Mechanism: after the strict check failed, a second check with `validate_aud = false` and no issuer accepted any HS256 token signed with the session secret. `jwt_needs_our_issuer_and_audience` fails on the old code.
- Why possible: the fallback was ported from the old Python API (739f6ac); no claim was required.
- Why unnoticed: no test used a foreign or missing claim, and the backend suite did not run before a merge.
- Where else: no `validate_aud = false`, `insecure_disable_signature` or `validate_exp = false` on origin/main of Website, Deadlock-Bots, Deadlock-Twitch-Bot, Deadlock-Brain, Deadlock-Steam-Bot besides this one.
- No grace window: Rust has issued `iss` and `aud` since 2026-07-01 and sessions live 30 days. The only signer is `create_jwt`.

## Backend tests did not run before a merge

- Mechanism: `scripts/check-local.sh` ran one filtered test.
- Why possible and unnoticed: nothing ran the whole suite, so a green check said nothing.
- Fix: the merge gate runs the suite (gate 0d6f7af, `gate_lib/repotests.toml`, `repos.Website`). The user decided on 2026-12-28 that this is the gate's job. `check-local.sh` calls the same command.
- Where else: the other repos have no entry yet; recorded in `OFFENE-URSACHEN.md`.

## Choices made by the agent

- The whole backend suite runs, not a subset.
- A run without a result blocks the merge (builder or database unreachable).
- Repos opt in one by one; Website triggers on `builds/backend-rust/` and `scripts/data/heroes.json`.

## Also changed

- `Cargo.lock` gained `hmac` for `dl-central-db`; the release build uses `--locked` against Deadlock-Bots origin/main.
