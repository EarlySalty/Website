-- Wrapped: Discord voice metrics for one member, one year (Europe/Berlin).
-- Params: :discord_id (bigint), :year (int), :guild (bigint). Read-only; run inside
--   BEGIN READ ONLY; SET LOCAL statement_timeout='60s'; SET LOCAL TIME ZONE 'Europe/Berlin'; ... ROLLBACK;
-- Source: activity.voice_session_log (completed sessions, from 2025-11-24).
-- Overlapping own sessions are merged (range_agg) so double-logged time is not counted twice.
-- Buddies = time in the same channel at the same time (interval intersection), merged per person.
-- Output: one jsonb row. Names only, no IDs.
\if :{?year} \else \set year 2026 \endif
\if :{?guild} \else \set guild 1289721245281292288 \endif
WITH b AS (
  SELECT make_timestamptz(:year,1,1,0,0,0,'Europe/Berlin') lo,
         least(now(), make_timestamptz(:year+1,1,1,0,0,0,'Europe/Berlin')) hi
),
s AS (  -- own sessions clipped to the window
  SELECT v.id, v.channel_id, v.channel_name, greatest(v.started_at,b.lo) lo, least(v.ended_at,b.hi) hi,
         v.peak_users
  FROM activity.voice_session_log v, b
  WHERE v.user_id=:discord_id AND v.guild_id=:guild
    AND v.started_at<b.hi AND v.ended_at>b.lo AND v.ended_at>v.started_at
),
merged AS (SELECT unnest(range_agg(tstzrange(lo,hi,'[)'))) r FROM s),
tot AS (SELECT sum(extract(epoch FROM upper(r)-lower(r)))::bigint secs FROM merged),
longest AS (
  SELECT channel_name, lo, hi, extract(epoch FROM hi-lo)::bigint secs FROM s ORDER BY hi-lo DESC LIMIT 1
),
-- channel names: newest name seen in the session log for that channel
chname AS (
  SELECT DISTINCT ON (channel_id) channel_id, channel_name FROM activity.voice_session_log
  WHERE guild_id=:guild AND channel_name IS NOT NULL ORDER BY channel_id, started_at DESC
),
by_channel AS (
  SELECT coalesce(c.channel_name,'Unbekannter Kanal') AS name, count(*) sessions,
         round(sum(extract(epoch FROM s.hi-s.lo))/60)::bigint minutes
  FROM s LEFT JOIN chname c USING (channel_id) GROUP BY 1 ORDER BY minutes DESC LIMIT 10
),
-- minute-accurate distribution: split each merged range at hour boundaries
hours AS (
  SELECT h, extract(epoch FROM least(upper(r), h + interval '1 hour') - greatest(lower(r), h)) secs
  FROM merged, generate_series(date_trunc('hour',lower(r)), upper(r), interval '1 hour') h
  WHERE least(upper(r), h + interval '1 hour') > greatest(lower(r), h)
),
by_month AS (SELECT to_char(h,'YYYY-MM') m, round(sum(secs)/60)::bigint minutes FROM hours GROUP BY 1),
by_dow AS (SELECT extract(isodow FROM h)::int dow, round(sum(secs)/60)::bigint minutes FROM hours GROUP BY 1),
by_hour AS (SELECT extract(hour FROM h)::int hr, round(sum(secs)/60)::bigint minutes FROM hours GROUP BY 1),
by_day AS (SELECT h::date d, round(sum(secs)/60)::bigint minutes FROM hours GROUP BY 1),
-- buddies
inter AS (
  SELECT o.user_id, greatest(s.lo,o.started_at) lo, least(s.hi,o.ended_at) hi
  FROM s JOIN activity.voice_session_log o
    ON o.channel_id=s.channel_id AND o.guild_id=:guild AND o.user_id<>:discord_id
   AND o.started_at<s.hi AND o.ended_at>s.lo AND o.ended_at>o.started_at
  WHERE NOT EXISTS (SELECT 1 FROM core.user_privacy p WHERE p.user_id=o.user_id AND p.opted_out)
    AND NOT EXISTS (SELECT 1 FROM activity.guild_member_directory x WHERE x.user_id=o.user_id AND x.guild_id=:guild AND x.is_bot)
),
buddy_tot AS (
  SELECT user_id, (SELECT sum(extract(epoch FROM upper(r)-lower(r))) FROM unnest(range_agg(tstzrange(lo,hi,'[)'))) r) secs,
         count(*) shared_sessions
  FROM inter WHERE hi>lo GROUP BY user_id
),
buddies AS (
  SELECT coalesce(nullif(u.global_name,''),nullif(u.username,''),
                  (SELECT v.display_name FROM activity.voice_session_log v WHERE v.user_id=t.user_id ORDER BY started_at DESC LIMIT 1),
                  'Unbekannt') AS name,
         CASE WHEN u.avatar ~ '^https?://' THEN u.avatar
              WHEN u.avatar ~ '^(a_)?[0-9a-f]{32}$' THEN 'https://cdn.discordapp.com/avatars/'||t.user_id||'/'||u.avatar||
                   CASE WHEN u.avatar LIKE 'a\_%' THEN '.gif' ELSE '.png' END||'?size=256' END AS avatar_url,
         round(t.secs/60)::bigint minutes, t.shared_sessions
  FROM buddy_tot t LEFT JOIN core.users u ON u.discord_id=t.user_id
  ORDER BY t.secs DESC, t.user_id LIMIT 10
),
streak_days AS (SELECT d, d - (row_number() OVER (ORDER BY d))::int grp FROM by_day),
streak AS (SELECT count(*) len, min(d) first_day, max(d) last_day FROM streak_days GROUP BY grp ORDER BY len DESC, first_day LIMIT 1)
SELECT jsonb_pretty(jsonb_build_object(
  'sessions', (SELECT count(*) FROM s),
  'total_minutes', (SELECT round(secs/60.0) FROM tot),
  'total_hours', (SELECT round(secs/3600.0,1) FROM tot),
  'avg_session_minutes', (SELECT round((SELECT secs FROM tot)/60.0/nullif(count(*),0),1) FROM s),
  'longest_session', (SELECT jsonb_build_object('channel',channel_name,'start',lo,'end',hi,'minutes',round(secs/60.0)) FROM longest),
  'distinct_channels', (SELECT count(DISTINCT channel_id) FROM s),
  'top_channels', (SELECT coalesce(jsonb_agg(to_jsonb(by_channel) ORDER BY minutes DESC),'[]') FROM by_channel),
  'days_in_voice', (SELECT count(*) FROM by_day),
  'longest_voice_streak', (SELECT jsonb_build_object('days',len,'from',first_day,'to',last_day) FROM streak),
  'top_day', (SELECT jsonb_build_object('date',d,'minutes',minutes) FROM by_day ORDER BY minutes DESC LIMIT 1),
  'minutes_by_month', (SELECT jsonb_object_agg(m,minutes ORDER BY m) FROM by_month),
  'minutes_by_weekday_iso', (SELECT jsonb_object_agg(dow,minutes ORDER BY dow) FROM by_dow),
  'minutes_by_hour', (SELECT jsonb_object_agg(hr,minutes ORDER BY hr) FROM by_hour),
  'night_owl_share_pct_00_05', (SELECT round(100.0*sum(minutes) FILTER (WHERE hr<5)/nullif(sum(minutes),0),1) FROM by_hour),
  'distinct_people_met', (SELECT count(*) FROM buddy_tot),
  'solo_minutes', (SELECT round(((SELECT secs FROM tot) - coalesce((SELECT sum(extract(epoch FROM upper(r)-lower(r))) FROM unnest((SELECT range_agg(tstzrange(lo,hi,'[)')) FROM inter WHERE hi>lo)) r),0))/60.0)),
  'top_buddies', (SELECT coalesce(jsonb_agg(to_jsonb(buddies) ORDER BY minutes DESC),'[]') FROM buddies)
));
