CREATE TABLE quest_progress (
  character_id bigint NOT NULL REFERENCES character (id),
  quest text NOT NULL,
  -- Id of the step, or 'done'; ids are never reused (D5).
  step text NOT NULL,
  count integer NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (character_id, quest)
);
