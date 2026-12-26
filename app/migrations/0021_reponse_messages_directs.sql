-- Ajoute la référence vers le message parent sur les messages directs 1-à-1 pour la fonction « Répondre ».

ALTER TABLE direct_messages ADD COLUMN reply_to_message_id TEXT REFERENCES direct_messages (id) ON DELETE SET NULL;
