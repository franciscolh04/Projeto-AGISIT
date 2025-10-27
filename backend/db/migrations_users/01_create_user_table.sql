BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto; -- gen_random_uuid()

-- =========================
-- Trigger for updated_at
-- =========================
CREATE OR REPLACE FUNCTION trg_set_updated_at() RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- =========================
-- USERS
-- =========================
CREATE TABLE IF NOT EXISTS "user" (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  keycloak_user_id UUID UNIQUE NOT NULL,

  username   TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  email      TEXT,
  avatar_url TEXT,
  about      TEXT,

  last_seen  TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS users_set_updated_at ON "user";
CREATE TRIGGER users_set_updated_at
  BEFORE UPDATE ON "user"
  FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

COMMIT;