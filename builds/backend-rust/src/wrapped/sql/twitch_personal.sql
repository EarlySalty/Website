WITH b AS (
  SELECT make_timestamptz($2, 1, 1, 0, 0, 0, 'Europe/Berlin') lo,
         least(now(), make_timestamptz($2 + 1, 1, 1, 0, 0, 0, 'Europe/Berlin')) hi
),
per AS (
  SELECT * FROM jsonb_to_recordset($5) AS x(name text, minutes bigint, messages bigint, days bigint)
),
shown AS (
  SELECT name, minutes, messages, days FROM per
  WHERE lower(name) <> ALL($3)
  ORDER BY minutes + messages * 2 DESC, name LIMIT 5
),
ss AS (
  SELECT s.* FROM twitch_stream_sessions s, b
  WHERE s.streamer_login = $1 AND s.started_at >= b.lo AND s.started_at < b.hi AND s.duration_seconds > 0
),
rs AS (SELECT r.* FROM twitch_raid_history r, b WHERE r.success AND r.executed_at >= b.lo AND r.executed_at < b.hi),
chatters AS (
  SELECT c.chatter_login, sum(c.messages) msgs, bool_or(o.twitch_user_id IS NOT NULL) hidden
  FROM twitch_session_chatters c JOIN ss ON ss.id = c.session_id
  LEFT JOIN twitch_user_engagement_optout o ON o.twitch_user_id = c.chatter_id
  WHERE c.chatter_login <> $1
    AND c.chatter_login NOT IN ('nightbot', 'streamelements', 'moobot', 'streamlabs', 'fossabot', 'sery_bot', 'soundalerts', 'wizebot')
  GROUP BY 1
),
top_chatters AS (
  SELECT c.chatter_login name, c.msgs messages FROM chatters c
  WHERE NOT c.hidden AND lower(c.chatter_login) <> ALL($3)
  ORDER BY c.msgs DESC, c.chatter_login LIMIT 5
)
SELECT jsonb_build_object(
  'opted_out', EXISTS (SELECT 1 FROM twitch_user_engagement_optout o WHERE o.twitch_user_id = $4),
  'watch_minutes', (SELECT nullif(sum(minutes), 0) FROM per),
  'chat_messages', (SELECT nullif(sum(messages), 0) FROM per),
  'channels', (SELECT count(*) FROM per),
  'top_channels', (SELECT coalesce(jsonb_agg(to_jsonb(shown) ORDER BY minutes + messages * 2 DESC, name), '[]') FROM shown),
  'as_streamer', jsonb_build_object(
    'sessions', (SELECT count(*) FROM ss),
    'stream_seconds', (SELECT sum(duration_seconds) FROM ss),
    'peak_viewers', (SELECT max(peak_viewers) FROM ss),
    'unique_chatters', (SELECT count(*) FROM chatters),
    'follower_delta', (SELECT sum(follower_delta) FROM ss),
    'longest', (SELECT jsonb_build_object('seconds', duration_seconds, 'date', started_at::date, 'title', stream_title) FROM ss ORDER BY duration_seconds DESC LIMIT 1),
    'top_chatters', (SELECT coalesce(jsonb_agg(to_jsonb(top_chatters) ORDER BY messages DESC, name), '[]') FROM top_chatters),
    'raids_sent', (SELECT count(*) FROM rs WHERE from_broadcaster_login = $1),
    'raids_received', (SELECT count(*) FROM rs WHERE to_broadcaster_login = $1),
    'raid_viewers_received', (SELECT sum(viewer_count) FROM rs WHERE to_broadcaster_login = $1)
  )
)
