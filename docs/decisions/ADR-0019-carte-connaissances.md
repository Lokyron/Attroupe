# ADR-0019 : Carte des connaissances et connexions croisées

- **Statut** : acceptée (bêta uniquement pour l'instant).
- **Date** : 2026-12-01.

## Contexte

Un utilisateur d'Attroupe appartient souvent à plusieurs groupes indépendants. Il peut connaître Lucas dans le groupe A et Antoine dans le groupe B, sans savoir que Lucas et Antoine se connaissent déjà via un groupe C dont l'utilisateur ne fait pas partie.

Attroupe n'est **pas** un réseau social (pas d'annuaire public, pas de demande d'ami, pas de profil ouvert). La règle de cloisonnement (ADR-0006) interdit de révéler l'existence, le nom, les membres ou les données d'un groupe à un non-membre.

## Décision

1. **Vue dédiée « Carte de mes connaissances » (`#/connaissances`)**, alimentée par `GET /api/moi/connaissances`.
2. **Nœuds autorisés** : uniquement le compte connecté (`moi`) et les comptes actifs partageant **déjà** au moins un groupe actif et non supprimé avec lui. Aucun tiers inconnu n'apparaît jamais.
3. **Liens croisés (« Se connaissent déjà »)** : entre deux connaissances directes A et B, un lien booléen `(user_a, user_b)` est renvoyé **uniquement** si :
   - A et B partagent au moins un groupe actif et non supprimé dont `moi` n'est pas membre actif ;
   - `moi`, A et B ont tous les trois activé le réglage `users.cross_group_links_visible = 1`.
4. **Aucune fuite de groupe** : le serveur ne renvoie ni identifiant, ni nom, ni nombre de groupes tiers. Seule la paire `(user_a, user_b)` est exposée.
5. **Réglage de compte (`users.cross_group_links_visible`, défaut `1`)** : modifiable via `PATCH /api/moi` et accessible dans « Mon compte ». Le désactiver retire immédiatement le compte de toutes les connexions croisées (réciprocité : il n'apparaît plus chez les autres et ne voit plus celles des autres).

## Conséquences

- Les requêtes de lecture traversant les groupes vivent exclusivement dans `app/server/db/queries/transverse.ts` et sont figées dans `TEXTES_TRANSVERSES` (`app/server/db/sql.ts`).
- La migration `0010_carte_connaissances.sql` ajoute `users.cross_group_links_visible`.
