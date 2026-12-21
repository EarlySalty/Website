WITH b AS (
  SELECT make_timestamptz($3, 1, 1, 0, 0, 0, 'Europe/Berlin') lo,
         least(now(), make_timestamptz($3 + 1, 1, 1, 0, 0, 0, 'Europe/Berlin')) hi
),
l AS (
  SELECT DISTINCT u.login FROM unnest($1::text[], $2::text[]) u(login, user_id)
  WHERE NOT EXISTS (SELECT 1 FROM twitch_user_engagement_optout o WHERE o.twitch_user_id = u.user_id)
),
pt AS (
  SELECT t.viewer_login login, t.streamer_login, date_trunc('minute', t.tick_at) mi
  FROM twitch_viewer_presence_ticks t, b
  WHERE t.viewer_login = ANY($1) AND t.streamer_login <> t.viewer_login AND t.tick_at >= b.lo AND t.tick_at < b.hi
  GROUP BY 1, 2, 3
),
watch AS (
  SELECT login, streamer_login, count(*) minutes, count(DISTINCT mi::date) days FROM pt GROUP BY 1, 2
),
chat AS (
  SELECT m.chatter_login login, m.streamer_login, count(*) messages, count(DISTINCT m.message_ts::date) days
  FROM twitch_chat_messages m, b
  WHERE m.chatter_login = ANY($1) AND m.streamer_login <> m.chatter_login AND NOT coalesce(m.is_command, false)
    AND m.message_ts >= b.lo AND m.message_ts < b.hi
  GROUP BY 1, 2
),
per AS (
  SELECT login, streamer_login name, coalesce(w.minutes, 0) minutes, coalesce(c.messages, 0) messages,
         greatest(coalesce(w.days, 0), coalesce(c.days, 0)) days
  FROM watch w FULL JOIN chat c USING (login, streamer_login)
)
SELECT l.login,
       coalesce(
         jsonb_agg(jsonb_build_object('name', p.name, 'minutes', p.minutes, 'messages', p.messages, 'days', p.days))
           FILTER (WHERE p.login IS NOT NULL),
         '[]'
       ) channels
FROM l LEFT JOIN per p ON p.login = l.login
GROUP BY l.login
