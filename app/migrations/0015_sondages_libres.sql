-- 0015_sondages_libres.sql — sondages à choix libres (`kind = 'choice'`) et réglage `allow_member_options`.
-- `date_polls` gagne `kind` ('date' par défaut) et `allow_member_options` (1 par défaut).
-- `date_poll_options` est reconstruite pour rendre `starts_at` NULLable et ajouter `label` (mutuellement exclusifs).
-- Comme `date_poll_votes` référence `date_poll_options` via une clé étrangère composite et que la migration
-- s'exécute dans une transaction avec `PRAGMA foreign_keys = ON`, on sauvegarde puis vide temporairement
-- `date_poll_votes` avant de remplacer `date_poll_options`, puis on restaure les votes intacts.

ALTER TABLE date_polls ADD COLUMN kind TEXT NOT NULL DEFAULT 'date'
  CHECK (kind IN ('date', 'choice'));

ALTER TABLE date_polls ADD COLUMN allow_member_options INTEGER NOT NULL DEFAULT 1
  CHECK (allow_member_options IN (0, 1));

CREATE TABLE date_poll_votes_sauvegarde (
  date_poll_option_id  TEXT NOT NULL,
  group_id             TEXT NOT NULL,
  membership_id        TEXT NOT NULL,
  value                TEXT NOT NULL,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
) STRICT;

INSERT INTO date_poll_votes_sauvegarde (
  date_poll_option_id, group_id, membership_id, value, created_at, updated_at
)
SELECT
  date_poll_option_id, group_id, membership_id, value, created_at, updated_at
FROM date_poll_votes;

DELETE FROM date_poll_votes;

CREATE TABLE date_poll_options_nouvelle (
  id            TEXT NOT NULL PRIMARY KEY,
  date_poll_id  TEXT NOT NULL,
  group_id      TEXT NOT NULL REFERENCES groups (id),
  all_day       INTEGER NOT NULL DEFAULT 0,
  starts_at     TEXT,
  ends_at       TEXT,
  label         TEXT,
  position      INTEGER NOT NULL,
  created_at    TEXT NOT NULL,
  CHECK (all_day IN (0, 1)),
  CHECK (
    (
      label IS NULL
      AND starts_at IS NOT NULL
      AND (
        (all_day = 0 AND length(starts_at) = 20 AND substr(starts_at, 20, 1) = 'Z')
        OR (all_day = 1 AND length(starts_at) = 10)
      )
      AND (ends_at IS NULL OR (length(ends_at) = length(starts_at) AND ends_at >= starts_at))
    )
    OR (
      label IS NOT NULL
      AND length(trim(label)) >= 1
      AND starts_at IS NULL
      AND ends_at IS NULL
      AND all_day = 0
    )
  ),
  UNIQUE (date_poll_id, starts_at, ends_at),
  UNIQUE (date_poll_id, label),
  FOREIGN KEY (date_poll_id, group_id) REFERENCES date_polls (id, group_id),
  UNIQUE (id, group_id)
) STRICT;

INSERT INTO date_poll_options_nouvelle (
  id, date_poll_id, group_id, all_day, starts_at, ends_at, label, position, created_at
)
SELECT
  id, date_poll_id, group_id, all_day, starts_at, ends_at, NULL, position, created_at
FROM date_poll_options;

DROP TABLE date_poll_options;

ALTER TABLE date_poll_options_nouvelle RENAME TO date_poll_options;

CREATE INDEX IF NOT EXISTS idx_poll_options ON date_poll_options (group_id, date_poll_id, position);

INSERT INTO date_poll_votes (
  date_poll_option_id, group_id, membership_id, value, created_at, updated_at
)
SELECT
  date_poll_option_id, group_id, membership_id, value, created_at, updated_at
FROM date_poll_votes_sauvegarde;

DROP TABLE date_poll_votes_sauvegarde;
