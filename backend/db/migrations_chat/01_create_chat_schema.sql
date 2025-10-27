BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto; -- gen_random_uuid()

-- =========================
-- Enums
-- =========================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'chat_type') THEN
    CREATE TYPE chat_type AS ENUM ('dm', 'group');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'content_type') THEN
    CREATE TYPE content_type AS ENUM ('text', 'system');
  END IF;
END $$;

-- =========================
-- Trigger for updated_at
-- =========================
CREATE OR REPLACE FUNCTION trg_set_updated_at() RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- =========================
-- CHATS
-- =========================
CREATE TABLE IF NOT EXISTS chat (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  type       chat_type NOT NULL,
  title      TEXT,
  avatar_url TEXT,
  
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS chats_set_updated_at ON chat;
CREATE TRIGGER chats_set_updated_at
  BEFORE UPDATE ON chat
  FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- Ensure DM chats do not have title or avatar_url
CREATE OR REPLACE FUNCTION enforce_dm_integrity() RETURNS trigger AS $$
BEGIN
  IF NEW.type = 'dm' THEN
    NEW.title := NULL;
    NEW.avatar_url := NULL;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_chat_dm_integrity ON chat;
CREATE TRIGGER trg_chat_dm_integrity
  BEFORE INSERT OR UPDATE ON chat
  FOR EACH ROW EXECUTE FUNCTION enforce_dm_integrity();

-- =========================
-- CHAT MEMBERS
-- =========================
CREATE TABLE IF NOT EXISTS chat_member (
  chat_id   UUID NOT NULL REFERENCES chat(id) ON DELETE CASCADE,
  user_id   UUID NOT NULL,

  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  left_at   TIMESTAMPTZ,

  PRIMARY KEY (chat_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_members_chat ON chat_member(chat_id);
CREATE INDEX IF NOT EXISTS idx_chat_members_user ON chat_member(user_id);

-- =========================
-- MESSAGES
-- =========================
CREATE TABLE IF NOT EXISTS message (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id     UUID NOT NULL REFERENCES chat(id) ON DELETE CASCADE,
  sender_id   UUID,

  body        TEXT,
  content_type content_type NOT NULL DEFAULT 'text',

  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  edited_at   TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_messages_chat_time ON message(chat_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_sender ON message(sender_id);

-- =========================
-- MESSAGE STATUS
-- =========================
CREATE TABLE IF NOT EXISTS message_status (
  message_id  UUID NOT NULL REFERENCES message(id) ON DELETE CASCADE,
  receiver_id UUID NOT NULL,

  read       BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ,

  PRIMARY KEY (message_id, receiver_id)
);

CREATE INDEX IF NOT EXISTS idx_msg_status_receiver_read ON message_status(receiver_id, read);
CREATE INDEX IF NOT EXISTS idx_msg_status_message ON message_status(message_id);

COMMIT;