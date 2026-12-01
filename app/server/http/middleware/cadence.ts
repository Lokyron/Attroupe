import type { Request, RequestHandler } from 'express';
import type { CleCadence, NomCadence } from '../../services/cadence.js';
import type { Contexte } from '../contexte.js';
import { ErreurHttp } from '../erreurs.js';
import { schemaInvitation } from '../schemas/groupes.js';
import { authentification } from './session.js';

// Limitation de débit (architecture §5), par couple (adresse e-mail visée, adresse IP) ET, plus largement, par
// adresse e-mail seule, par IP, par réseau /48 (IPv6) et par compte (routes authentifiées) :
//  - le COUPLE est la limite de base : depuis son IP, un tiers qui martèle l'adresse d'un autre n'épuise que son
//    propre couple, donc ne peut pas bloquer le propriétaire qui se connecte depuis une autre adresse ;
//  - l'e-mail seul, beaucoup plus large, retient une attaque répartie sur de nombreuses adresses ;
//  - l'IP seule empêche de balayer tous les comptes depuis une adresse.
//
// L'adresse du client vient de `req.ip`, que Express calcule d'après ATTROUPE_TRUST_PROXY (nombre de proxys
// de confiance en amont). Si le port est joignable DIRECTEMENT (sans le proxy), un client peut forger
// `X-Forwarded-For` et changer d'adresse à chaque requête : les clés IP et couple ne le retiennent plus, mais la
// clé e-mail tient toujours (au prix de son seuil large), et le plafond de hachages simultanés
// (services/mot-de-passe.ts) borne le coût. Le compose publie donc le port sur 127.0.0.1 par défaut
// (ATTROUPE_BIND). Contrepartie assumée : un attaquant qui dispose de nombreuses adresses peut épuiser la clé
// e-mail d'un compte précis (déni de connexion à durée limitée) — d'où le report exponentiel plutôt qu'un
// blocage définitif, et le seuil large.
//
// Une requête refusée en 429 ne crée aucune clé (services/cadence.ts) ; une requête qui finit en 503 (file de
// hachage pleine : aucun mot de passe n'a été essayé) est remboursée.

/** Premiers groupes d'une IPv6, « :: » développé, sous la forme `xxxx:xxxx:…::/bits`. */
function prefixeIpv6(ipv6: string, groupesGardes: number): string {
  const [tete = '', queue] = ipv6.split('%')[0]?.split('::') ?? [''];
  const avant = tete === '' ? [] : tete.split(':');
  const apres = queue === undefined || queue === '' ? [] : queue.split(':');
  const manquants = queue === undefined ? 0 : Math.max(0, 8 - avant.length - apres.length);
  const groupes = [...avant, ...Array<string>(manquants).fill('0'), ...apres];
  return `${groupes.slice(0, groupesGardes).map((g) => g.toLowerCase().padStart(4, '0')).join(':')}::/${String(groupesGardes * 16)}`;
}

function adresseSansPrefixe(req: Request): string {
  return (req.ip ?? 'inconnue').replace(/^::ffff:/i, '');
}

/** Adresse du client, normalisée : IPv4 mappée en IPv6 ramenée à l'IPv4, IPv6 ramenée à son préfixe /64 (un abonné en possède 2^64). */
export function adresseClient(req: Request): string {
  const adresse = adresseSansPrefixe(req);
  return adresse.includes(':') ? prefixeIpv6(adresse, 4) : adresse;
}

/** Préfixe /48 du client s'il est en IPv6 (un abonné y choisit 2^16 préfixes /64), sinon `undefined`. */
export function reseauClient(req: Request): string | undefined {
  const adresse = adresseSansPrefixe(req);
  return adresse.includes(':') ? prefixeIpv6(adresse, 3) : undefined;
}

/** Adresse e-mail telle qu'utilisée comme clé (le corps n'est pas encore validé : tout ce qui n'est pas un texte est ignoré). */
export function emailDuCorps(req: Request): string | undefined {
  const corps: unknown = req.body;
  if (typeof corps !== 'object' || corps === null || !('email' in corps) || typeof corps.email !== 'string') return undefined;
  const email = corps.email.trim().toLowerCase();
  return email === '' ? undefined : email.slice(0, 254);
}

/** Cible d'une invitation : l'adresse e-mail, sinon le nom d'utilisateur (préfixés, pour ne jamais confondre les deux espaces de noms). */
export function cibleDuCorps(req: Request): string | undefined {
  const email = emailDuCorps(req);
  if (email !== undefined) return `email:${email}`;
  const corps: unknown = req.body;
  if (typeof corps !== 'object' || corps === null || !('username' in corps) || typeof corps.username !== 'string') return undefined;
  const nom = corps.username.trim().toLowerCase();
  return nom === '' ? undefined : `username:${nom.slice(0, 64)}`;
}

/**
 * Cibles visées par la requête : celles d'un lot `emails` VALIDE (le corps entier doit passer `schemaInvitation`, déjà normalisé et
 * dédoublonné), sinon la cible unique de `cibleDuCorps`. Un lot ne doit jamais échapper aux clés par cible : chaque adresse y consomme son
 * unité, comme une invitation seule. Un lot invalide (refusé en 400 plus loin) ne débite aucune clé par cible : l'administrateur qui corrige
 * une faute de frappe ne doit pas se heurter à la cadence, ni rendre non invitables les adresses valides du lot.
 */
export function ciblesDuCorps(req: Request): string[] {
  const corps: unknown = req.body;
  if (typeof corps === 'object' && corps !== null && 'emails' in corps) {
    const resultat = schemaInvitation.safeParse(corps);
    if (!resultat.success || !('emails' in resultat.data)) return [];
    return resultat.data.emails.map((e) => `email:${e}`);
  }
  const cible = cibleDuCorps(req);
  return cible === undefined ? [] : [cible];
}

export function cleEmail(nom: NomCadence, email: string): string {
  return `${nom}:email:${email}`;
}

export function cleCouple(nom: NomCadence, email: string, adresse: string): string {
  return `${nom}:couple:${email}|${adresse}`;
}

/** À monter APRÈS la lecture du corps JSON (et, pour `compte`, après la garde de session). Refuse en 429 + `Retry-After` quand une clé est épuisée. */
export function cadence(contexte: Contexte, nom: NomCadence): RequestHandler {
  return (req, res, next) => {
    const regles = contexte.regles[nom];
    const adresse = adresseClient(req);
    const verifs: CleCadence[] = [{ cle: `${nom}:ip:${adresse}`, regle: regles.ip }];
    const reseau = reseauClient(req);
    if (reseau !== undefined) verifs.push({ cle: `${nom}:reseau:${reseau}`, regle: regles.reseau });
    if (regles.couple !== undefined || regles.email !== undefined) {
      const email = emailDuCorps(req);
      if (email !== undefined) {
        if (regles.couple !== undefined) verifs.push({ cle: cleCouple(nom, email, adresse), regle: regles.couple });
        if (regles.email !== undefined) verifs.push({ cle: cleEmail(nom, email), regle: regles.email });
      }
    }
    const parCible = regles.cibleGroupe !== undefined || regles.cible !== undefined;
    const cibles = parCible ? ciblesDuCorps(req) : [];
    if (parCible) {
      for (const cible of cibles) {
        const groupe = req.params['groupId'];
        // Sans groupe dans l'URL (route hors groupe), la clé couple n'a pas de sens : seule la cible seule s'applique.
        if (regles.cibleGroupe !== undefined && typeof groupe === 'string') verifs.push({ cle: `${nom}:cible-groupe:${cible}|${groupe}`, regle: regles.cibleGroupe });
        if (regles.cible !== undefined) verifs.push({ cle: `${nom}:cible:${cible}`, regle: regles.cible });
      }
    }
    if (regles.compte !== undefined) {
      const auth = authentification(req);
      // Une unité par cible (au moins une) : un lot de N adresses coûte N au compte, comme N invitations seules. La clé répétée est
      // débitée à chaque occurrence par `tenter`, et le tout est refusé d'un bloc : le lot est tout ou rien vis-à-vis de la cadence.
      // Le multiplicateur ne vaut que pour les routes à règle par cible (invitations) ; ailleurs, une seule unité.
      const unites = parCible ? Math.max(1, cibles.length) : 1;
      if (auth !== undefined) for (let i = 0; i < unites; i++) verifs.push({ cle: `${nom}:compte:${auth.portee.userId}`, regle: regles.compte });
    }
    const verdict = contexte.limiteur.tenter(verifs);
    if (verdict.autorise) {
      // 503 : file de hachage pleine ; 400 sur l'inscription : erreur de forme (aucun hachage ni e-mail envoyé) — l'utilisateur qui corrige sa saisie n'est pas bloqué.
      res.once('finish', () => {
        if (res.statusCode === 503 || (nom === 'inscription' && res.statusCode === 400)) verdict.rembourser();
      });
      next();
      return;
    }
    res.setHeader('Retry-After', String(verdict.retryApresSecondes));
    contexte.journal.warn('cadence.depassee', { route: nom });
    next(new ErreurHttp(429, 'cadence.depassee', verdict.retryApresSecondes));
  };
}
