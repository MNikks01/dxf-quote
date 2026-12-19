CREATE TABLE api_keys (
  id          bigserial PRIMARY KEY,
  name        text NOT NULL,
  key_hash    char(64) NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at  timestamptz
);

-- One shop per API key: its price book, and the number its next quote gets.
CREATE TABLE shops (
  api_key_id   bigint PRIMARY KEY REFERENCES api_keys (id) ON DELETE CASCADE,
  book         jsonb NOT NULL,
  next_number  integer NOT NULL DEFAULT 1,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE quotes (
  -- Random, because the buyer's link is built from it.
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  api_key_id      bigint NOT NULL REFERENCES api_keys (id) ON DELETE CASCADE,
  number          integer NOT NULL,
  status          text NOT NULL CHECK (status IN ('review', 'priced', 'accepted', 'done')),
  file_name       text NOT NULL,
  dxf             text NOT NULL,
  part            jsonb,
  problems        jsonb NOT NULL,
  notes           jsonb NOT NULL,
  material        text NOT NULL,
  thickness_mm    double precision NOT NULL,
  quantity        integer NOT NULL CHECK (quantity > 0),
  -- Copied when the quote is made, so a later change to the price book does not change it.
  price           jsonb,
  costs           jsonb,
  steps           jsonb NOT NULL,
  machine_minutes double precision,
  -- Set only when a person priced it; otherwise the time follows from the machine's queue.
  lead_days       integer,
  valid_until     date,
  buyer_name      text,
  buyer_email     text,
  accepted_at     timestamptz,
  ready_by        date,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (api_key_id, number),
  CHECK (status = 'review' OR (price IS NOT NULL AND valid_until IS NOT NULL)),
  CHECK (status IN ('review', 'priced') OR (ready_by IS NOT NULL AND accepted_at IS NOT NULL))
);
CREATE INDEX quotes_status_idx ON quotes (api_key_id, status, number DESC);
-- The machine's queue: every accepted order that is not done.
CREATE INDEX quotes_queue_idx ON quotes (api_key_id) INCLUDE (machine_minutes) WHERE status = 'accepted';

CREATE TABLE idempotency_keys (
  api_key_id    bigint NOT NULL REFERENCES api_keys (id) ON DELETE CASCADE,
  key           text NOT NULL,
  request_hash  char(64) NOT NULL,
  status_code   integer,
  response      jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (api_key_id, key)
);
CREATE INDEX idempotency_keys_created_idx ON idempotency_keys (created_at);
