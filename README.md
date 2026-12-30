# Attroupe, version smartphone

Dates, courses, comptes et photos de la bande. Réécriture complète à partir des documents fonctionnels du projet d'origine, sans reprendre ni son code ni ses interfaces.

    docker compose up -d --build     # http://localhost:3080
    npm install && npm run seed      # bande fictive, une seule fois (comptes et mot de passe : server/seed.ts)
    docker compose --profile demo up -d demo   # compte « theo » et faux amis actifs pendant 4 h
    docker compose down              # arrêter ; ajouter -v efface aussi les données

Réglages (`.env`) : `ATTROUPE_PORT`, `ATTROUPE_BASE_URL` (adresse publique, sert aux liens d'invitation et d'agenda), `ATTROUPE_TRUST_PROXY=1` derrière un proxy, `ATTROUPE_BREVO_API_KEY` et `ATTROUPE_MAIL_FROM` pour les e-mails (sinon écrits dans les journaux), `ATTROUPE_IMMICH_ALLOW_PRIVATE=1` pour un Immich du réseau local. Installation sur l'écran d'accueil, hors-ligne et notifications push demandent HTTPS hors de localhost.

- `client/` React et Vite ; `server/` Node 24, Express, SQLite ; `shared/api.ts` contrat commun
- `docs/IDENTITE.md` charte, `docs/FRONT.md` règles d'interface, `docs/CONTRAT-API.md` API, `brand/` logos
- `npm test`, `npm run typecheck`

## Espace administrateur

À l'adresse `/admin`, pensé pour un écran d'ordinateur. Un administrateur n'est pas un compte utilisateur : sa session n'ouvre aucun groupe. Pour en créer un, ou lui redonner un mot de passe :

```
docker exec -it attroupe-mobile node server/admin.ts <identifiant>
```

Les comptes et les groupes supprimés restent 30 jours dans la corbeille, puis sont effacés pour de bon.
