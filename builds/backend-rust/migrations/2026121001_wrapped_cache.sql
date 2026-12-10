CREATE SCHEMA IF NOT EXISTS website_wrapped;

CREATE TABLE website_wrapped.payloads (
    discord_id BIGINT NOT NULL,
    year INTEGER NOT NULL,
    payload JSONB NOT NULL,
    person_ids BIGINT[] NOT NULL DEFAULT '{}',
    computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (discord_id, year)
);

CREATE INDEX payloads_computed_at_idx ON website_wrapped.payloads (computed_at);

CREATE TABLE website_wrapped.community (
    year INTEGER PRIMARY KEY,
    payload JSONB NOT NULL,
    computed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE website_wrapped.match_history (
    account_id BIGINT NOT NULL,
    year INTEGER NOT NULL,
    matches JSONB NOT NULL,
    fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (account_id, year)
);

CREATE INDEX match_history_fetched_at_idx ON website_wrapped.match_history (fetched_at);
