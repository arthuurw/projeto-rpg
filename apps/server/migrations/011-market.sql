-- What is offered in the market. An offer keeps what it was given until it is bought, and what came of it
-- until its owner collects it.
CREATE TABLE market_offer (
  id uuid PRIMARY KEY,
  character_id bigint NOT NULL REFERENCES character (id),
  side text NOT NULL CHECK (side IN ('buy', 'sell')),
  item text NOT NULL,
  price bigint NOT NULL CHECK (price > 0),
  quantity bigint NOT NULL CHECK (quantity > 0),
  remaining bigint NOT NULL CHECK (remaining >= 0),
  items bigint NOT NULL DEFAULT 0 CHECK (items >= 0),
  coins bigint NOT NULL DEFAULT 0 CHECK (coins >= 0),
  -- Gold a sale has brought in, and what of it has gone as tax.
  gross bigint NOT NULL DEFAULT 0,
  tax bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX market_offer_book ON market_offer (item, side, price) WHERE remaining > 0;
CREATE INDEX market_offer_owner ON market_offer (character_id) WHERE remaining > 0 OR items > 0 OR coins > 0;

CREATE TABLE market_trade (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  buy_id uuid NOT NULL REFERENCES market_offer (id),
  sell_id uuid NOT NULL REFERENCES market_offer (id),
  quantity bigint NOT NULL CHECK (quantity > 0),
  price bigint NOT NULL CHECK (price > 0),
  tax bigint NOT NULL CHECK (tax >= 0),
  at timestamptz NOT NULL DEFAULT now()
);

-- Born closed: opening it to players is for whoever runs the game.
INSERT INTO switch (name, off) VALUES ('market', true);
