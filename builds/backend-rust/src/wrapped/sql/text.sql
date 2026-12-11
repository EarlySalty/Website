WITH b AS (
  SELECT d.lo, d.hi, d.ye,
         coalesce((SELECT min(e.occurred_at) FROM activity.message_metadata_events e WHERE e.guild_id = $3) <= d.lo + interval '1 day', false)
         AND EXISTS (SELECT 1 FROM activity.message_archive_backfill k WHERE k.guild_id = $3)
         AND NOT EXISTS (SELECT 1 FROM activity.message_archive_backfill k WHERE k.guild_id = $3 AND k.completed_at IS NULL) cov
  FROM (SELECT make_timestamptz($2, 1, 1, 0, 0, 0, 'Europe/Berlin') lo,
               least(now(), make_timestamptz($2 + 1, 1, 1, 0, 0, 0, 'Europe/Berlin')) hi,
               make_timestamptz($2 + 1, 1, 1, 0, 0, 0, 'Europe/Berlin') ye) d
),
ch AS (
  SELECT DISTINCT ON (channel_id) channel_id, name FROM server_config.live_snapshot_channels
  WHERE guild_id = $3 AND channel_id = ANY($4) ORDER BY channel_id, captured_at DESC
),
m AS (
  SELECT e.occurred_at FROM activity.message_metadata_events e, b
  WHERE e.user_id = $1 AND e.guild_id = $3 AND e.occurred_at >= b.lo AND e.occurred_at < b.hi
),
c AS (
  SELECT t.* FROM activity.text_conversation_log t, b
  WHERE t.user_id = $1 AND t.guild_id = $3 AND t.started_at >= b.lo AND t.started_at < b.hi
),
top_ch AS (
  SELECT ch.name, sum(c.message_count)::bigint messages
  FROM c JOIN ch USING (channel_id) GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 5
),
conv_month AS (SELECT to_char(started_at, 'YYYY-MM') mo, sum(message_count)::bigint n FROM c GROUP BY 1),
day_n AS (
  SELECT d FROM (
    SELECT started_at::date d FROM c
    UNION ALL SELECT occurred_at::date FROM m WHERE occurred_at < (SELECT coalesce(min(started_at), 'infinity') FROM c)
  ) x GROUP BY d
),
co AS (
  SELECT (jsonb_array_elements_text(c.co_participant_ids))::bigint user_id, c.id FROM c
  WHERE jsonb_typeof(c.co_participant_ids) = 'array'
),
text_buddies AS (
  SELECT co.user_id, coalesce(nullif(u.global_name, ''), nullif(u.username, ''), 'Unbekannt') name,
         u.avatar, count(DISTINCT co.id) conversations
  FROM co LEFT JOIN core.users u ON u.discord_id = co.user_id
  WHERE co.user_id <> $1
    AND NOT EXISTS (SELECT 1 FROM core.user_privacy p WHERE p.user_id = co.user_id AND (p.opted_out OR p.deleted_at IS NOT NULL))
    AND NOT EXISTS (SELECT 1 FROM activity.guild_member_directory x WHERE x.user_id = co.user_id AND x.guild_id = $3 AND x.is_bot)
  GROUP BY co.user_id, u.global_name, u.username, u.avatar ORDER BY 4 DESC, 2 LIMIT 5
)
SELECT jsonb_build_object(
  'messages', (SELECT CASE WHEN b.cov THEN
                  (SELECT count(*) FROM activity.message_metadata_events e
                   WHERE e.user_id = $1 AND e.guild_id = $3 AND e.occurred_at >= b.lo AND e.occurred_at < b.hi)
                ELSE
                  (SELECT CASE WHEN sum(a.message_count) IS NULL THEN NULL
                          ELSE greatest(sum(a.message_count) - (SELECT count(*) FROM activity.message_metadata_events e
                                                                 WHERE e.user_id = $1 AND e.guild_id = $3 AND e.occurred_at >= b.ye), 0) END
                   FROM activity.message_activity a
                   WHERE a.user_id = $1 AND a.guild_id = $3 AND coalesce(a.first_message_at, a.last_message_at, b.lo) < b.ye)
                END FROM b),
  'messages_by_month', (SELECT jsonb_object_agg(mo, n ORDER BY mo) FROM conv_month),
  'top_channels', (SELECT coalesce(jsonb_agg(to_jsonb(top_ch) ORDER BY messages DESC, name), '[]') FROM top_ch),
  'buddies', (SELECT coalesce(jsonb_agg(to_jsonb(text_buddies) ORDER BY conversations DESC, name), '[]') FROM text_buddies),
  'active_days', (SELECT count(*) FROM day_n)
)
