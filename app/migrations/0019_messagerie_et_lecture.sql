-- Messagerie directe 1-à-1, suivi de lecture des fils/conversations, et genre de notification associé.

CREATE TABLE notifications_nouvelle (
  id               TEXT NOT NULL PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  group_id         TEXT REFERENCES groups (id),
  kind             TEXT NOT NULL,
  subject_type     TEXT,
  subject_id       TEXT,
  payload_json     TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  read_at          TEXT,
  email_queued_at  TEXT,
  email_sent_at    TEXT,
  CHECK (json_valid(payload_json)),
  CHECK (kind IN (
    'invitation_received', 'member_joined', 'event_created', 'event_updated',
    'event_cancelled', 'rsvp_going', 'rsvp_declined_maybe', 'poll_opened',
    'poll_closing', 'item_claimed', 'item_unclaimed', 'item_added',
    'task_assigned', 'message_posted', 'direct_message_posted', 'expense_added', 'expense_updated',
    'expense_deleted', 'settlement_created', 'settlement_confirmed', 'accounts_closed',
    'photos_added', 'group_cover_updated'
  )),
  CHECK (subject_type IS NULL OR subject_type IN (
    'group', 'invitation', 'event', 'date_poll', 'shopping_item',
    'event_task', 'thread', 'message', 'direct_message', 'expense', 'settlement', 'album'
  ))
) STRICT;

INSERT INTO notifications_nouvelle (
  id, user_id, group_id, kind, subject_type, subject_id,
  payload_json, created_at, read_at, email_queued_at, email_sent_at
)
SELECT
  id, user_id, group_id, kind, subject_type, subject_id,
  payload_json, created_at, read_at, email_queued_at, email_sent_at
FROM notifications;

DROP TABLE notifications;

ALTER TABLE notifications_nouvelle RENAME TO notifications;

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id, read_at, created_at DESC);

CREATE TABLE direct_conversations (
  id               TEXT NOT NULL PRIMARY KEY,
  user_a_id        TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  user_b_id        TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at       TEXT NOT NULL,
  last_message_at  TEXT,
  CHECK (user_a_id < user_b_id),
  UNIQUE (user_a_id, user_b_id)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_direct_conversations_user_a ON direct_conversations (user_a_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_direct_conversations_user_b ON direct_conversations (user_b_id, last_message_at DESC);

CREATE TABLE direct_messages (
  id               TEXT NOT NULL PRIMARY KEY,
  conversation_id  TEXT NOT NULL REFERENCES direct_conversations (id) ON DELETE CASCADE,
  author_user_id   TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  body             TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  edited_at        TEXT,
  deleted_at       TEXT,
  CHECK (deleted_at IS NOT NULL OR length(body) >= 1)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_direct_messages_conv ON direct_messages (conversation_id, created_at DESC, id DESC);

CREATE TABLE conversation_reads (
  user_id               TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  target_type           TEXT NOT NULL CHECK (target_type IN ('thread', 'direct')),
  target_id             TEXT NOT NULL,
  last_read_message_id  TEXT,
  last_read_at          TEXT NOT NULL,
  PRIMARY KEY (user_id, target_type, target_id)
) STRICT;
