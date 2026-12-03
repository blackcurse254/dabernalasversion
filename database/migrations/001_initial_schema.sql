CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  phone text NOT NULL UNIQUE,
  name text NOT NULL,
  username text NOT NULL UNIQUE,
  avatar text NOT NULL DEFAULT '',
  balance bigint NOT NULL DEFAULT 0 CHECK (balance >= 0),
  spins_left integer NOT NULL DEFAULT 0 CHECK (spins_left >= 0),
  is_banned boolean NOT NULL DEFAULT false,
  stats jsonb NOT NULL DEFAULT '{"gamesPlayed":0,"wins":0,"totalWon":0,"lineWins":0}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admins (
  id text PRIMARY KEY,
  phone text NOT NULL UNIQUE,
  username text NOT NULL UNIQUE,
  name text NOT NULL,
  password_hash text,
  password_salt text,
  is_super_admin boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

CREATE TABLE IF NOT EXISTS rooms (
  id text PRIMARY KEY,
  name text NOT NULL,
  card_price bigint NOT NULL CHECK (card_price >= 0),
  max_cards integer NOT NULL CHECK (max_cards > 0),
  line1_prize bigint NOT NULL DEFAULT 0,
  line2_prize bigint NOT NULL DEFAULT 0,
  tombola_prize bigint NOT NULL DEFAULT 0,
  status text NOT NULL CHECK (status IN ('waiting', 'playing', 'ended')),
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tickets (
  id text PRIMARY KEY,
  room_id text NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id),
  matrix jsonb NOT NULL,
  marked jsonb NOT NULL,
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tickets_room_id_idx ON tickets(room_id);
CREATE INDEX IF NOT EXISTS tickets_user_id_idx ON tickets(user_id);

CREATE TABLE IF NOT EXISTS transactions (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id),
  type text NOT NULL,
  amount bigint NOT NULL,
  status text NOT NULL CHECK (status IN ('successful', 'pending', 'failed')),
  tracking_code text NOT NULL UNIQUE,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS transactions_user_created_idx ON transactions(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS site_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  settings jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS room_chat_messages (
  id text PRIMARY KEY,
  room_id text NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  user_name text NOT NULL,
  message text NOT NULL CHECK (char_length(message) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS room_chat_messages_room_created_idx ON room_chat_messages(room_id, created_at DESC);

CREATE TABLE IF NOT EXISTS otp_challenges (
  phone text PRIMARY KEY,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
