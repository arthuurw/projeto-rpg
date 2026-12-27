-- They fell and woke up in town while their owner was away, who has not been told yet.
ALTER TABLE character ADD COLUMN fell_away boolean NOT NULL DEFAULT false;
