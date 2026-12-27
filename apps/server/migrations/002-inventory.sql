-- Grows each time a server takes over. One that comes back after an outage and finds another number
-- knows that someone else operated meanwhile, and that what it remembers is no longer worth saving.
CREATE TABLE server_epoch (
  only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
  epoch bigint NOT NULL
);
INSERT INTO server_epoch (epoch) VALUES (0);

CREATE TABLE item_stack (
  character_id bigint NOT NULL REFERENCES character (id),
  place text NOT NULL CHECK (place IN ('inventory', 'equipment', 'bank')),
  position integer NOT NULL CHECK (position >= 0),
  item text NOT NULL,
  quantity bigint NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (character_id, place, position)
);

-- Every creation, move and destruction of value (D8). Rows are only ever added.
CREATE TABLE value_ledger (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Same for all the lines of one change of hands.
  change_id uuid NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL,
  from_kind text NOT NULL,
  from_id text,
  to_kind text NOT NULL,
  to_id text,
  item text NOT NULL,
  quantity bigint NOT NULL CHECK (quantity > 0),
  -- For what comes off the ground: what put it there.
  origin uuid
);
CREATE INDEX value_ledger_change ON value_ledger (change_id);
CREATE INDEX value_ledger_from ON value_ledger (from_id, item) WHERE from_kind = 'character';
CREATE INDEX value_ledger_to ON value_ledger (to_id, item) WHERE to_kind = 'character';
-- What lies on the ground can be picked up once.
CREATE UNIQUE INDEX value_ledger_picked_once ON value_ledger (origin) WHERE reason = 'pick_up';

CREATE FUNCTION refuse_ledger_edit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'the ledger is never edited';
END $$;
CREATE TRIGGER value_ledger_append_only BEFORE UPDATE OR DELETE ON value_ledger
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_ledger_edit();
