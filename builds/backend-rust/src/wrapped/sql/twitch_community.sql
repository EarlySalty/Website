WITH b AS (
  SELECT make_timestamptz($1, 1, 1, 0, 0, 0, 'Europe/Berlin') lo,
         least(now(), make_timestamptz($1 + 1, 1, 1, 0, 0, 0, 'Europe/Berlin')) hi
),
dl AS (
  SELECT s.duration_seconds FROM twitch_stream_sessions s, b
  WHERE s.started_at >= b.lo AND s.started_at < b.hi AND s.had_deadlock_in_session
)
SELECT jsonb_build_object(
  'stream_hours', (SELECT round(sum(duration_seconds) / 3600.0) FROM dl),
  'raids', (SELECT count(*) FROM twitch_raid_history r, b WHERE r.success AND r.executed_at >= b.lo AND r.executed_at < b.hi),
  'twitch_messages', (SELECT count(*) FROM twitch_chat_messages m, b WHERE m.message_ts >= b.lo AND m.message_ts < b.hi),
  'partners', (SELECT count(*) FROM twitch_partners_all_state WHERE is_partner_active = 1)
)
