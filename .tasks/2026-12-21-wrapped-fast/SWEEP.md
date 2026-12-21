# Gate round 1: twin sweep

Class: a query fed with a key array aggregates once per duplicate key.
Pattern: `unnest(` and `jsonb_to_recordset` in `builds/backend-rust/src/wrapped`.

- `sql/twitch_channels.sql` unnest of logins: fixed with SELECT DISTINCT.
- `sql/twitch_personal.sql` jsonb_to_recordset: exempt, one stored row of one member.
- `sql/voice.sql` (2 hits): exempt, unnests aggregated time ranges, not caller keys.

Proof on live data (read only): duplicated key gave 222 channel rows before, 111 after, equal to the single run.

LOW 2 fixed (request path keeps 20s, batch 60s). LOW 3 left: test states have no Twitch pool.
