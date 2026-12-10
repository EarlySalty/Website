\if :{?year} \else \set year 2026 \endif
WITH b AS (
  SELECT make_timestamptz(:year,1,1,0,0,0,'Europe/Berlin') lo,
         least(now(), make_timestamptz(:year+1,1,1,0,0,0,'Europe/Berlin')) hi
),
pt AS (
  SELECT t.streamer_login, date_trunc('minute', t.tick_at) mi
  FROM twitch_viewer_presence_ticks t, b
  WHERE t.viewer_login=:'login' AND t.streamer_login<>:'login' AND t.tick_at>=b.lo AND t.tick_at<b.hi
  GROUP BY 1,2
),
watch AS (
  SELECT streamer_login, count(*) minutes, count(DISTINCT mi::date) days FROM pt GROUP BY 1
),
chat AS (
  SELECT m.streamer_login, count(*) messages, count(DISTINCT m.message_ts::date) days
  FROM twitch_chat_messages m, b
  WHERE m.chatter_login=:'login' AND m.streamer_login<>:'login' AND NOT coalesce(m.is_command,false)
    AND m.message_ts>=b.lo AND m.message_ts<b.hi
  GROUP BY 1
),
own_chat AS (
  SELECT count(*) n FROM twitch_chat_messages m, b
  WHERE m.chatter_login=:'login' AND m.streamer_login=:'login' AND NOT coalesce(m.is_command,false)
    AND m.message_ts>=b.lo AND m.message_ts<b.hi
),
per AS (
  SELECT coalesce(w.streamer_login,c.streamer_login) name, coalesce(w.minutes,0) minutes,
         coalesce(c.messages,0) messages, greatest(coalesce(w.days,0),coalesce(c.days,0)) days
  FROM watch w FULL JOIN chat c USING (streamer_login)
),
ss AS (
  SELECT s.* FROM twitch_stream_sessions s, b
  WHERE s.streamer_login=:'login' AND s.started_at>=b.lo AND s.started_at<b.hi AND s.duration_seconds>0
),
rs AS (SELECT r.* FROM twitch_raid_history r, b WHERE r.success AND r.executed_at>=b.lo AND r.executed_at<b.hi),
chatters AS (
  SELECT c.chatter_login, sum(c.messages) msgs FROM twitch_session_chatters c JOIN ss ON ss.id=c.session_id
  WHERE c.chatter_login<>:'login' AND c.chatter_login NOT IN ('nightbot','streamelements','moobot','streamlabs','fossabot','sery_bot','soundalerts','wizebot')
  GROUP BY 1
)
SELECT jsonb_pretty(jsonb_build_object(
  'viewer', jsonb_build_object(
    'watch_minutes', (SELECT sum(minutes) FROM watch),
    'watch_coverage_from', (SELECT min(tick_at)::date FROM twitch_viewer_presence_ticks),
    'chat_messages', (SELECT sum(messages) FROM chat),
    'channels', (SELECT count(*) FROM per),
    'top_channels', (SELECT jsonb_agg(x ORDER BY ord) FROM (
        SELECT jsonb_build_object('name',name,'minutes',minutes,'messages',messages,'days',days) x,
               row_number() OVER (ORDER BY minutes + messages*2 DESC) ord FROM per) q WHERE ord<=8)
  ),
  'own_channel_chat_messages', (SELECT n FROM own_chat),
  'streamer', jsonb_build_object(
    'sessions', (SELECT count(*) FROM ss),
    'stream_seconds', (SELECT sum(duration_seconds) FROM ss),
    'deadlock_sessions', (SELECT count(*) FROM ss WHERE had_deadlock_in_session),
    'peak_viewers', (SELECT max(peak_viewers) FROM ss),
    'avg_viewers', (SELECT round(avg(avg_viewers)::numeric,1) FROM ss),
    'unique_chatters', (SELECT count(*) FROM chatters),
    'follower_delta', (SELECT sum(follower_delta) FROM ss),
    'longest_stream', (SELECT jsonb_build_object('seconds',duration_seconds,'date',started_at::date,'title',stream_title) FROM ss ORDER BY duration_seconds DESC LIMIT 1),
    'best_stream', (SELECT jsonb_build_object('peak',peak_viewers,'date',started_at::date,'title',stream_title) FROM ss ORDER BY peak_viewers DESC NULLS LAST LIMIT 1),
    'top_chatters', (SELECT jsonb_agg(jsonb_build_object('name',chatter_login,'messages',msgs) ORDER BY msgs DESC) FROM (SELECT * FROM chatters ORDER BY msgs DESC LIMIT 5) q),
    'raids_sent', (SELECT count(*) FROM rs WHERE from_broadcaster_login=:'login'),
    'raids_received', (SELECT count(*) FROM rs WHERE to_broadcaster_login=:'login'),
    'raid_viewers_received', (SELECT sum(viewer_count) FROM rs WHERE to_broadcaster_login=:'login'),
    'stream_seconds_by_month', (SELECT jsonb_object_agg(mo,s ORDER BY mo) FROM (SELECT to_char(started_at,'YYYY-MM') mo, sum(duration_seconds) s FROM ss GROUP BY 1) q)
  ),
  'community', jsonb_build_object(
    'stream_hours', (SELECT round(sum(s.duration_seconds)/3600.0) FROM twitch_stream_sessions s, b WHERE s.started_at>=b.lo AND s.started_at<b.hi AND s.had_deadlock_in_session),
    'streams', (SELECT count(*) FROM twitch_stream_sessions s, b WHERE s.started_at>=b.lo AND s.started_at<b.hi AND s.had_deadlock_in_session),
    'raids', (SELECT count(*) FROM rs),
    'chat_messages', (SELECT count(*) FROM twitch_chat_messages m, b WHERE m.message_ts>=b.lo AND m.message_ts<b.hi),
    'chatters', (SELECT count(DISTINCT chatter_login) FROM twitch_chat_messages m, b WHERE m.message_ts>=b.lo AND m.message_ts<b.hi)
  )
));
