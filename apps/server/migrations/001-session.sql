CREATE TABLE account (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provider text NOT NULL,
  provider_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_id)
);

CREATE TABLE login_session (
  token_hash bytea PRIMARY KEY,
  account_id bigint NOT NULL REFERENCES account (id),
  expires_at timestamptz NOT NULL
);
CREATE INDEX login_session_account ON login_session (account_id);

CREATE TABLE character (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id bigint NOT NULL UNIQUE REFERENCES account (id),
  name text NOT NULL,
  name_key text NOT NULL UNIQUE,
  -- Null until the character has been in the world.
  x integer,
  y integer,
  version bigint NOT NULL DEFAULT 0,
  saved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE play_session (
  id uuid PRIMARY KEY,
  character_id bigint NOT NULL REFERENCES character (id),
  started_at timestamptz NOT NULL,
  ended_at timestamptz
);
CREATE INDEX play_session_character ON play_session (character_id);
CREATE INDEX play_session_open ON play_session (character_id) WHERE ended_at IS NULL;
