WITH b AS (
  SELECT make_timestamptz($1, 1, 1, 0, 0, 0, 'Europe/Berlin') lo,
         least(now(), make_timestamptz($1 + 1, 1, 1, 0, 0, 0, 'Europe/Berlin')) hi
),
v AS (
  SELECT v.user_id, sum(extract(epoch FROM least(v.ended_at, b.hi) - greatest(v.started_at, b.lo))) secs
  FROM activity.voice_session_log v, b
  WHERE v.guild_id = $2 AND v.started_at < b.hi AND v.ended_at > b.lo AND v.ended_at > v.started_at
  GROUP BY 1
),
t AS (
  SELECT a.user_id, a.message_count n FROM activity.message_activity a, b
  WHERE a.guild_id = $2 AND a.last_message_at >= b.lo AND coalesce(a.message_count, 0) > 0
)
SELECT jsonb_build_object(
  'voice_seconds', (SELECT round(sum(secs)) FROM v),
  'messages', (SELECT sum(n) FROM t),
  'active_members', (SELECT count(*) FROM (SELECT user_id FROM v UNION SELECT user_id FROM t) x),
  'new_members', (SELECT count(*) FROM activity.guild_member_directory d, b
                  WHERE d.guild_id = $2 AND d.joined_at >= b.lo AND d.joined_at < b.hi AND NOT d.is_bot)
)
