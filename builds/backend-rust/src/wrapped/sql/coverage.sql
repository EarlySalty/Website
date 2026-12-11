SELECT coalesce((SELECT min(e.occurred_at) FROM activity.message_metadata_events e WHERE e.guild_id = $2)
                <= make_timestamptz($1, 1, 1, 0, 0, 0, 'Europe/Berlin') + interval '1 day', false)
       AND EXISTS (SELECT 1 FROM activity.message_archive_backfill k WHERE k.guild_id = $2)
       AND NOT EXISTS (SELECT 1 FROM activity.message_archive_backfill k WHERE k.guild_id = $2 AND k.completed_at IS NULL)
