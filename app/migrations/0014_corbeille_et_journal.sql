-- 0014_corbeille_et_journal.sql — journal d'activité par groupe (`group_audit_logs`).
-- La suppression douce (`deleted_at`) existe déjà sur les tables métier et `groups` ; cette migration ajoute
-- la table de traçabilité par groupe, soumise au cloisonnement structurel (ADR-0006).

CREATE TABLE IF NOT EXISTS group_audit_logs (
  id                   TEXT NOT NULL PRIMARY KEY,
  group_id             TEXT NOT NULL REFERENCES groups (id),
  actor_membership_id  TEXT,
  action               TEXT NOT NULL,
  resource_type        TEXT NOT NULL,
  resource_id          TEXT,
  summary              TEXT NOT NULL,
  created_at           TEXT NOT NULL,
  FOREIGN KEY (actor_membership_id, group_id) REFERENCES memberships (id, group_id)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_group_audit_logs_groupe_date
  ON group_audit_logs (group_id, created_at DESC, id DESC);
