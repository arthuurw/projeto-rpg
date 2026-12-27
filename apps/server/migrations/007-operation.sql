-- Numbers of each day, with nobody in them.
CREATE TABLE daily_stat (
  day date NOT NULL,
  kind text NOT NULL,
  -- What the number is about, such as a monster or a skill; empty for the whole game.
  key text NOT NULL DEFAULT '',
  value bigint NOT NULL,
  PRIMARY KEY (day, kind, key)
);

-- Parts of the game that can be turned off without a new version.
CREATE TABLE switch (
  name text PRIMARY KEY,
  off boolean NOT NULL DEFAULT false
);
INSERT INTO switch (name) VALUES ('entrance'), ('trades');

-- When the game is going to stop, for the players to be told; null for no plans.
CREATE TABLE maintenance (
  only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
  at timestamptz
);
INSERT INTO maintenance (at) VALUES (NULL);

-- Whether the last server to operate wrote everyone down before it stopped.
ALTER TABLE server_epoch ADD COLUMN stopped_clean boolean NOT NULL DEFAULT false;
