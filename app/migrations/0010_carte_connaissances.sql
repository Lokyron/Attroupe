-- ADR-0019 : réglage de compte autorisant les connexions croisées sur la carte des connaissances.
-- Actif par défaut (1) ; passer à 0 retire le compte des connexions croisées (réciproque).
ALTER TABLE users ADD COLUMN cross_group_links_visible INTEGER NOT NULL DEFAULT 1
  CHECK (cross_group_links_visible IN (0, 1));
