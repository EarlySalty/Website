CREATE TABLE website_wrapped.twitch_channels (
    discord_id BIGINT NOT NULL,
    year INTEGER NOT NULL,
    login TEXT NOT NULL,
    channels JSONB NOT NULL,
    computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (discord_id, year)
);

CREATE INDEX twitch_channels_computed_at_idx ON website_wrapped.twitch_channels (computed_at);
