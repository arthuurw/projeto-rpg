CREATE TABLE character_skill (
  character_id bigint NOT NULL REFERENCES character (id),
  skill text NOT NULL,
  xp bigint NOT NULL CHECK (xp >= 0),
  PRIMARY KEY (character_id, skill)
);

-- Things the running version does not know, kept for one that does.
ALTER TABLE item_stack DROP CONSTRAINT item_stack_place_check;
ALTER TABLE item_stack ADD CONSTRAINT item_stack_place_check
  CHECK (place IN ('inventory', 'equipment', 'bank', 'shelved'));
