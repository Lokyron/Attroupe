# Règles de l'interface

Une app de téléphone, tenue d'une main, 360 à 430 px de large. Aucune media query de mise en page dans les écrans.

**Sur ordinateur**, une interface à part : menu à gauche, agenda du mois en grand, messages en deux volets, colonnes. Elle vit dans `client/src/bureau/` et n'est chargée que si `lib/ordi.ts` reconnaît un ordinateur (fenêtre d'au moins 1024 px, souris, ni téléphone ni tablette). Une fenêtre plus étroite montre l'app du téléphone dans son cadre. Tout style d'ordinateur commence par `.ordi` ou `.or-` : il ne doit jamais changer le téléphone. Un nouvel écran marche sur les deux sans rien faire, dans une colonne centrée ; on n'ajoute une mise en page d'ordinateur que si elle sert.

- Lis `docs/IDENTITE.md`, `client/src/styles.css`, `client/src/ui/*.tsx`, `client/src/lib/*.ts`, `client/src/App.tsx`, `shared/api.ts`, `docs/CONTRAT-API.md`.
- Chaque écran est un `<Screen>` ; `back` donne le repli ; `tabs` pour Accueil, Agenda, Messages, Groupes. L'action principale est en bas, dans `footer`, sous le pouce. Pas de menu burger, pas de modale centrée, pas de tableau : tout formulaire ou menu est une `<Sheet>`.
- Gestes : balayer, appui long et tirer sont des raccourcis, jamais le seul chemin. `buzz()` sur les gestes qui comptent. Cibles de 44 px minimum.
- Lecture : `useGet<T>(chemin)`. Écriture : `useSend`. Traite toujours chargement (`Loading`), erreur (`Failed`) et vide (`Empty`, avec l'action à faire). Retour optimiste (setQueryData) pour présence, cases cochées, votes, réactions.
- Le sirop du groupe (`className="sirop" style={sirop(group.color)}`) teinte l'en-tête des écrans du groupe et les billets. Texte toujours en encre dessus. `<Crowd avoid={group.color}>` sur ces aplats.
- Variables CSS uniquement, jamais de couleur en dur. Styles propres à un lot dans son fichier `client/src/screens/<lot>/<lot>.css`, classes préfixées. Pas d'ombre, pas de dégradé, pas de capitales, pas d'étiquette au-dessus des titres, pas de « · » ni de « → » dans les textes, pas de tiret cadratin. Une seule taille de bloc arrondi par rôle. Mouvement seulement en réponse à un geste.
- Icônes : `@phosphor-icons/react`, `bold` ou `fill`. Emojis seulement ceux choisis par les gens (groupe, réactions).
- Champs : bons `type`, `inputMode`, `autoComplete`, `enterKeyHint`. Dates et heures : champs natifs `date` / `time`.
- Textes en français, tutoiement, courts, sans jargon ni point d'exclamation. Un bouton nomme son action, le message éclair la reprend au passé.
- Accessibilité : libellés, `aria-pressed`, focus visible, mode sombre vérifié.

## Chemins
`/bienvenue /connexion /inscription /oubli /reinitialisation /verification /invitation` (jeton dans `#jeton=`)
`/ /groupes /invitations /notifications /moi /moi/* /connaissances`
`/g/:g /g/:g/membres /g/:g/reglages /g/:g/journal /g/:g/corbeille /g/:g/stats`
`/agenda /moi/agenda-perso /g/:g/e/:e /g/:g/sondages /g/:g/sondages/:s /g/:g/disponibilites /g/:g/listes /g/:g/listes/:l /g/:g/taches`
`/messages /messages/t/:g/:fil /messages/d/:conv /g/:g/comptes /g/:g/comptes/:d /g/:g/albums /g/:g/albums/:a`
