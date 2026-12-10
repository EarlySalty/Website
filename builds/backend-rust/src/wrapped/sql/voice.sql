WITH b AS (
  SELECT make_timestamptz($2, 1, 1, 0, 0, 0, 'Europe/Berlin') lo,
         least(now(), make_timestamptz($2 + 1, 1, 1, 0, 0, 0, 'Europe/Berlin')) hi
),
s AS (
  SELECT v.id, v.channel_id, v.channel_name, greatest(v.started_at, b.lo) lo, least(v.ended_at, b.hi) hi
  FROM activity.voice_session_log v, b
  WHERE v.user_id = $1 AND v.guild_id = $3
    AND v.started_at < b.hi AND v.ended_at > b.lo AND v.ended_at > v.started_at
),
merged AS (SELECT unnest(range_agg(tstzrange(lo, hi, '[)'))) r FROM s),
tot AS (SELECT sum(extract(epoch FROM upper(r) - lower(r)))::bigint secs FROM merged),
longest AS (
  SELECT CASE WHEN channel_id = ANY($4) THEN NULL ELSE channel_name END channel, lo,
         extract(epoch FROM hi - lo)::bigint secs
  FROM s ORDER BY hi - lo DESC LIMIT 1
),
chname AS (
  SELECT DISTINCT ON (channel_id) channel_id, channel_name FROM activity.voice_session_log
  WHERE guild_id = $3 AND channel_name IS NOT NULL ORDER BY channel_id, started_at DESC
),
by_channel AS (
  SELECT coalesce(c.channel_name, 'Unbekannter Kanal') AS name,
         round(sum(extract(epoch FROM s.hi - s.lo)) / 60)::bigint minutes
  FROM s LEFT JOIN chname c USING (channel_id)
  WHERE s.channel_id IS NOT NULL AND s.channel_id <> ALL($4)
  GROUP BY 1 ORDER BY minutes DESC LIMIT 5
),
hours AS (
  SELECT h, extract(epoch FROM least(upper(r), h + interval '1 hour') - greatest(lower(r), h)) secs
  FROM merged, generate_series(date_trunc('hour', lower(r)), upper(r), interval '1 hour') h
  WHERE least(upper(r), h + interval '1 hour') > greatest(lower(r), h)
),
by_month AS (SELECT to_char(h, 'YYYY-MM') m, round(sum(secs) / 60)::bigint minutes FROM hours GROUP BY 1),
by_dow AS (SELECT extract(isodow FROM h)::int dow, round(sum(secs) / 60)::bigint minutes FROM hours GROUP BY 1),
by_hour AS (SELECT extract(hour FROM h)::int hr, round(sum(secs) / 60)::bigint minutes FROM hours GROUP BY 1),
by_day AS (SELECT h::date d FROM hours GROUP BY 1),
inter AS (
  SELECT o.user_id, greatest(s.lo, o.started_at) lo, least(s.hi, o.ended_at) hi
  FROM s JOIN activity.voice_session_log o
    ON o.channel_id = s.channel_id AND o.guild_id = $3 AND o.user_id <> $1
   AND o.started_at < s.hi AND o.ended_at > s.lo AND o.ended_at > o.started_at
  WHERE NOT EXISTS (SELECT 1 FROM core.user_privacy p WHERE p.user_id = o.user_id AND (p.opted_out OR p.deleted_at IS NOT NULL))
    AND NOT EXISTS (SELECT 1 FROM activity.guild_member_directory x WHERE x.user_id = o.user_id AND x.guild_id = $3 AND x.is_bot)
),
buddy_tot AS (
  SELECT user_id, (SELECT sum(extract(epoch FROM upper(r) - lower(r))) FROM unnest(range_agg(tstzrange(lo, hi, '[)'))) r) secs,
         count(*) shared_sessions
  FROM inter WHERE hi > lo GROUP BY user_id
),
buddies AS (
  SELECT t.user_id,
         coalesce(nullif(u.global_name, ''), nullif(u.username, ''),
                  (SELECT v.display_name FROM activity.voice_session_log v WHERE v.user_id = t.user_id ORDER BY started_at DESC LIMIT 1),
                  'Unbekannt') AS name,
         u.avatar, round(t.secs / 60)::bigint minutes, t.shared_sessions
  FROM buddy_tot t LEFT JOIN core.users u ON u.discord_id = t.user_id
  ORDER BY t.secs DESC, t.user_id LIMIT 10
),
streak_days AS (SELECT d, d - (row_number() OVER (ORDER BY d))::int grp FROM by_day),
streak AS (SELECT count(*) len FROM streak_days GROUP BY grp ORDER BY len DESC LIMIT 1)
SELECT jsonb_build_object(
  'sessions', (SELECT count(*) FROM s),
  'total_minutes', (SELECT round(secs / 60.0) FROM tot),
  'longest', (SELECT jsonb_build_object('channel', channel, 'date', lo::date, 'minutes', round(secs / 60.0)) FROM longest),
  'top_channels', (SELECT coalesce(jsonb_agg(to_jsonb(by_channel) ORDER BY minutes DESC), '[]') FROM by_channel),
  'days', (SELECT count(*) FROM by_day),
  'streak_days', (SELECT len FROM streak),
  'minutes_by_month', (SELECT jsonb_object_agg(m, minutes ORDER BY m) FROM by_month),
  'minutes_by_weekday_iso', (SELECT jsonb_object_agg(dow, minutes ORDER BY dow) FROM by_dow),
  'minutes_by_hour', (SELECT jsonb_object_agg(hr, minutes ORDER BY hr) FROM by_hour),
  'distinct_people', (SELECT count(*) FROM buddy_tot),
  'buddies', (SELECT coalesce(jsonb_agg(to_jsonb(buddies) ORDER BY minutes DESC, user_id), '[]') FROM buddies)
)
