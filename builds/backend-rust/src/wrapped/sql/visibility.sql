WITH latest AS (
  SELECT DISTINCT ON (c.channel_id) c.channel_id, c.snapshot_id
  FROM server_config.live_snapshot_channels c
  WHERE c.guild_id = $1
  ORDER BY c.channel_id, c.captured_at DESC
),
everyone AS (
  SELECT r.snapshot_id, r.permissions_bitmask AS base
  FROM server_config.live_snapshot_roles r
  WHERE r.guild_id = $1 AND r.role_id = $1
)
SELECT l.channel_id,
       coalesce(((e.base & ~coalesce(o.deny_bits, 0)) | coalesce(o.allow_bits, 0)) & 1024 <> 0, false) AS visible
FROM latest l
LEFT JOIN everyone e ON e.snapshot_id = l.snapshot_id
LEFT JOIN server_config.live_snapshot_permission_overwrites o
  ON o.snapshot_id = l.snapshot_id AND o.channel_id = l.channel_id
 AND o.target_type = 'role' AND o.target_id = $1
