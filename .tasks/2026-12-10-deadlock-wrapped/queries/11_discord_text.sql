-- Wrapped: Discord text (message metadata only, no content) for one member, one year.
-- Params: :discord_id, :year, :guild. Read-only.
-- Coverage caveats (as of 2026-12):
--   activity.message_metadata_events  : per-message metadata, only from 2026-07-02
--   activity.text_conversation_log    : per-conversation counts (message_count, co_participant_ids), from 2026-04-17
--   activity.message_activity         : running counter per user since 2025-12-29 (not year-clipped)
-- Channel names from the newest server_config.live_snapshot_channels entry.
\if :{?year} \else \set year 2026 \endif
\if :{?guild} \else \set guild 1289721245281292288 \endif
WITH b AS (
  SELECT make_timestamptz(:year,1,1,0,0,0,'Europe/Berlin') lo,
         least(now(), make_timestamptz(:year+1,1,1,0,0,0,'Europe/Berlin')) hi
),
ch AS (
  SELECT DISTINCT ON (channel_id) channel_id, name FROM server_config.live_snapshot_channels
  WHERE guild_id=:guild ORDER BY channel_id, captured_at DESC
),
m AS (  -- per-message metadata
  SELECT e.* FROM activity.message_metadata_events e, b
  WHERE e.user_id=:discord_id AND e.guild_id=:guild AND e.occurred_at>=b.lo AND e.occurred_at<b.hi
),
c AS (  -- conversation log
  SELECT t.* FROM activity.text_conversation_log t, b
  WHERE t.user_id=:discord_id AND t.guild_id=:guild AND t.started_at>=b.lo AND t.started_at<b.hi
),
top_ch_conv AS (
  SELECT coalesce(ch.name,'Unbekannter Kanal') name, sum(c.message_count)::bigint messages
  FROM c LEFT JOIN ch USING (channel_id) GROUP BY 1 ORDER BY 2 DESC LIMIT 10
),
top_ch_meta AS (
  SELECT coalesce(ch.name,'Unbekannter Kanal') name, count(*) messages
  FROM m LEFT JOIN ch USING (channel_id) GROUP BY 1 ORDER BY 2 DESC LIMIT 10
),
conv_month AS (SELECT to_char(started_at,'YYYY-MM') mo, sum(message_count)::bigint n FROM c GROUP BY 1),
meta_month AS (SELECT to_char(occurred_at,'YYYY-MM') mo, count(*) n FROM m GROUP BY 1),
meta_hour AS (SELECT extract(hour FROM occurred_at)::int hr, count(*) n FROM m GROUP BY 1),
meta_dow AS (SELECT extract(isodow FROM occurred_at)::int dow, count(*) n FROM m GROUP BY 1),
conv_hour AS (SELECT extract(hour FROM started_at)::int hr, sum(message_count)::bigint n FROM c GROUP BY 1),
conv_dow AS (SELECT extract(isodow FROM started_at)::int dow, sum(message_count)::bigint n FROM c GROUP BY 1),
day_n AS (
  SELECT d, sum(n)::bigint n FROM (
    SELECT started_at::date d, message_count n FROM c
    UNION ALL SELECT occurred_at::date, 1 FROM m WHERE occurred_at < (SELECT coalesce(min(started_at),'infinity') FROM c)
  ) x GROUP BY d
),
co AS (  -- text buddies: people in the same conversation window
  SELECT (jsonb_array_elements_text(c.co_participant_ids))::bigint user_id, c.id FROM c
  WHERE jsonb_typeof(c.co_participant_ids)='array'
),
text_buddies AS (
  SELECT coalesce(nullif(u.global_name,''),nullif(u.username,''),'Unbekannt') name,
         CASE WHEN u.avatar ~ '^https?://' THEN u.avatar
              WHEN u.avatar ~ '^(a_)?[0-9a-f]{32}$' THEN 'https://cdn.discordapp.com/avatars/'||co.user_id||'/'||u.avatar||
                   CASE WHEN u.avatar LIKE 'a\_%' THEN '.gif' ELSE '.png' END||'?size=256' END avatar_url,
         count(DISTINCT co.id) shared_conversations
  FROM co LEFT JOIN core.users u ON u.discord_id=co.user_id
  WHERE co.user_id<>:discord_id
    AND NOT EXISTS (SELECT 1 FROM core.user_privacy p WHERE p.user_id=co.user_id AND p.opted_out)
    AND NOT EXISTS (SELECT 1 FROM activity.guild_member_directory x WHERE x.user_id=co.user_id AND x.guild_id=:guild AND x.is_bot)
  GROUP BY 1,2 ORDER BY 3 DESC, 1 LIMIT 10
)
SELECT jsonb_pretty(jsonb_build_object(
  'messages_counter_since_2025_12_29', (SELECT sum(message_count) FROM activity.message_activity WHERE user_id=:discord_id AND guild_id=:guild),
  'conversation_log', jsonb_build_object(
     'coverage_from', (SELECT min(started_at)::date FROM activity.text_conversation_log WHERE guild_id=:guild),
     'messages', (SELECT sum(message_count) FROM c),
     'conversations', (SELECT count(*) FROM c),
     'conversations_with_others', (SELECT count(*) FROM c WHERE jsonb_array_length(co_participant_ids)>0),
     'text_points', (SELECT sum(points) FROM c),
     'messages_by_month', (SELECT jsonb_object_agg(mo,n ORDER BY mo) FROM conv_month),
     'messages_by_hour', (SELECT jsonb_object_agg(hr,n ORDER BY hr) FROM conv_hour),
     'messages_by_weekday_iso', (SELECT jsonb_object_agg(dow,n ORDER BY dow) FROM conv_dow),
     'top_channels', (SELECT coalesce(jsonb_agg(to_jsonb(top_ch_conv) ORDER BY messages DESC),'[]') FROM top_ch_conv),
     'top_text_buddies', (SELECT coalesce(jsonb_agg(to_jsonb(text_buddies) ORDER BY shared_conversations DESC),'[]') FROM text_buddies)
  ),
  'message_metadata', jsonb_build_object(
     'coverage_from', (SELECT min(occurred_at)::date FROM activity.message_metadata_events WHERE guild_id=:guild),
     'messages', (SELECT count(*) FROM m),
     'replies', (SELECT count(*) FILTER (WHERE is_reply) FROM m),
     'with_attachment', (SELECT count(*) FILTER (WHERE has_attachment) FROM m),
     'attachments', (SELECT sum(attachment_count) FROM m),
     'avg_length_chars', (SELECT round(avg(message_length),1) FROM m),
     'total_chars', (SELECT sum(message_length) FROM m),
     'distinct_channels', (SELECT count(DISTINCT channel_id) FROM m),
     'days_active', (SELECT count(DISTINCT occurred_at::date) FROM m),
     'first_message', (SELECT min(occurred_at) FROM m),
     'last_message', (SELECT max(occurred_at) FROM m),
     'messages_by_month', (SELECT jsonb_object_agg(mo,n ORDER BY mo) FROM meta_month),
     'messages_by_hour', (SELECT jsonb_object_agg(hr,n ORDER BY hr) FROM meta_hour),
     'messages_by_weekday_iso', (SELECT jsonb_object_agg(dow,n ORDER BY dow) FROM meta_dow),
     'top_channels', (SELECT coalesce(jsonb_agg(to_jsonb(top_ch_meta) ORDER BY messages DESC),'[]') FROM top_ch_meta)
  ),
  'days_with_messages', (SELECT count(*) FROM day_n),
  'top_message_day', (SELECT jsonb_build_object('date',d,'messages',n) FROM day_n ORDER BY n DESC, d LIMIT 1)
));
