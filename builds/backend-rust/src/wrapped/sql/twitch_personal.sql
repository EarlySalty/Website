WITH b AS (
  SELECT make_timestamptz($2, 1, 1, 0, 0, 0, 'Europe/Berlin') lo,
         least(now(), make_timestamptz($2 + 1, 1, 1, 0, 0, 0, 'Europe/Berlin')) hi
),
pt AS (
  SELECT t.streamer_login, date_trunc('minute', t.tick_at) mi
  FROM twitch_viewer_presence_ticks t, b
  WHERE t.viewer_login = $1 AND t.streamer_login <> $1 AND t.tick_at >= b.lo AND t.tick_at < b.hi
  GROUP BY 1, 2
),
watch AS (
  SELECT streamer_login, count(*) minutes, count(DISTINCT mi::date) days FROM pt GROUP BY 1
),
chat AS (
  SELECT m.streamer_login, count(*) messages, count(DISTINCT m.message_ts::date) days
  FROM twitch_chat_messages m, b
  WHERE m.chatter_login = $1 AND m.streamer_login <> $1 AND NOT coalesce(m.is_command, false)
    AND m.message_ts >= b.lo AND m.message_ts < b.hi
  GROUP BY 1
),
per AS (
  SELECT coalesce(w.streamer_login, c.streamer_login) name, coalesce(w.minutes, 0) minutes,
         coalesce(c.messages, 0) messages, greatest(coalesce(w.days, 0), coalesce(c.days, 0)) days
  FROM watch w FULL JOIN chat c USING (streamer_login)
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
  'watch_minutes', (SELECT sum(minutes) FROM watch),
  'chat_messages', (SELECT sum(messages) FROM chat),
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
