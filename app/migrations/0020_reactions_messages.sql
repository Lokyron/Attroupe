-- Réactions par emoji sur les messages de fils et les messages directs, avec genres de notification associés.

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
    'task_assigned', 'message_posted', 'direct_message_posted',
    'message_reaction', 'direct_message_reaction',
    'expense_added', 'expense_updated', 'expense_deleted',
    'settlement_created', 'settlement_confirmed', 'accounts_closed',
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

CREATE TABLE message_reactions (
  id             TEXT NOT NULL PRIMARY KEY,
  group_id       TEXT NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  message_id     TEXT NOT NULL,
  membership_id  TEXT NOT NULL,
  emoji          TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  CHECK (length(emoji) BETWEEN 1 AND 32),
  UNIQUE (message_id, membership_id, emoji),
  FOREIGN KEY (message_id, group_id)    REFERENCES messages (id, group_id) ON DELETE CASCADE,
  FOREIGN KEY (membership_id, group_id) REFERENCES memberships (id, group_id) ON DELETE CASCADE
) STRICT;

CREATE INDEX idx_message_reactions_message ON message_reactions (group_id, message_id, created_at);

CREATE TABLE direct_message_reactions (
  id          TEXT NOT NULL PRIMARY KEY,
  message_id  TEXT NOT NULL REFERENCES direct_messages (id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  emoji       TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  CHECK (length(emoji) BETWEEN 1 AND 32),
  UNIQUE (message_id, user_id, emoji)
) STRICT;

CREATE INDEX idx_direct_message_reactions_message ON direct_message_reactions (message_id, created_at);
