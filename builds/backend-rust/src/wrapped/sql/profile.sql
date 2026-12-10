WITH b AS (
  SELECT make_timestamptz($2, 1, 1, 0, 0, 0, 'Europe/Berlin') lo,
         least(now(), make_timestamptz($2 + 1, 1, 1, 0, 0, 0, 'Europe/Berlin')) hi
),
excluded AS (
  SELECT p.user_id FROM core.user_privacy p WHERE p.opted_out OR p.deleted_at IS NOT NULL
  UNION SELECT x.user_id FROM activity.guild_member_directory x WHERE x.guild_id = $3 AND x.is_bot
),
v AS (
  SELECT v.user_id, sum(extract(epoch FROM least(v.ended_at, b.hi) - greatest(v.started_at, b.lo))) secs
  FROM activity.voice_session_log v, b
  WHERE v.guild_id = $3 AND v.started_at < b.hi AND v.ended_at > b.lo AND v.ended_at > v.started_at
    AND v.user_id NOT IN (SELECT user_id FROM excluded WHERE user_id <> $1)
  GROUP BY 1
),
t AS (
  SELECT e.user_id, count(*) n FROM activity.message_metadata_events e, b
  WHERE e.guild_id = $3 AND e.occurred_at >= b.lo AND e.occurred_at < b.hi
    AND e.user_id NOT IN (SELECT user_id FROM excluded WHERE user_id <> $1)
  GROUP BY e.user_id
)
SELECT jsonb_build_object(
  'name', (SELECT coalesce(nullif(u.global_name, ''), nullif(u.username, '')) FROM core.users u WHERE u.discord_id = $1),
  'avatar', (SELECT u.avatar FROM core.users u WHERE u.discord_id = $1),
  'joined_at', (SELECT d.joined_at::date FROM activity.guild_member_directory d WHERE d.guild_id = $3 AND d.user_id = $1),
  'voice_rank', (SELECT count(*) + 1 FROM v WHERE secs > (SELECT secs FROM v WHERE user_id = $1)),
  'voice_users', (SELECT count(*) FROM v),
  'has_voice', EXISTS (SELECT 1 FROM v WHERE user_id = $1),
  'text_rank', (SELECT count(*) + 1 FROM t WHERE n > (SELECT n FROM t WHERE user_id = $1)),
  'text_users', (SELECT count(*) FROM t),
  'has_text', EXISTS (SELECT 1 FROM t WHERE user_id = $1)
)
