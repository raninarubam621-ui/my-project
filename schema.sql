CREATE TABLE IF NOT EXISTS accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role TEXT NOT NULL CHECK (role IN ('customer', 'rider')),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  password_salt BYTEA NOT NULL,
  password_hash BYTEA NOT NULL,
  password_iterations INTEGER NOT NULL CHECK (password_iterations >= 100000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (role, email),
  UNIQUE (role, phone)
);

CREATE TABLE IF NOT EXISTS auth_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id UUID REFERENCES accounts(id) ON DELETE SET NULL,
  role TEXT NOT NULL CHECK (role IN ('customer', 'rider')),
  event_type TEXT NOT NULL CHECK (event_type IN ('signup', 'login', 'logout')),
  identifier TEXT NOT NULL,
  succeeded BOOLEAN NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS auth_events_occurred_at_idx ON auth_events (occurred_at DESC);
CREATE INDEX IF NOT EXISTS auth_events_account_id_idx ON auth_events (account_id);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash BYTEA PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS auth_sessions_expires_at_idx ON auth_sessions (expires_at);

CREATE TABLE IF NOT EXISTS otp_challenges (
  id UUID PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('customer', 'rider')),
  purpose TEXT NOT NULL CHECK (purpose IN ('signup', 'login')),
  phone TEXT NOT NULL,
  email TEXT,
  code_hash BYTEA NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  registered_at TIMESTAMPTZ
);

ALTER TABLE otp_challenges ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE otp_challenges ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE otp_challenges ADD COLUMN IF NOT EXISTS registered_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS otp_challenges_phone_created_at_idx
  ON otp_challenges (role, phone, created_at DESC);
CREATE INDEX IF NOT EXISTS otp_challenges_expires_at_idx ON otp_challenges (expires_at);

CREATE TABLE IF NOT EXISTS customer_orders (
  id UUID PRIMARY KEY,
  account_id UUID REFERENCES accounts(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT,
  customer_phone TEXT NOT NULL,
  delivery_address TEXT NOT NULL,
  delivery_details JSONB NOT NULL DEFAULT '{}'::jsonb,
  items JSONB NOT NULL,
  subtotal_paise INTEGER NOT NULL CHECK (subtotal_paise >= 0),
  delivery_fee_paise INTEGER NOT NULL CHECK (delivery_fee_paise >= 0),
  total_paise INTEGER NOT NULL CHECK (total_paise > 0),
  payment_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (payment_status IN ('pending', 'paid', 'failed', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS customer_orders_account_created_at_idx
  ON customer_orders (account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES customer_orders(id) ON DELETE CASCADE,
  reference TEXT NOT NULL UNIQUE,
  merchant_vpa TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'failed')),
  provider_transaction_id TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS payment_transactions_created_at_idx
  ON payment_transactions (created_at DESC);
