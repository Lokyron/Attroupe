# Attroupe, version smartphone

Dates, courses, comptes et photos de la bande. Réécriture complète à partir des documents fonctionnels du projet d'origine, sans reprendre ni son code ni ses interfaces.

    docker compose up -d --build     # http://localhost:3080
    npm install && npm run seed      # bande fictive, une seule fois (comptes et mot de passe : server/seed.ts)
    docker compose --profile demo up -d demo   # compte « theo » et faux amis actifs pendant 4 h
    docker compose down              # arrêter ; ajouter -v efface aussi les données

Réglages (`.env`) : `ATTROUPE_PORT`, `ATTROUPE_BASE_URL` (adresse publique, sert aux liens d'invitation et d'agenda), `ATTROUPE_TRUST_PROXY=1` derrière un proxy, `ATTROUPE_BREVO_API_KEY` et `ATTROUPE_MAIL_FROM` pour les e-mails (sinon écrits dans les journaux), `ATTROUPE_BREVO_LISTE` (nom d'une liste de contacts Brevo tenue à jour toutes les heures avec les adresses confirmées ; à ne régler que sur un seul serveur, car les adresses absentes de sa base sortent de la liste), `ATTROUPE_IMMICH_ALLOW_PRIVATE=1` pour un Immich du réseau local. Installation sur l'écran d'accueil, hors-ligne et notifications push demandent HTTPS hors de localhost.

- `client/` React et Vite ; `server/` Node 24, Express, SQLite ; `shared/api.ts` contrat commun
- `docs/IDENTITE.md` charte, `docs/FRONT.md` règles d'interface, `docs/CONTRAT-API.md` API, `brand/` logos
- `npm run lint`, `npm run typecheck`, `npm test` : lancés par GitHub à chaque envoi sur `V2` et sur chaque pull request

## Mettre à jour le serveur

Chaque envoi sur la branche `V2` lance les tests, puis publie l'image `ghcr.io/lokyron/attroupe:v2` (onglet Actions du dépôt, quelques minutes). Ensuite, sur le serveur, dans le dossier de l'application :

```
docker compose pull && docker compose up -d
```

Une seule fois, au départ : reprendre le `docker-compose.yml` de cette branche et ajouter dans `.env` la ligne `ATTROUPE_IMAGE=ghcr.io/lokyron/attroupe:v2`.

Pour revenir en arrière, remplacer `v2` dans cette ligne par l'étiquette d'un envoi précédent (`sha-` suivi des 7 premiers caractères du commit), puis relancer la même commande. Les données, elles, ne reviennent pas en arrière : sauvegarder le volume `/data` avant une mise à jour importante.

## Espace administrateur

À l'adresse `/admin`, pensé pour un écran d'ordinateur. Un administrateur n'est pas un compte utilisateur : sa session n'ouvre aucun groupe. Pour en créer un, ou lui redonner un mot de passe :

```
docker exec -it attroupe-mobile node server/admin.ts <e-mail>
```

Ajouter `--email <nouvel e-mail>` pour changer son adresse, ou `--sans-2fa` s'il a perdu son téléphone et ses codes de secours. La double authentification et les autres administrateurs se gèrent dans la page « Administrateurs ».

Demandes : suggestions, évolutions et problèmes ont chacun leur parcours, décrit dans `shared/demandes.ts`. Une personne peut en envoyer 10 par jour ; `ATTROUPE_DEMANDES_PAR_JOUR` dans `.env` change ce nombre.

Les comptes, les groupes et les demandes supprimés restent 30 jours dans la corbeille, puis sont effacés pour de bon.
