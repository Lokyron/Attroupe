-- 0011_authentification_google.sql — rattachement optionnel d'un identifiant Google (sub OpenID Connect) sur les comptes.
ALTER TABLE users ADD COLUMN google_sub TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL;
