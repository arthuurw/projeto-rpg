-- What people said, only to look into reports; erased after 30 days.
CREATE TABLE chat_message (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  character_id bigint NOT NULL REFERENCES character (id),
  x integer NOT NULL,
  y integer NOT NULL,
  text text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_message_at ON chat_message (at);
CREATE INDEX chat_message_author ON chat_message (character_id, at);

CREATE TABLE player_report (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reporter_id bigint NOT NULL REFERENCES character (id),
  target_id bigint NOT NULL REFERENCES character (id),
  reason text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX player_report_at ON player_report (at);

-- On the account, so that another character would not get around it.
CREATE TABLE sanction (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id bigint NOT NULL REFERENCES account (id),
  kind text NOT NULL CHECK (kind IN ('mute', 'ban')),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Null for one with no end.
  expires_at timestamptz,
  -- Set when it is taken back before its time.
  lifted_at timestamptz
);
CREATE INDEX sanction_account ON sanction (account_id) WHERE lifted_at IS NULL;
