-- 0012_invitation_qr_code.sql — invitations de groupe par QR Code (jeton chiffré réaffichable côté admin, empreinte SHA-256 côté invité).

CREATE TABLE IF NOT EXISTS group_qr_invites (
  id                       TEXT NOT NULL PRIMARY KEY,
  group_id                 TEXT NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  token_hash               TEXT NOT NULL,
  token_encrypted          TEXT NOT NULL,
  role                     TEXT NOT NULL DEFAULT 'member',
  created_by_membership_id TEXT NOT NULL,
  status                   TEXT NOT NULL DEFAULT 'active',
  expires_at               TEXT NOT NULL,
  created_at               TEXT NOT NULL,
  revoked_at               TEXT,
  CHECK (role IN ('member', 'admin')),
  CHECK (status IN ('active', 'revoked')),
  FOREIGN KEY (created_by_membership_id, group_id) REFERENCES memberships (id, group_id)
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_group_qr_invites_token_hash ON group_qr_invites (token_hash);
CREATE INDEX IF NOT EXISTS idx_group_qr_invites_group ON group_qr_invites (group_id, status);
