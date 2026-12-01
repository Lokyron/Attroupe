<p align="center">
  <img src="app/client/public/icons/logo.png" alt="Logo Attroupe" width="96" height="96" />
</p>

<h1 align="center">Attroupe</h1>

<p align="center">
  <strong>L'organisateur pour groupes d'amis : planning commun, soirées, listes de courses, dépenses partagées et albums photos.</strong>
</p>

<p align="center">
  <a href="https://github.com/Lokyron/Attroupe/blob/main/LICENSE">AGPL-3.0</a> ·
  Node.js 24 · React + Vite · Express · SQLite · Docker
</p>

---

## Pourquoi Attroupe ?

Les messageries de groupe sont idéales pour discuter, mais vite ingérables dès qu'il faut organiser une sortie : les dates se perdent sous les messages, on achète quatre fois la même chose, et personne ne sait plus qui a payé quoi.

**Attroupe** (*« attrouper les potes »*) rassemble toute l'organisation du groupe au même endroit, sans publicité, sans algorithme et sans bouleverser vos habitudes :

- **Synchronisation des calendriers dans les deux sens** : les soirées du groupe remontent automatiquement dans le calendrier natif de votre téléphone, et votre agenda personnel peut être partagé (en détail ou en simple statut « Occupé ») pour repérer quand tout le monde est libre.
- **Cloisonnement strict entre groupes** : chaque groupe (amis, coloc, club) est totalement étanche, sans annuaire public.
- **Zéro intermédiaire financier** : Attroupe calcule qui doit combien à qui (y compris en plusieurs devises), mais aucune cagnotte ni coordonnée bancaire ne transite par l'application.

---

## Aperçu de l'interface

### Page d'accueil et aperçu interactif (Desktop)

![Landing page Attroupe sur ordinateur](docs/captures/landing-desktop.png)

### Vue mobile et écran de connexion

| Vue mobile (PWA) | Connexion et inscription |
| :---: | :---: |
| <img src="docs/captures/landing-mobile.png" alt="Landing page mobile" width="320" /> | <img src="docs/captures/connexion.png" alt="Écran de connexion Attroupe" width="480" /> |

---

## Fonctionnalités principales

### Planning et disponibilités
- **Agenda du groupe** : vues mois, semaine et liste, avec réponses de présence (*Je viens*, *Peut-être*, *Pas là*).
- **Sondages de dates** : proposez plusieurs créneaux, chacun vote, et le gagnant devient un événement en un clic.
- **Agendas personnels discrets** : partagez vos créneaux en détail ou en simple statut « Occupé » pour aider le groupe à trouver une date commune.
- **Synchronisation calendrier (iCal)** : flux privé par membre pour retrouver vos sorties directement dans le calendrier de votre iPhone ou Android.

### Soirées et sorties
- **Fiche événement complète** : lieu, hôte, horaires, consignes.
- **Listes de courses et tâches en temps réel** : « qui apporte quoi » synchronisé en direct (SSE) pour éviter les doublons.
- **Fils de discussion dédiés** : un fil par événement ainsi que des fils libres dans le groupe pour ne pas tout mélanger.

### Dépenses partagées
- **Calcul automatique des soldes** : qui a payé quoi, simplification de qui doit combien à qui, clôture des comptes.
- **Multi-devises** : adapté aux week-ends et voyages à l'étranger, avec montants exacts en unités mineures.
- **Remboursements hors application** : aucun flux bancaire, vous remboursez comme d'habitude et confirmez le règlement dans l'app.

### Photos et vidéos
- **Albums par soirée ou albums libres** : dépôt direct depuis le téléphone et visionneuse fluide.
- **Intégration Immich optionnelle** : chaque groupe peut relier son propre serveur [Immich](https://immich.app/) pour stocker et servir ses photos et vidéos chez lui.

### Expérience mobile et notifications
- **PWA installable** sur iPhone, Android et ordinateur (applications natives iOS et Android en cours de développement).
- **Notifications configurables** par e-mail (via Brevo) et par notifications push navigateur (Web Push).

---

## Déploiement rapide avec Docker

L'application est publiée sous forme d'image Docker unique sur GitHub Container Registry (`ghcr.io/lokyron/attroupe:latest` pour `main`, `:beta` pour `beta`).

1. **Copier le fichier d'environnement** :
   ```bash
   cp .env.example .env
   ```
2. **Renseigner les variables obligatoires** dans `.env` (notamment `ATTROUPE_BASE_URL` et les trois secrets distincts générés via `openssl rand -base64 32` : `ATTROUPE_SESSION_SECRET`, `ATTROUPE_ENCRYPTION_KEY`, `ATTROUPE_SIGNED_URL_SECRET`).
3. **Préparer le volume de données et lancer le conteneur** :
   ```bash
   mkdir -p data && chown 1000:1000 data
   docker compose pull && docker compose up -d
   ```

> Pour les détails d'hébergement, de proxy inverse (HTTPS requis) et de sauvegarde, consulter [`DOCUMENTATION.md`](DOCUMENTATION.md).

---

## Développement local

**Prérequis** : Node.js >= 24.

```bash
# Installer les dépendances
npm ci

# Lancer le serveur et le client en mode développement
npm run dev

# Vérifier le code, les types et la construction
npm run lint
npm run typecheck
npm run build
```

### Lancer les tests

```bash
npx vitest run app/tests/schema app/tests/unite
npx vitest run app/tests/cloisonnement
npx vitest run app/tests/integration
```

---

## Documentation et repères

| Je veux... | Aller à |
|---|---|
| Reprendre le projet techniquement (stack, env, endpoints) | [`DOCUMENTATION.md`](DOCUMENTATION.md) |
| Travailler sur ce dépôt avec un assistant de code | [`AGENTS.md`](AGENTS.md) |
| Comprendre le périmètre fonctionnel et les jalons | [`Dossier de conception/02 - Perimetre et jalons.md`](Dossier%20de%20conception/02%20-%20Perimetre%20et%20jalons.md) |
| Consulter l'architecture et le cloisonnement | [`Dossier de conception/04 - Architecture.md`](Dossier%20de%20conception/04%20-%20Architecture.md) |
| Savoir pourquoi une décision a été prise | [`docs/decisions/`](docs/decisions/) |
| Suivre l'avancement et les audits UI/UX | [`Avancement du projet/AVANCEMENT.md`](Avancement%20du%20projet/AVANCEMENT.md) · [`docs/audits/`](docs/audits/) |

### Arborescence principale

| Dossier / fichier | Contenu |
|---|---|
| `app/client/` | Interface React + Vite (TypeScript strict, PWA) |
| `app/server/` | API Express, services métier, requêtes SQLite (`better-sqlite3`) |
| `app/migrations/` | Migrations SQL versionnées |
| `app/tests/` | Suites schéma, unité, cloisonnement et intégration |
| `docs/` | Décisions d'architecture (ADR), audits, captures d'écran |
| `Dossier de conception/` | Vision, périmètre, règles métier, modèle de données |

---

## Licence

Ce projet est distribué sous licence **AGPL-3.0** (`AGPL-3.0-only`).
