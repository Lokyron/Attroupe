-- Pièces jointes (images compressées et documents) sur les messages de fils et les messages directs.

CREATE TABLE message_attachments (
  id          TEXT NOT NULL PRIMARY KEY,
  group_id    TEXT NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  message_id  TEXT NOT NULL,
  filename    TEXT NOT NULL,
  mime        TEXT NOT NULL,
  size_bytes  INTEGER NOT NULL,
  data        BLOB NOT NULL,
  created_at  TEXT NOT NULL,
  CHECK (length(filename) BETWEEN 1 AND 255),
  CHECK (size_bytes BETWEEN 1 AND 5242880),
  FOREIGN KEY (message_id, group_id) REFERENCES messages (id, group_id) ON DELETE CASCADE
) STRICT;

CREATE INDEX idx_message_attachments_message ON message_attachments (group_id, message_id, created_at);

CREATE TABLE direct_message_attachments (
  id          TEXT NOT NULL PRIMARY KEY,
  message_id  TEXT NOT NULL REFERENCES direct_messages (id) ON DELETE CASCADE,
  filename    TEXT NOT NULL,
  mime        TEXT NOT NULL,
  size_bytes  INTEGER NOT NULL,
  data        BLOB NOT NULL,
  created_at  TEXT NOT NULL,
  CHECK (length(filename) BETWEEN 1 AND 255),
  CHECK (size_bytes BETWEEN 1 AND 5242880)
) STRICT;

CREATE INDEX idx_direct_message_attachments_message ON direct_message_attachments (message_id, created_at);
