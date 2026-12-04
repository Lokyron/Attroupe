import {
  accepterInvitationRecue,
  accepterParCodeQr as accepterParCodeQrEnBase,
  accepterParJeton as accepterParJetonEnBase,
  apercuParCodeQr as apercuParCodeQrEnBase,
  apercuParJeton as apercuParJetonEnBase,
  mesInvitations as mesInvitationsEnBase,
  refuserInvitationRecue,
  type ApercuInvitation,
  type InvitationRecue,
} from '../db/queries/invitations.js';
import { versInstant } from '../domain/instant.js';
import { empreinteJeton } from '../domain/jetons.js';
import type { Contexte } from '../http/contexte.js';
import { ErreurHttp } from '../http/erreurs.js';
import type { Authentification } from '../http/middleware/session.js';
import { libelleNotificationPush, pousserNotificationsWebPush } from './notifications.js';

// Invitations REÇUES (lot 3). Ici, aucune appartenance n'existe encore : tout passe par la `PorteeUtilisateur` du compte
// (invitation adressée à CE compte) ou par le secret d'un lien. Le cas d'usage traduit les issues de db/queries en erreurs HTTP.

export function mesInvitations(contexte: Contexte, auth: Authentification): InvitationRecue[] {
  return mesInvitationsEnBase(auth.portee, versInstant(contexte.horloge()));
}

export function accepter(contexte: Contexte, auth: Authentification, invitationId: string): void {
  const resultat = accepterInvitationRecue(
    auth.portee,
    invitationId,
    versInstant(contexte.horloge()),
    contexte.env.ATTROUPE_BASE_URL,
  );
  if (resultat === 'introuvable') throw new ErreurHttp(404, 'invitation.introuvable');
  if (resultat === 'deja_membre') throw new ErreurHttp(409, 'membre.deja');
  if (resultat === 'indisponible') throw new ErreurHttp(409, 'invitation.indisponible');
  if (typeof resultat === 'object') {
    pousserNotificationsWebPush(contexte, resultat.destinataires, libelleNotificationPush('member_joined', {}));
  }
}

export function refuser(contexte: Contexte, auth: Authentification, invitationId: string): void {
  if (refuserInvitationRecue(auth.portee, invitationId, versInstant(contexte.horloge())) !== 'refusee') {
    throw new ErreurHttp(404, 'invitation.introuvable');
  }
}

/** Les liens d'invitation sont `410 Gone` quand ils ont servi ou sont morts : « ce lien a été révoqué » plutôt que « inconnu » (modèle §4.4). */
const CLE_ETAT: Readonly<Record<'revoquee' | 'expiree' | 'utilisee', string>> = {
  revoquee: 'invitation.revoquee',
  expiree: 'invitation.expiree',
  utilisee: 'invitation.deja_utilisee',
};

export function apercu(contexte: Contexte, jeton: string): ApercuInvitation {
  const apercu = apercuParJetonEnBase(contexte.base, empreinteJeton(jeton), versInstant(contexte.horloge()));
  if (apercu === undefined) throw new ErreurHttp(404, 'invitation.introuvable');
  if (apercu.etat !== 'en_attente') throw new ErreurHttp(410, CLE_ETAT[apercu.etat]);
  return apercu;
}

export function accepterParJeton(contexte: Contexte, auth: Authentification, jeton: string): void {
  const resultat = accepterParJetonEnBase(
    auth.portee,
    empreinteJeton(jeton),
    versInstant(contexte.horloge()),
    contexte.env.ATTROUPE_BASE_URL,
  );
  if (typeof resultat === 'object') {
    pousserNotificationsWebPush(contexte, resultat.destinataires, libelleNotificationPush('member_joined', {}));
    return;
  }
  if (resultat === 'introuvable') throw new ErreurHttp(404, 'invitation.introuvable');
  if (resultat === 'deja_membre') throw new ErreurHttp(409, 'membre.deja');
  if (resultat === 'adresse_non_verifiee') throw new ErreurHttp(403, 'invitation.adresse_non_verifiee');
  if (resultat === 'en_attente') throw new ErreurHttp(409, 'invitation.indisponible');
  throw new ErreurHttp(410, CLE_ETAT[resultat]);
}

export function apercuCodeQr(contexte: Contexte, code: string): { readonly group_name: string; readonly member_count: number } {
  const resultat = apercuParCodeQrEnBase(contexte.base, empreinteJeton(code), versInstant(contexte.horloge()));
  if (resultat === undefined) throw new ErreurHttp(404, 'invitation.introuvable');
  if (resultat.etat === 'revoquee') throw new ErreurHttp(410, 'invitation.revoquee');
  if (resultat.etat === 'expiree') throw new ErreurHttp(410, 'invitation.expiree');
  return { group_name: resultat.group_name, member_count: resultat.member_count };
}

export function accepterCodeQr(contexte: Contexte, auth: Authentification, code: string): { readonly ok: true; readonly group_id: string } {
  const resultat = accepterParCodeQrEnBase(
    auth.portee,
    empreinteJeton(code),
    versInstant(contexte.horloge()),
    contexte.env.ATTROUPE_BASE_URL,
  );
  if (typeof resultat === 'object') {
    pousserNotificationsWebPush(contexte, resultat.destinataires, libelleNotificationPush('member_joined', {}));
    return { ok: true, group_id: resultat.group_id };
  }
  if (resultat === 'introuvable') throw new ErreurHttp(404, 'invitation.introuvable');
  if (resultat === 'deja_membre') throw new ErreurHttp(409, 'membre.deja');
  if (resultat === 'compte_inactif') throw new ErreurHttp(403, 'compte.inactif');
  if (resultat === 'revoquee') throw new ErreurHttp(410, 'invitation.revoquee');
  throw new ErreurHttp(410, 'invitation.expiree');
}
