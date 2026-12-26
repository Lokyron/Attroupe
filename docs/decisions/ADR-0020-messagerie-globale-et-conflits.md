# ADR-0020 — Messagerie globale unifiée, suivi de lecture et création d'événement avec détection de conflits

- **Date** : 2026-12-20
- **Statut** : Acceptée
- **Décidé par** : Théo

## Contexte

Jusqu'ici, les discussions vivaient isolées à l'intérieur de chaque groupe (`#/groupe/:id/fils` et
`#/groupe/:id/fil/:filId`) : pour suivre les échanges de plusieurs groupes, il fallait naviguer
groupe par groupe, sans vue d'ensemble ni compteur de messages non lus. Par ailleurs, deux membres
d'un même groupe ne disposaient d'aucun espace d'échange privé 1-à-1, ni de synchronisation entre la
consultation d'une ressource (fil, événement, liste, dépense, sondage, album) et le marquage des
notifications associées comme lues.

En parallèle, la création d'événement était scindée entre le formulaire d'événement de groupe et
celui de créneau personnel, sans sélecteur de date visuel ni indication des chevauchements déjà
présents dans l'emploi du temps du compte.

## Décision

### 1. Messagerie globale unifiée et conversations privées 1-à-1

- **Vue globale `#/conversations`** (`pages/Conversations.tsx`, `GET /api/moi/conversations`) :
  regroupe en une liste unique (filtrable par type : tout, événements, groupes, privés) les fils
  d'événements, les fils libres des groupes où le compte possède une appartenance `active`, et les
  conversations privées 1-à-1, triés par date de dernier message décroissante.
- **Conversations privées 1-à-1** (`direct_conversations`, `direct_messages`,
  `app/server/services/conversations.ts`) :
  - Chaque paire d'utilisateurs est canonisée par `CHECK (user_a_id < user_b_id)` et `UNIQUE (user_a_id, user_b_id)`.
  - `POST /api/moi/conversations/direct` est idempotent (`201` à la création, `200` si la conversation
    existe déjà), refuse l'auto-conversation (`400 conversation.destinataire_invalide`) et exige que
    le destinataire soit un compte actif partageant **au moins un groupe actif** avec l'appelant
    (`partagentGroupeActif`, sinon `404 utilisateur.introuvable` — aucun annuaire global n'est
    exposé).
  - `GET /api/moi/conversations/contacts` ne retourne que les co-membres actifs partageant au moins
    un groupe actif avec le compte courant, dédupliqués par utilisateur avec leurs groupes communs.
  - Les routes `/api/moi/conversations/direct/:conversationId/messages*` vérifient l'appartenance à la
    paire `(user_a_id, user_b_id)` (`404 conversation.introuvable` sinon) ; la modification et la
    suppression logique (`deleted_at`) sont réservées à l'auteur du message (`403 droit.message_requis`).
  - L'envoi d'un message direct crée une notification `direct_message_posted` (`subject_type = 'direct_message'`,
    sauf si ce genre est coupé dans les préférences globales `'*'`) et déclenche une notification Web
    Push indiquant uniquement l'auteur, sans transmettre le contenu du message.
  - Côté client, les fils de groupe restent abonnés au flux SSE unique du groupe (`FournisseurGroupe`),
    tandis que les conversations directes ouvertes utilisent un rafraîchissement léger périodique
    (8 s + focus/visibilité) afin de ne pas multiplier les connexions SSE.

### 2. Suivi de lecture et synchronisation automatique des notifications

- **Suivi par conversation (`conversation_reads`)** : table cloisonnée par `user_id` avec clé
  primaire `(user_id, target_type, target_id)` (`target_type IN ('thread', 'direct')`), enregistrant
  `last_read_message_id` et `last_read_at` via `POST /api/moi/conversations/lecture`.
- Les routes de lecture des messages (`GET /api/groupes/:groupId/fils/:filId/messages` et
  `GET /api/moi/conversations/direct/:conversationId/messages`) exposent `last_read_message_id` et
  `last_read_at`. Le composant partagé `VueMessagerie` place le séparateur « Nouveaux messages »,
  gère le défilement intelligent (positionnement sur les non-lus à l'ouverture, maintien en bas
  uniquement si l'utilisateur y était déjà) et marque la conversation comme lue automatiquement.
- **Marquage automatique des notifications à la consultation** (`marquerSujetLu` /
  `marquerNotificationsParSujetLues`) : consulter une ressource marque comme lues les notifications
  non lues correspondantes du compte courant. Sont couverts : les messages de fil (sans curseur
  `avant`), les messages directs (sans curseur `avant`), le marquage explicite
  `POST /api/moi/conversations/lecture`, la lecture d'un événement (`GET .../evenements/:evenementId`),
  d'une liste (`GET .../listes/:listeId`), des dépenses (`GET .../depenses`), d'un sondage
  (`GET .../sondages/:sondageId`) et d'un album (`GET .../albums/:albumId`).

### 3. Création d'événement unifiée et détection non bloquante des conflits

- **Point d'entrée unique (`CreationEvenementModal`)** : feuille du bas sur téléphone, `<dialog>` sur
  PC, permettant de créer un événement personnel (`POST /api/moi/agenda`) ou un événement de groupe
  (`POST /api/groupes/:groupId/evenements`) dans un même parcours, avec sélecteur visuel mensuel
  (`CalendrierMensuelSelecteur`).
- **Détection des conflits d'horaire (`GET /api/moi/agenda/conflits`)** : `detecterConflitsHoraires`
  (`app/server/services/agenda-personnel.ts`) vérifie les chevauchements entre l'intervalle proposé
  et les créneaux personnels du compte (y compris importés, déchiffrés pour le propriétaire) ainsi que
  les événements non annulés de ses groupes actifs (`listerEvenementsGroupesActifs`).
- **Alerte informative et non bloquante** : la modale interroge l'endpoint avec un délai de 300 ms
  et affiche les conflits détectés sans jamais bloquer l'enregistrement (« Créer malgré le conflit »).

## Conséquences

- **Base de données** : la migration `0019_messagerie_et_lecture.sql` reconstruit `notifications`
  (ajout de `direct_message_posted` et `direct_message`) et crée `direct_conversations`,
  `direct_messages` et `conversation_reads`, portant le schéma à 42 tables (`app/tests/schema/schema.test.ts`).
  La migration `0020_reactions_messages.sql` ajoute les réactions par emoji sur les fils de groupe
  (`message_reactions`, cloisonnée par `group_id`) et sur les messages directs
  (`direct_message_reactions`), ainsi que les genres de notification `message_reaction` et
  `direct_message_reaction` (notifiant l’auteur du message lors d’un ajout), portant le schéma à 44 tables.
- **Cloisonnement** : `conversation_reads` est classée `user_id` dans `PORTEE_TABLES`
  (`app/server/db/sql.ts`) ; `direct_conversations` et `direct_messages` sont vérifiées par
  `PorteeUtilisateur` sur la paire `(user_a_id, user_b_id)` et par groupe actif commun à la création.
  Toutes les routes `/api/moi/conversations*` et `/api/moi/agenda/conflits` sont inscrites au
  registre de cloisonnement (`app/tests/cloisonnement/registre.ts`).
- **Navigation mobile** : la barre inférieure conserve cinq entrées (`Accueil`, `Agenda`, `Créer`,
  `Groupes`, `Conversations`) tandis que `Notifications`, `Albums`, `Compte`, `Invitations`,
  `Connaissances` et `Exploitation` sont regroupés dans le tiroir profil accessible depuis l'avatar.
