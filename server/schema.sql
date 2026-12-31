CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL, -- vide : compte sans mot de passe (Google)
  google_sub TEXT, display_name TEXT NOT NULL, avatar_file TEXT, birthday TEXT,
  time_zone TEXT NOT NULL DEFAULT 'Europe/Paris', email_verified_at TEXT,
  agenda_visibility TEXT NOT NULL DEFAULT 'busy' CHECK (agenda_visibility IN ('none','busy','details')),
  cross_links_visible INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), token_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL, created_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS user_tokens (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('verify','reset')), expires_at TEXT NOT NULL, used_at TEXT);

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, emoji TEXT, color TEXT NOT NULL DEFAULT 'menthe', cover_file TEXT,
  currency TEXT NOT NULL DEFAULT 'EUR', time_zone TEXT NOT NULL DEFAULT 'Europe/Paris',
  immich_url TEXT, immich_key_enc TEXT, immich_status TEXT, created_at TEXT NOT NULL, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS memberships (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id), user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('admin','member')), status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','left','removed')),
  joined_at TEXT NOT NULL, ended_at TEXT, UNIQUE (group_id, user_id), UNIQUE (id, group_id));
CREATE INDEX IF NOT EXISTS idx_memberships_user ON memberships(user_id, status);
CREATE TABLE IF NOT EXISTS invitations (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id), kind TEXT NOT NULL CHECK (kind IN ('email','username','link')),
  target_email TEXT, target_user_id TEXT REFERENCES users(id), target_label TEXT, token_hash TEXT UNIQUE, token_enc TEXT,
  role TEXT NOT NULL DEFAULT 'member', message TEXT, status TEXT NOT NULL DEFAULT 'pending',
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
  FOREIGN KEY (created_by, group_id) REFERENCES memberships(id, group_id));

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id), title TEXT NOT NULL, description TEXT,
  location_name TEXT, location_address TEXT, arrival_note TEXT, host_id TEXT, all_day INTEGER NOT NULL DEFAULT 0,
  starts_at TEXT NOT NULL, ends_at TEXT, time_zone TEXT NOT NULL, currency TEXT, capacity INTEGER,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','cancelled')), poll_id TEXT,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE (id, group_id),
  FOREIGN KEY (host_id, group_id) REFERENCES memberships(id, group_id),
  FOREIGN KEY (created_by, group_id) REFERENCES memberships(id, group_id));
CREATE INDEX IF NOT EXISTS idx_events_group ON events(group_id, starts_at);
CREATE TABLE IF NOT EXISTS event_organizers (
  event_id TEXT NOT NULL, group_id TEXT NOT NULL, membership_id TEXT NOT NULL, PRIMARY KEY (event_id, membership_id),
  FOREIGN KEY (event_id, group_id) REFERENCES events(id, group_id), FOREIGN KEY (membership_id, group_id) REFERENCES memberships(id, group_id));
CREATE TABLE IF NOT EXISTS attendances (
  event_id TEXT NOT NULL, group_id TEXT NOT NULL, membership_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('yes','maybe','no')), guests INTEGER NOT NULL DEFAULT 0 CHECK (guests BETWEEN 0 AND 20),
  comment TEXT, responded_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (event_id, membership_id),
  FOREIGN KEY (event_id, group_id) REFERENCES events(id, group_id), FOREIGN KEY (membership_id, group_id) REFERENCES memberships(id, group_id));

CREATE TABLE IF NOT EXISTS calendar_sources (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), label TEXT NOT NULL, url_enc TEXT NOT NULL, url_hash TEXT NOT NULL,
  host TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ok', error TEXT, last_sync_at TEXT, created_at TEXT NOT NULL, UNIQUE (user_id, url_hash));
CREATE TABLE IF NOT EXISTS personal_events (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL, description TEXT, location_name TEXT,
  all_day INTEGER NOT NULL DEFAULT 0, starts_at TEXT NOT NULL, ends_at TEXT,
  source_id TEXT REFERENCES calendar_sources(id) ON DELETE CASCADE, details_enc TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  -- Les textes d'un créneau importé sont chiffrés dans details_enc, lus par son seul propriétaire.
  CHECK (source_id IS NULL OR (title = '' AND description IS NULL AND location_name IS NULL)));
CREATE INDEX IF NOT EXISTS idx_personal_user ON personal_events(user_id, starts_at);
CREATE TABLE IF NOT EXISTS calendar_feeds (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), token_hash TEXT NOT NULL UNIQUE, label TEXT NOT NULL,
  group_id TEXT REFERENCES groups(id), include_personal INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, last_used_at TEXT, revoked_at TEXT);

CREATE TABLE IF NOT EXISTS polls (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id), kind TEXT NOT NULL CHECK (kind IN ('date','choice')),
  title TEXT NOT NULL, description TEXT, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','converted','cancelled')),
  closes_at TEXT, allow_member_options INTEGER NOT NULL DEFAULT 1, event_id TEXT, created_by TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, UNIQUE (id, group_id),
  FOREIGN KEY (event_id, group_id) REFERENCES events(id, group_id), FOREIGN KEY (created_by, group_id) REFERENCES memberships(id, group_id));
CREATE TABLE IF NOT EXISTS poll_options (
  id TEXT PRIMARY KEY, poll_id TEXT NOT NULL, group_id TEXT NOT NULL, label TEXT, starts_at TEXT, ends_at TEXT, all_day INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL, UNIQUE (id, group_id), CHECK ((label IS NULL) <> (starts_at IS NULL)),
  FOREIGN KEY (poll_id, group_id) REFERENCES polls(id, group_id));
CREATE TABLE IF NOT EXISTS poll_votes (
  option_id TEXT NOT NULL, group_id TEXT NOT NULL, membership_id TEXT NOT NULL, value TEXT NOT NULL CHECK (value IN ('yes','maybe','no')),
  PRIMARY KEY (option_id, membership_id), FOREIGN KEY (option_id, group_id) REFERENCES poll_options(id, group_id) ON DELETE CASCADE,
  FOREIGN KEY (membership_id, group_id) REFERENCES memberships(id, group_id));

CREATE TABLE IF NOT EXISTS lists (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id), event_id TEXT, title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'courses' CHECK (kind IN ('courses','affaires','taches')), created_by TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, UNIQUE (id, group_id),
  FOREIGN KEY (event_id, group_id) REFERENCES events(id, group_id), FOREIGN KEY (created_by, group_id) REFERENCES memberships(id, group_id));
CREATE TABLE IF NOT EXISTS list_items (
  id TEXT PRIMARY KEY, list_id TEXT NOT NULL, group_id TEXT NOT NULL, label TEXT NOT NULL, quantity TEXT,
  taken_by TEXT, taken_at TEXT, done INTEGER NOT NULL DEFAULT 0, done_at TEXT, position REAL NOT NULL, created_by TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  FOREIGN KEY (list_id, group_id) REFERENCES lists(id, group_id), FOREIGN KEY (taken_by, group_id) REFERENCES memberships(id, group_id));
CREATE INDEX IF NOT EXISTS idx_items_list ON list_items(list_id, position);
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id), event_id TEXT, title TEXT NOT NULL, details TEXT,
  assignee_id TEXT, due_at TEXT, status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','doing','done','dropped')), done_at TEXT,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
  FOREIGN KEY (event_id, group_id) REFERENCES events(id, group_id), FOREIGN KEY (assignee_id, group_id) REFERENCES memberships(id, group_id),
  FOREIGN KEY (created_by, group_id) REFERENCES memberships(id, group_id));

CREATE TABLE IF NOT EXISTS threads (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id), event_id TEXT, title TEXT, last_message_at TEXT,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, deleted_at TEXT, UNIQUE (id, group_id),
  FOREIGN KEY (event_id, group_id) REFERENCES events(id, group_id), FOREIGN KEY (created_by, group_id) REFERENCES memberships(id, group_id));
CREATE UNIQUE INDEX IF NOT EXISTS uq_thread_event ON threads(event_id) WHERE event_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS direct_conversations (
  id TEXT PRIMARY KEY, user_a TEXT NOT NULL REFERENCES users(id), user_b TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL, last_message_at TEXT, CHECK (user_a < user_b), UNIQUE (user_a, user_b));
-- Un message vit dans un fil de groupe OU dans une conversation directe. L'auteur est le compte.
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, thread_id TEXT, group_id TEXT, direct_id TEXT REFERENCES direct_conversations(id),
  author_id TEXT NOT NULL REFERENCES users(id), body TEXT NOT NULL CHECK (length(body) <= 8000), reply_to TEXT REFERENCES messages(id),
  created_at TEXT NOT NULL, edited_at TEXT, deleted_at TEXT,
  CHECK ((thread_id IS NULL) <> (direct_id IS NULL)), CHECK ((thread_id IS NULL) = (group_id IS NULL)),
  FOREIGN KEY (thread_id, group_id) REFERENCES threads(id, group_id));
CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(thread_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_direct ON messages(direct_id, created_at);
CREATE TABLE IF NOT EXISTS message_reactions (message_id TEXT NOT NULL REFERENCES messages(id), user_id TEXT NOT NULL REFERENCES users(id), emoji TEXT NOT NULL, PRIMARY KEY (message_id, user_id, emoji));
CREATE TABLE IF NOT EXISTS message_files (id TEXT PRIMARY KEY, message_id TEXT NOT NULL REFERENCES messages(id), name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, file TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reads (user_id TEXT NOT NULL REFERENCES users(id), target_type TEXT NOT NULL CHECK (target_type IN ('thread','direct')), target_id TEXT NOT NULL, last_read_at TEXT NOT NULL, PRIMARY KEY (user_id, target_type, target_id));
CREATE TABLE IF NOT EXISTS conversation_archives (user_id TEXT NOT NULL REFERENCES users(id), target_type TEXT NOT NULL CHECK (target_type IN ('thread','direct')), target_id TEXT NOT NULL, archived_at TEXT NOT NULL, PRIMARY KEY (user_id, target_type, target_id));

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id), event_id TEXT, label TEXT NOT NULL, spent_on TEXT NOT NULL,
  payer_id TEXT NOT NULL, amount_minor INTEGER NOT NULL CHECK (amount_minor > 0), currency TEXT NOT NULL, target_currency TEXT NOT NULL,
  rate_ppm INTEGER NOT NULL CHECK (rate_ppm > 0), amount_target_minor INTEGER NOT NULL CHECK (amount_target_minor > 0),
  split_mode TEXT NOT NULL CHECK (split_mode IN ('equal','weights','exact')), note TEXT, created_by TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, UNIQUE (id, group_id),
  CHECK (currency <> target_currency OR (rate_ppm = 1000000 AND amount_minor = amount_target_minor)),
  FOREIGN KEY (event_id, group_id) REFERENCES events(id, group_id), FOREIGN KEY (payer_id, group_id) REFERENCES memberships(id, group_id),
  FOREIGN KEY (created_by, group_id) REFERENCES memberships(id, group_id));
CREATE TABLE IF NOT EXISTS expense_shares (
  expense_id TEXT NOT NULL, group_id TEXT NOT NULL, membership_id TEXT NOT NULL, weight INTEGER NOT NULL DEFAULT 1 CHECK (weight >= 0),
  share_minor INTEGER NOT NULL CHECK (share_minor >= 0), share_target_minor INTEGER NOT NULL CHECK (share_target_minor >= 0),
  PRIMARY KEY (expense_id, membership_id), FOREIGN KEY (expense_id, group_id) REFERENCES expenses(id, group_id),
  FOREIGN KEY (membership_id, group_id) REFERENCES memberships(id, group_id));
CREATE TABLE IF NOT EXISTS settlements (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id), event_id TEXT, from_id TEXT NOT NULL, to_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0), currency TEXT NOT NULL, settled_on TEXT NOT NULL, note TEXT,
  recorded_by TEXT NOT NULL, confirmed_at TEXT, created_at TEXT NOT NULL, deleted_at TEXT, CHECK (from_id <> to_id),
  FOREIGN KEY (event_id, group_id) REFERENCES events(id, group_id), FOREIGN KEY (from_id, group_id) REFERENCES memberships(id, group_id),
  FOREIGN KEY (to_id, group_id) REFERENCES memberships(id, group_id));
CREATE TABLE IF NOT EXISTS closures (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL, event_id TEXT NOT NULL, snapshot_json TEXT NOT NULL, closed_by TEXT NOT NULL,
  closed_at TEXT NOT NULL, reopened_at TEXT, FOREIGN KEY (event_id, group_id) REFERENCES events(id, group_id));
CREATE UNIQUE INDEX IF NOT EXISTS uq_closure ON closures(event_id) WHERE reopened_at IS NULL;

CREATE TABLE IF NOT EXISTS albums (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id), event_id TEXT, title TEXT NOT NULL, immich_album_id TEXT,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, deleted_at TEXT, UNIQUE (id, group_id),
  FOREIGN KEY (event_id, group_id) REFERENCES events(id, group_id));
CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY, album_id TEXT NOT NULL, group_id TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('photo','video')),
  storage TEXT NOT NULL CHECK (storage IN ('local','immich')), ref TEXT NOT NULL, mime TEXT NOT NULL, width INTEGER, height INTEGER,
  taken_at TEXT, added_by TEXT NOT NULL, created_at TEXT NOT NULL, deleted_at TEXT,
  FOREIGN KEY (album_id, group_id) REFERENCES albums(id, group_id), FOREIGN KEY (added_by, group_id) REFERENCES memberships(id, group_id));

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), group_id TEXT, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
  link TEXT NOT NULL, actor_id TEXT REFERENCES users(id), subject TEXT, emailed INTEGER NOT NULL DEFAULT 0, read_at TEXT, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_notifications ON notifications(user_id, created_at);
CREATE TABLE IF NOT EXISTS notification_prefs (user_id TEXT NOT NULL REFERENCES users(id), group_id TEXT NOT NULL, email_mode TEXT, muted_kinds TEXT, PRIMARY KEY (user_id, group_id));
CREATE TABLE IF NOT EXISTS push_subscriptions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS journal (id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id), actor_id TEXT, text TEXT NOT NULL, created_at TEXT NOT NULL);

-- ---------- Administration de la plateforme. Un administrateur n'est PAS un compte utilisateur : sa session n'ouvre aucun groupe.
-- login = adresse e-mail. Double authentification et invitation : colonnes ajoutées par lib/db.ts.
CREATE TABLE IF NOT EXISTS admins (id TEXT PRIMARY KEY, login TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS admin_sessions (token_hash TEXT PRIMARY KEY, admin_id TEXT NOT NULL REFERENCES admins(id) ON DELETE CASCADE, created_at TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS admin_log (id TEXT PRIMARY KEY, admin_login TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL);
-- Comptes supprimés, gardés de côté le temps de pouvoir les rétablir. La ligne de users est anonymisée tout de suite.
CREATE TABLE IF NOT EXISTS deleted_users (user_id TEXT PRIMARY KEY REFERENCES users(id), data_json TEXT NOT NULL, deleted_by TEXT NOT NULL CHECK (deleted_by IN ('user','admin')), deleted_at TEXT NOT NULL);
-- Demandes : parcours dans shared/demandes.ts. L'étape n'a pas de CHECK, elle dépend du type.
CREATE TABLE IF NOT EXISTS requests (
  number INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, user_id TEXT REFERENCES users(id), opened_by TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('suggestion','evolution','bug')), step TEXT NOT NULL, priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  assignee_id TEXT REFERENCES admins(id) ON DELETE SET NULL, title TEXT NOT NULL, body TEXT NOT NULL, context TEXT, waiting INTEGER NOT NULL DEFAULT 0,
  duplicate_of TEXT REFERENCES requests(id), archived_at TEXT, deleted_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_requests_user ON requests(user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_requests_duplicate ON requests(duplicate_of);
CREATE TABLE IF NOT EXISTS request_posts (id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE, author TEXT, from_admin INTEGER NOT NULL, private INTEGER NOT NULL DEFAULT 0, body TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_request_posts ON request_posts(request_id, created_at);
CREATE TABLE IF NOT EXISTS request_files (id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE, post_id TEXT REFERENCES request_posts(id) ON DELETE CASCADE, file TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_request_files ON request_files(request_id);
CREATE TABLE IF NOT EXISTS request_log (id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE, who TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_request_log ON request_log(request_id, created_at);
CREATE TABLE IF NOT EXISTS request_quota (user_id TEXT NOT NULL REFERENCES users(id), day TEXT NOT NULL, what TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (user_id, day, what));
-- Mesures d'usage : jours où un compte est venu, et plus grand nombre de personnes en ligne par tranche de dix minutes.
CREATE TABLE IF NOT EXISTS active_days (day TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id), PRIMARY KEY (day, user_id));
CREATE TABLE IF NOT EXISTS presence (at TEXT PRIMARY KEY, users INTEGER NOT NULL);
