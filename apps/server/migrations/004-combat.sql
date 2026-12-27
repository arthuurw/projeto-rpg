ALTER TABLE character
  -- Null for whole; zero for a death still to be seen to.
  ADD COLUMN health integer CHECK (health >= 0),
  ADD COLUMN combat_style text NOT NULL DEFAULT 'attack';

-- What someone left where they died; only they can open it.
CREATE TABLE grave (
  -- The change that made it.
  id uuid PRIMARY KEY,
  character_id bigint NOT NULL REFERENCES character (id),
  x integer NOT NULL,
  y integer NOT NULL,
  died_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX grave_character ON grave (character_id);

CREATE TABLE grave_item (
  grave_id uuid NOT NULL REFERENCES grave (id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position >= 0),
  item text NOT NULL,
  quantity bigint NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (grave_id, position)
);

-- Last time a server was known to be in operation: time stopped does not count for the graves.
ALTER TABLE server_epoch ADD COLUMN seen_at timestamptz;
