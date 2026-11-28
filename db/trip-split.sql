BEGIN;

CREATE TABLE IF NOT EXISTS trip_split_groups (
  id uuid PRIMARY KEY,
  token_hash text NOT NULL CHECK (length(token_hash) = 64),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 70),
  people text[] NOT NULL CHECK (cardinality(people) = 4),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS trip_split_entries (
  group_id uuid NOT NULL REFERENCES trip_split_groups(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('expense', 'transfer')),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 100),
  currency text NOT NULL CHECK (currency IN ('MXN', 'USD', 'CNY', 'TWD', 'JPY', 'KRW', 'IDR')),
  amount bigint CHECK (amount BETWEEN 1 AND 100000000000000),
  payer smallint NOT NULL CHECK (payer BETWEEN 0 AND 3),
  members smallint[] NOT NULL CHECK (
    cardinality(members) BETWEEN 1 AND 4 AND members <@ ARRAY[0,1,2,3]::smallint[]
  ),
  items jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(items) = 'array'),
  day date NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'confirmed')),
  receipt bytea CHECK (octet_length(receipt) <= 650000),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, id),
  CHECK (status <> 'confirmed' OR amount IS NOT NULL),
  CHECK (kind <> 'transfer' OR (
    status = 'confirmed' AND cardinality(members) = 1 AND members[1] <> payer AND receipt IS NULL
  ))
);

CREATE INDEX IF NOT EXISTS trip_split_entry_order
  ON trip_split_entries(group_id, day DESC, created_at DESC);

-- Upgrade older tables: more currencies, and room for large amounts (e.g. rupiah).
ALTER TABLE trip_split_entries DROP CONSTRAINT IF EXISTS trip_split_entries_currency_check;
ALTER TABLE trip_split_entries ADD CONSTRAINT trip_split_entries_currency_check
  CHECK (currency IN ('MXN', 'USD', 'CNY', 'TWD', 'JPY', 'KRW', 'IDR'));
ALTER TABLE trip_split_entries DROP CONSTRAINT IF EXISTS trip_split_entries_amount_check;
ALTER TABLE trip_split_entries ALTER COLUMN amount TYPE bigint;
ALTER TABLE trip_split_entries ADD CONSTRAINT trip_split_entries_amount_check
  CHECK (amount BETWEEN 1 AND 100000000000000);

COMMIT;
