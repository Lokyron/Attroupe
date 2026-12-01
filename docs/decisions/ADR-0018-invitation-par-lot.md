# ADR-0018 — Invitation de plusieurs adresses e-mail en une requête

- **Date** : 2026-12-01
- **Statut** : Acceptée
- **Décidé par** : Théo

## Contexte

L'invitation ne visait qu'une cible à la fois : `POST /api/groupes/:groupId/invitations` accepte soit
une adresse e-mail, soit un nom d'utilisateur. Monter un groupe de dix personnes demandait dix
allers-retours dans l'interface. L'usage réel du produit — un groupe d'amis qu'on crée d'un coup à
partir d'une liste d'adresses déjà sous la main — rend ce rythme pénible.

Trois règles déjà posées encadrent ce que l'on peut faire :

- **ADR-0009 §7** : il n'existe aucun annuaire. La réponse à une invitation est identique que la cible
  existe, soit déjà membre, soit déjà invitée. C'est ce qui empêche d'utiliser la route pour deviner si
  une adresse a un compte sur l'instance.
- **ADR-0009 §6** : une seule invitation `pending` par cible et par groupe, garantie par deux index
  UNIQUE partiels.
- La **limitation de cadence** de la règle `invitation` portait cinq clés, dont deux par cible visée
  (`cibleGroupe`, 3 par 15 min, et `cible`, 20 par 15 min) : ce sont elles qui empêchent de harceler
  une personne précise d'invitations répétées.

Le danger du lot est là, et il n'est pas théorique : la clé de cadence est calculée par `cibleDuCorps`,
qui ne lit que les champs **singuliers** `email` et `username`. Un corps `{emails:[…]}` lui aurait fait
renvoyer `undefined`, donc un lot n'aurait consommé **aucune** unité sur les clés par cible, et une
seule sur la clé par compte. Vingt adresses pour le prix d'une : le seuil anti-harcèlement devenait
contournable en ajoutant un `s` au nom du champ.

## Décision

- Un **troisième variant** s'ajoute à l'union du schéma d'invitation : `{ emails, role, message }`, où
  `emails` est un tableau de **1 à 20** adresses validées comme l'était `email` (trim, minuscules,
  254 caractères). Les corps `{email}` et `{username}` continuent de fonctionner à l'identique. Le lot
  ne concerne **que** les adresses e-mail, pas les noms d'utilisateur.
- **Validation tout ou rien** : un tableau vide, plus de 20 entrées, une adresse invalide, ou `emails`
  et `email` ensemble donnent `400 requete.invalide` et rien n'est envoyé. On ne trie pas les bonnes
  adresses des mauvaises, parce qu'un tri silencieux laisserait croire qu'une adresse mal saisie a été
  invitée.
- **Un corps invalide ne débite pas les clés par cible.** L'intergiciel de cadence s'exécute avant la
  validation du schéma : il ne retient donc les cibles d'un lot que si le lot est valide en entier, et
  un corps refusé en 400 ne coûte que les clés par IP, par réseau et une unité de compte. Sans cette
  précaution, une simple faute de frappe dans vingt adresses collées débitait vingt unités, puis le lot
  corrigé tombait en 429 : la correction de l'administrateur ne passait jamais, et les adresses valides
  du lot devenaient non invitables dans ce groupe pendant quinze minutes. L'interface valide aussi le
  format avant l'envoi et nomme l'adresse refusée, pour éviter les renvois à l'aveugle.
- Les **doublons du lot** sont réduits à une occurrence après normalisation, silencieusement. La borne
  de 20 s'applique **avant** cette déduplication : 22 adresses dont 3 doublons sont refusées, elles ne
  sont pas ramenées à 19. Un plafond qui dépendrait du contenu serait plus difficile à expliquer qu'à
  implémenter.
- **La réponse reste `202 {ok:true}`**, sans détail par adresse et sans compteur. C'est la conséquence
  directe d'ADR-0009 §7 : un retour par adresse transformerait la route en annuaire, puisqu'il dirait
  lesquelles sont déjà membres ou déjà inscrites. L'interface ne promet donc rien d'autre que « si la
  personne peut être invitée, l'invitation apparaît dans la liste ».
- **Chaque adresse du lot consomme sa propre unité de cadence**, sur la clé par compte comme sur les
  clés par cible, avec la même sémantique qu'une invitation unitaire. Si l'une de ces consommations
  dépasse son seuil, la requête répond `429` avec `Retry-After` et **rien n'est créé ni mis en file** :
  le lot est tout ou rien vis-à-vis de la cadence. La *protection* par personne visée est donc
  exactement celle d'avant le lot — mais pas le *coût* d'un refus : `tenter` débite toutes les clés
  avant de refuser, sans rien rendre, de sorte qu'un lot rejeté en 429 a quand même consommé une unité
  par cible. Le défaut existait déjà en unitaire ; le lot l'applique à vingt personnes d'un coup. Il est
  assumé plutôt que corrigé, parce que rembourser demanderait de changer la sémantique de `tenter` pour
  toutes les routes. Il est rendu rare par la validation du lot décrite ci-dessous.
- Le seuil **`invitation.compte` passe de 10 à 30 par 15 minutes**, et lui seul. Sans cela un lot de
  vingt adresses ne pourrait jamais aboutir. `cibleGroupe`, `cible`, `ip` et `reseau` gardent leurs
  valeurs : ce qui monte est le volume qu'un administrateur peut émettre, pas ce qu'une personne peut
  recevoir. **Ce relèvement vaut aussi pour les invitations unitaires** : un compte passe de 40 à
  120 e-mails par heure, chacun portant un message libre de 500 caractères envoyé depuis le domaine
  d'envoi de l'instance, et n'importe quel compte peut créer un groupe pour en devenir administrateur.
  Ce n'est pas un canal d'inférence, c'est un risque de relais d'envoi et de consommation du quota
  Brevo. Il est assumé pour une instance entre amis, aux inscriptions ouvertes mais au public connu ; il
  faudra le reprendre (un plafond horaire par compte, par exemple) si l'instance s'ouvre plus largement.
- **Une transaction par adresse**, comme avant, et dans l'ordre du tableau après déduplication : une
  adresse déjà invitée est ignorée sans rien annuler. En revanche, une **exception** sur la k-ième
  adresse laisse les k-1 premières invitées et mises en file, ne traite pas les suivantes, et répond 500 :
  le lot n'est pas atomique côté métier, seulement par adresse.

## Conséquences

- La limite de 20 est un choix de confort, pas une contrainte technique. L'élargir demande de revoir
  `invitation.compte` dans le même mouvement, sinon le lot est refusé en 429 avant d'être utile.
- L'interface ne peut pas dire à l'administrateur « 3 de ces 10 adresses sont déjà membres ». C'est le
  prix de l'absence d'annuaire, et il est assumé : la liste des invitations émises, elle, montre bien ce
  qui est parti.
- Le registre de cloisonnement (`app/tests/cloisonnement/registre.ts`) déclare le corps en lot. À noter
  pour ne pas s'y fier plus qu'il ne faut : la garde est posée sur le préfixe de route, donc une forge
  d'identifiant de groupe est refusée en 404 par `exigerAppartenance` **avant** toute lecture du corps.
  Le registre couvre bien la route, mais le corps en lot n'y prouve rien de plus que le corps unitaire.
- Un envoi en masse reste borné par la cadence et par l'absence de retour exploitable : la route ne
  devient pas un outil d'énumération d'adresses.
