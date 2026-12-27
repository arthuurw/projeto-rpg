-- What people think of the game. Never next to their name: the report only reads the answers.
CREATE TABLE feedback (
  account_id bigint NOT NULL REFERENCES account (id),
  -- Where the players are, not in UTC.
  day date NOT NULL,
  fun smallint CHECK (fun BETWEEN 1 AND 5),
  will_return text CHECK (will_return IN ('yes', 'maybe', 'no')),
  liked text CHECK (char_length(liked) BETWEEN 1 AND 1000),
  disliked text CHECK (char_length(disliked) BETWEEN 1 AND 1000),
  -- Of the game they last played, which may be older than the one in operation.
  version text NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, day),
  CHECK (num_nonnulls(fun, will_return, liked, disliked) > 0)
);

-- The last day somebody preferred not to be asked.
ALTER TABLE account ADD COLUMN feedback_declined_on date;

-- Empty in sessions from before this.
ALTER TABLE play_session ADD COLUMN version text;
