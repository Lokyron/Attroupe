# Contrat d'API

Types : `shared/api.ts`. Préfixe `/api`, JSON, cookie de session `attroupe` (HttpOnly, SameSite=Lax).
Toute écriture exige un en-tête `Origin` dont l'hôte est celui de la requête, sinon 403 `origine.refusee`.
Erreurs : `{error:{code,message}}`, `message` en français, affichable tel quel. Sans contenu utile : `{ok:true}`.
`:g` = groupe. Tout `/groupes/:g/*` exige une appartenance active, sinon **404** `groupe.introuvable`. Une ressource d'un autre groupe : **404**. *(admin)* et *(orga)* : 403.
Orga = auteur, co-organisateur ou admin du groupe. Création : 201.

## A — comptes, groupes, agenda, sondages
| Route | Corps / paramètres | Réponse |
|---|---|---|
| POST /auth/inscription | email, username, password (≥10), displayName | Me + cookie (connecté directement) ; 409 `compte.existe` / `nom.pris` |
| POST /auth/connexion | login (e-mail ou pseudo), password | Me + cookie ; 401 uniforme ; cadence limitée |
| POST /auth/deconnexion | | ok |
| POST /auth/mot-de-passe/oubli | email | 202 toujours identique |
| POST /auth/mot-de-passe/reinitialisation | token, password | ok, révoque toutes les sessions |
| POST /auth/email/verification | token | ok |
| GET, PATCH, DELETE /moi | PATCH displayName, birthday, timeZone, agendaVisibility, crossLinksVisible ; DELETE password (anonymise ; 409 `groupe.dernier_admin` si seul admin d'un groupe à plusieurs) | Me |
| PUT /moi/avatar | multipart `file` | Me |
| GET /moi/export | | JSON téléchargeable de mes données |
| POST /moi/mot-de-passe | current, password | ok, autres sessions révoquées |
| POST /moi/email/verification | | ok |
| GET /moi/sessions ; DELETE /moi/sessions ; DELETE /moi/sessions/:id | | Session[] ; ok |
| GET /moi/accueil | | Home |
| GET /moi/connaissances | | Acquaintances (ADR : lien seulement si les trois comptes ont crossLinksVisible, jamais le groupe tiers) |
| GET /moi/evenements?du&au | jours | EventSummary[] de tous mes groupes |
| GET /moi/invitations ; POST /moi/invitations/:id/acceptation ; …/refus | | InvitationReceived[] ; GroupSummary ; ok |
| POST /invitations/apercu | token (sans session) | InvitationPreview ; 410 `invitation.morte` |
| POST /invitations/acceptation | token | GroupSummary |
| POST /groupes | name, emoji?, color?, currency?, timeZone? | GroupSummary |
| GET, PATCH, DELETE /groupes/:g | PATCH name, emoji, color, currency, timeZone *(admin)* ; DELETE *(admin)* restaurable 30 j | Group |
| PUT, DELETE /groupes/:g/couverture | multipart `file` *(admin)* | Group |
| PATCH, DELETE /groupes/:g/membres/:m | role *(admin)* ; retrait garde l'historique ; 409 `groupe.dernier_admin` | Group |
| POST /groupes/:g/depart | | ok ; 409 dernier admin |
| GET, POST /groupes/:g/invitations | {emails[1..20]} \| {username} \| {link:true}, role?, message? *(admin)* ; réponse identique que la cible existe ou non | InvitationSent[] ; pour link : InvitationSent avec url, sinon 202 ok |
| DELETE /groupes/:g/invitations/:id | *(admin)* | ok |
| GET /groupes/:g/stats | | GroupStats |
| GET /groupes/:g/journal | *(admin)* | JournalEntry[] |
| GET /groupes/:g/corbeille ; POST /groupes/:g/corbeille/:type/:id/restauration | *(admin)* | TrashItem[] ; ok |
| GET /moi/groupes-supprimes ; POST /moi/groupes-supprimes/:g/restauration | ceux que j'administrais | {id,name,deletedAt,daysLeft}[] ; ok |
| GET, POST /groupes/:g/evenements?du&au | EventInput | EventSummary[] ; EventDetail |
| GET, PATCH, DELETE /groupes/:g/evenements/:e | PATCH partiel *(orga)*, DELETE = annuler *(orga)* | EventDetail |
| PUT /groupes/:g/evenements/:e/ma-presence | status, guests? (0..20), comment? | EventDetail ; 409 `evenement.annule` |
| POST, DELETE /groupes/:g/evenements/:e/organisateurs/:m | *(orga)* | EventDetail |
| GET, POST /moi/agenda?du&au ; GET, PATCH, DELETE /moi/agenda/:id | PersonalEventInput | PersonalEvent |
| GET /moi/agenda/conflits?debut&fin&journee&exclure | | Conflict[] |
| GET, POST /moi/agenda-sources ; PATCH, DELETE …/:id ; POST …/:id/synchronisation | url (https/webcal), label? ; PATCH label, disabled | CalendarSource |
| GET, POST /moi/flux-ical ; DELETE …/:id | label?, groupId?, includePersonal? | CalendarFeed[] ; CalendarFeedCreated (URL donnée une seule fois) |
| GET /ical/:token.ics | hors /api, sans cookie | text/calendar |
| GET /groupes/:g/disponibilites?du&au | 60 jours max | Availability |
| GET, POST /groupes/:g/sondages | PollInput (≥2 options) | PollSummary[] ; Poll |
| GET, PATCH, DELETE /groupes/:g/sondages/:s | PATCH title, description, closesAt, allowMemberOptions, status open/closed ; DELETE corbeille ; auteur ou admin | Poll |
| POST /groupes/:g/sondages/:s/options ; DELETE …/options/:o | PollOptionInput ; membres si autorisé | Poll |
| PUT /groupes/:g/sondages/:s/options/:o/mon-vote | value: Presence \| null | Poll |
| POST /groupes/:g/sondages/:s/conversion | optionId? (sinon la meilleure) ; date seulement ; les oui deviennent présents | EventDetail |
| GET /groupes/:g/temps-reel | SSE d'un groupe | LiveSignal |
| GET /moi/temps-reel | SSE unique du compte, tous groupes (utilisé par l'app) | LiveSignal avec groupId |

## B — listes, tâches, messages, dépenses, photos, notifications
| Route | Corps / paramètres | Réponse |
|---|---|---|
| GET, POST /groupes/:g/listes?evenement= | title, kind?, eventId?, template? (`apero`,`barbecue`,`weekend`) | ListSummary[] ; List |
| GET, PATCH, DELETE /groupes/:g/listes/:l | title, kind | List |
| POST /groupes/:g/listes/:l/articles | label, quantity? | List |
| PATCH, DELETE …/articles/:i | label, quantity, afterItemId (null = en tête) | List |
| PUT …/articles/:i/preneur | take: boolean ; 409 `article.deja_pris` avec le nom ; libérer celui d'un ancien membre est permis | List |
| PUT …/articles/:i/fait | done: boolean | List |
| GET, POST /groupes/:g/taches?evenement= ; PATCH, DELETE …/:t | title, details, eventId, dueAt, status | Task[] ; Task |
| PUT /groupes/:g/taches/:t/assignation | membershipId \| null ; réassigner celle d'un autre : assigné, auteur, admin | Task |
| GET /moi/conversations | triées par activité | Conversation[] |
| GET /moi/conversations/contacts | | Contact[] |
| POST /moi/conversations/direct | userId (groupe commun, sinon 404) | Conversation |
| POST /groupes/:g/fils | title | Conversation |
| PATCH, DELETE /groupes/:g/fils/:f | title ; fils libres, auteur ou admin | Conversation |
| GET, POST /groupes/:g/fils/:f/messages **et** /moi/conversations/direct/:c/messages | GET ?avant=<id>&limite (40) ; POST multipart ou JSON : body, replyTo?, files[] (≤5, 15 Mo) ; lire sans `avant` marque lu | MessagePage ; Message |
| PATCH, DELETE …/messages/:m | body ; auteur (ou admin pour supprimer) | Message |
| PUT …/messages/:m/reaction | emoji (bascule) | Message |
| GET /devises | | Currency[] |
| GET /taux?de&vers&jour | codes de devise, jour ; taux de référence de la BCE (90 derniers jours, dernier jour publié si week-end) | OfficialRate, champs null si indisponible |
| GET, POST /groupes/:g/depenses?evenement= ; GET, PATCH, DELETE …/:d | ExpenseInput ; auteur, payeur ou admin ; 409 `comptes.clos` | Expense[] ; Expense |
| GET /groupes/:g/soldes?evenement= | | Balances |
| GET, POST /groupes/:g/remboursements?evenement= | toMembershipId, fromMembershipId? (moi), amountMinor, currency, settledOn?, eventId?, note? | Settlement[] ; Settlement |
| POST …/remboursements/:r/confirmation ; DELETE …/:r | bénéficiaire ; auteur ou admin, 409 si confirmé | Settlement ; ok |
| POST, DELETE /groupes/:g/evenements/:e/cloture | *(orga)* fige un arrêté / rouvre | Balances |
| GET, POST /groupes/:g/albums ; GET, PATCH, DELETE …/:a | title, eventId? | AlbumSummary[] ; Album |
| POST …/albums/:a/photos ; DELETE …/photos/:p | multipart files[] (≤20, 100 Mo) ; déposant ou admin | Album |
| GET, PUT, DELETE /groupes/:g/immich | url, apiKey *(admin)* ; testé avant enregistrement | ImmichState |
| GET /media/:kind/:id/:size?exp&sig | hors /api, URL signée expirante | contenu |
| GET /moi/notifications?filtre=non_lues\|toutes&avant= | | {notifications, unread, nextBefore} |
| POST /moi/notifications/lecture | id? (sinon tout) | ok |
| GET, PUT /moi/preferences-notifications ; DELETE …/:g | groupId ('*' = global), emailMode?, mutedKinds? ; DELETE = suivre le global | NotificationPrefs |
| GET /moi/push/cle ; POST, DELETE /moi/push/abonnement ; POST /moi/push/test | PushSubscription JSON ; endpoint https public uniquement | {key, devices} ; ok |

## Demandes

| Route | Corps, règles | Réponse |
|---|---|---|
| GET, POST /moi/suggestions | multipart kind suggestion/bug, title, body, context?, files[] (≤4, 15 Mo) ; 429 `demande.limite` au-delà de 10 par jour | TicketHome ; TicketDetail |
| GET /moi/suggestions/:id ; POST …/reponses | multipart body, files[] ; 50 par jour ; sort la demande des archives | TicketDetail |
| POST /moi/suggestions/:id/verification | fixed ; problème à l'étape « À vérifier » | TicketDetail |
| GET /admin/demandes?archives=0/1 ; POST | kind, title, body, priority | AdminTicket[] ; AdminTicketDetail |
| GET, PATCH, DELETE /admin/demandes/:id | kind, step, priority, assigneeId, waiting ; DELETE : corbeille 30 j | AdminTicketDetail ; ok |
| POST …/reponses ; PUT …/doublon ; PUT …/archive ; POST …/restauration | body, private, waiting ; number ou null ; on | AdminTicketDetail |
