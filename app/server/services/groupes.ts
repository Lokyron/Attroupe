import type { Authentification } from '../http/middleware/session.js';
import { ErreurHttp } from '../http/erreurs.js';
import type { Contexte } from '../http/contexte.js';
import {
  creerGroupe,
  lireGroupe,
  modifierGroupe as modifierGroupeEnBase,
  supprimerGroupe as supprimerGroupeEnBase,
  type Groupe,
} from '../db/queries/groupes.js';
import {
  creerOuRemplacerQrInvitation,
  inviterParEmail,
  inviterParNomUtilisateur,
  lireQrInvitationActive,
  renvoyerInvitation as renvoyerInvitationEnBase,
  revoquerInvitation as revoquerInvitationEnBase,
  revoquerQrInvitation,
} from '../db/queries/invitations.js';
import { changerRole as changerRoleEnBase, quitter as quitterEnBase, retirerMembre as retirerMembreEnBase } from '../db/queries/membres.js';
import { lireProfil } from '../db/queries/comptes.js';
import { lireConfigImmich } from '../db/queries/immich.js';
import type { GroupScope } from '../db/scope.js';
import { chiffrerCleImmich, dechiffrerCleImmich } from '../domain/immich.js';
import { plus, versInstant } from '../domain/instant.js';
import { empreinteJeton, nouveauJeton } from '../domain/jetons.js';
import { DUREE_INVITATION_MS, emailInvitation } from './emails.js';

// Cas d'usage du groupe, des membres et des invitations émises (lot 3). Chaque fonction reçoit le `GroupScope` posé par
// `exigerAppartenance` : jamais d'identifiant de groupe en paramètre. Les droits (administrateur) sont posés sur les routes
// par `exigerAdminGroupe` ; les règles d'intégrité (ADR-0009) sont appliquées dans db/queries/membres.ts, dans la
// transaction même de l'écriture.

export interface DetailGroupe extends Groupe {
  readonly id: string;
  readonly mon_role: 'admin' | 'member';
  readonly mon_appartenance_id: string;
  readonly fonctionnalites: {
    readonly photos: boolean;
  };
}

export function detailGroupe(scope: GroupScope): DetailGroupe {
  const groupe = lireGroupe(scope);
  // Le groupe a été vu par exigerAppartenance quelques instants plus tôt ; s'il disparaît entre-temps, il n'existe plus pour l'appelant.
  if (groupe === undefined) throw new ErreurHttp(404, 'groupe.introuvable');
  return {
    id: scope.groupId,
    ...groupe,
    mon_role: scope.role,
    mon_appartenance_id: scope.membershipId,
    fonctionnalites: {
      photos: lireConfigImmich(scope) !== undefined,
    },
  };
}

export function modifierGroupe(
  contexte: Contexte,
  scope: GroupScope,
  champs: { name?: string | undefined; default_currency_code?: string | undefined; time_zone?: string | undefined },
): DetailGroupe {
  const resultat = modifierGroupeEnBase(scope, champs, versInstant(contexte.horloge()));
  if (resultat === 'devise_inconnue') throw new ErreurHttp(400, 'groupe.devise_inconnue');
  if (resultat === 'introuvable') throw new ErreurHttp(404, 'groupe.introuvable');
  return detailGroupe(scope);
}

export function supprimerGroupeService(contexte: Contexte, scope: GroupScope): void {
  // Diffusion AVANT la suppression : le diffuseur revérifie l'appartenance au groupe avant chaque envoi, et elle échoue dès que le
  // groupe est supprimé — l'événement serait perdu. Tout est synchrone (écriture SSE, puis UPDATE better-sqlite3) dans un seul
  // processus : aucune autre requête ne s'intercale, et un client qui recharge sur l'événement trouve déjà le groupe disparu.
  // `exigerAdminGroupe` vient de relire le groupe, donc la suppression ne peut échouer que par une anomalie interne (0 ligne
  // modifiée) : le 404 ci-dessous est une garde défensive, pas un cas attendu. Dans ce cas seulement, les membres auraient reçu
  // un événement sans effet, qui ne leur ferait recharger que ce 404.
  contexte.diffuseur.diffuser(scope, { type: 'groupe.supprime', ressource: 'groupe', id: scope.groupId, parent_id: null });
  const ok = supprimerGroupeEnBase(scope, versInstant(contexte.horloge()));
  if (!ok) throw new ErreurHttp(404, 'groupe.introuvable');
}

/** Crée un groupe dont l'appelant devient administrateur. Un compte peut en avoir plusieurs. */
export function creerNouveauGroupe(
  contexte: Contexte,
  auth: Authentification,
  corps: { name: string; default_currency_code: string; time_zone: string },
): { id: string; name: string; mon_role: 'admin' } {
  const resultat = creerGroupe(auth.portee, corps, versInstant(contexte.horloge()));
  if (resultat === 'devise_inconnue') throw new ErreurHttp(400, 'groupe.devise_inconnue');
  return { id: resultat.groupId, name: corps.name, mon_role: 'admin' };
}

export function changerRole(contexte: Contexte, scope: GroupScope, membreId: string, role: 'admin' | 'member'): void {
  const resultat = changerRoleEnBase(scope, membreId, role, versInstant(contexte.horloge()));
  if (resultat === 'introuvable') throw new ErreurHttp(404, 'membre.introuvable');
  if (resultat === 'inactif') throw new ErreurHttp(409, 'membre.inactif');
  if (resultat === 'dernier_admin') throw new ErreurHttp(409, 'groupe.dernier_admin');
}

export function retirerMembre(contexte: Contexte, scope: GroupScope, membreId: string): void {
  const resultat = retirerMembreEnBase(scope, membreId, versInstant(contexte.horloge()));
  if (resultat === 'introuvable') throw new ErreurHttp(404, 'membre.introuvable');
  if (resultat === 'soi_meme') throw new ErreurHttp(409, 'membre.retrait_de_soi');
  if (resultat === 'inactif') throw new ErreurHttp(409, 'membre.inactif');
  if (resultat === 'dernier_admin') throw new ErreurHttp(409, 'groupe.dernier_admin');
  // Fermeture ACTIVE de ses flux temps réel dans CE groupe. Le filet reste la revérification avant chaque envoi (services/temps-reel.ts).
  contexte.diffuseur.fermerMembre(scope, membreId);
}

export function quitter(contexte: Contexte, scope: GroupScope): void {
  const resultat = quitterEnBase(scope, versInstant(contexte.horloge()));
  if (resultat === 'dernier_admin') throw new ErreurHttp(409, 'groupe.dernier_admin');
  contexte.diffuseur.fermerMembre(scope, scope.membershipId);
}

export type CorpsInvitation =
  | { readonly email: string; readonly role: 'admin' | 'member'; readonly message: string | null }
  | { readonly emails: readonly string[]; readonly role: 'admin' | 'member'; readonly message: string | null }
  | { readonly username: string; readonly role: 'admin' | 'member'; readonly message: string | null };

/**
 * Émet une invitation. La réponse est la même que l'invitation ait été créée ou non (nom inconnu, déjà membre, déjà invité…) :
 * l'émission ne sert pas à sonder l'annuaire. L'administrateur voit le résultat dans la liste des invitations émises.
 */
export function inviter(contexte: Contexte, auth: Authentification, scope: GroupScope, corps: CorpsInvitation): void {
  const maintenant = contexte.horloge();
  const expireLe = versInstant(plus(maintenant, DUREE_INVITATION_MS));
  if ('email' in corps || 'emails' in corps) {
    const groupe = detailGroupe(scope);
    const invitant = lireProfil(auth.portee).display_name;
    // Une transaction par adresse (dans inviterParEmail) : une adresse déjà invitée n'annule pas les autres.
    for (const email of 'emails' in corps ? corps.emails : [corps.email]) {
      inviterParEmail(
        scope,
        {
          email,
          role: corps.role,
          message: corps.message,
          expireLe,
          fabriquerEmail: (invitationId) =>
            emailInvitation({ to: email, invitant, groupe: groupe.name, groupeId: scope.groupId, message: corps.message }, invitationId),
        },
        versInstant(maintenant),
      );
    }
    return;
  }
  inviterParNomUtilisateur(scope, { username: corps.username, role: corps.role, message: corps.message, expireLe }, versInstant(maintenant));
}

export function revoquerInvitation(contexte: Contexte, scope: GroupScope, invitationId: string): void {
  const resultat = revoquerInvitationEnBase(scope, invitationId, versInstant(contexte.horloge()));
  if (resultat === 'introuvable') throw new ErreurHttp(404, 'invitation.introuvable');
  if (resultat === 'non_en_attente') throw new ErreurHttp(409, 'invitation.non_en_attente');
}

export function renvoyerInvitation(contexte: Contexte, auth: Authentification, scope: GroupScope, invitationId: string): void {
  const maintenant = contexte.horloge();
  const expireLe = versInstant(plus(maintenant, DUREE_INVITATION_MS));
  const groupe = detailGroupe(scope);
  const invitant = lireProfil(auth.portee).display_name;
  const resultat = renvoyerInvitationEnBase(
    scope,
    invitationId,
    {
      expireLe,
      fabriquerEmail: (nouvelId, email, message) =>
        emailInvitation({ to: email, invitant, groupe: groupe.name, groupeId: scope.groupId, message }, nouvelId),
    },
    versInstant(maintenant),
  );
  if (resultat === 'introuvable') throw new ErreurHttp(404, 'invitation.introuvable');
  if (resultat === 'non_en_attente') throw new ErreurHttp(409, 'invitation.non_en_attente');
  if (resultat === 'pas_par_email') throw new ErreurHttp(409, 'invitation.non_renvoyable');
}

export interface QrInvitationInfo {
  readonly code: string;
  readonly url: string;
  readonly expires_at: string;
}

function chiffrerCodeQr(code: string, cleChiffrement: string): string {
  const chiffree = chiffrerCleImmich(code, cleChiffrement);
  return `${chiffree.nonce.toString('base64')}:${chiffree.cipher.toString('base64')}`;
}

function dechiffrerCodeQr(tokenEncrypted: string, cleChiffrement: string): string {
  const [nonceB64, cipherB64] = tokenEncrypted.split(':');
  if (nonceB64 === undefined || cipherB64 === undefined || nonceB64 === '' || cipherB64 === '') {
    throw new Error('Jeton QR chiffré mal formé.');
  }
  return dechiffrerCleImmich(Buffer.from(cipherB64, 'base64'), Buffer.from(nonceB64, 'base64'), cleChiffrement);
}

function urlQrInvitation(contexte: Contexte, code: string): string {
  const base = contexte.env.ATTROUPE_BASE_URL.replace(/\/+$/, '');
  return `${base}/invitation#code=${code}`;
}

function creerNouveauQr(contexte: Contexte, scope: GroupScope): QrInvitationInfo {
  const maintenant = contexte.horloge();
  const expireLe = versInstant(plus(maintenant, DUREE_INVITATION_MS));
  const code = nouveauJeton();
  const tokenHash = empreinteJeton(code);
  const tokenEncrypted = chiffrerCodeQr(code, contexte.env.ATTROUPE_ENCRYPTION_KEY);
  creerOuRemplacerQrInvitation(scope, { tokenHash, tokenEncrypted, expireLe }, versInstant(maintenant));
  return { code, url: urlQrInvitation(contexte, code), expires_at: expireLe };
}

export function obtenirQrInvitation(contexte: Contexte, scope: GroupScope): QrInvitationInfo {
  const maintenant = versInstant(contexte.horloge());
  const active = lireQrInvitationActive(scope, maintenant);
  if (active !== undefined) {
    const code = dechiffrerCodeQr(active.token_encrypted, contexte.env.ATTROUPE_ENCRYPTION_KEY);
    return { code, url: urlQrInvitation(contexte, code), expires_at: active.expires_at };
  }
  return creerNouveauQr(contexte, scope);
}

export function regenererQrInvitation(contexte: Contexte, scope: GroupScope): QrInvitationInfo {
  return creerNouveauQr(contexte, scope);
}

export function revoquerQrInvitationService(contexte: Contexte, scope: GroupScope): void {
  revoquerQrInvitation(scope, versInstant(contexte.horloge()));
}
