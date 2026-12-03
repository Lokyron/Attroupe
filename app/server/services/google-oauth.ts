import { z } from 'zod';
import type { Env } from '../config/env.js';
import { authentifierParGoogle, creerSession } from '../db/queries/comptes.js';
import { versInstant } from '../domain/instant.js';
import { empreinteJeton, nouveauJeton } from '../domain/jetons.js';
import { echeanceSession } from '../domain/session.js';
import type { Contexte } from '../http/contexte.js';
import { ErreurHttp } from '../http/erreurs.js';
import type { MetaConnexion, SessionOuverte } from './authentification.js';

const URL_AUTORISATION_GOOGLE = 'https://accounts.google.com/o/oauth2/v2/auth';
const URL_JETON_GOOGLE = 'https://oauth2.googleapis.com/token';
const URL_PROFIL_GOOGLE = 'https://openidconnect.googleapis.com/v1/userinfo';

const schemaJetonGoogle = z.object({
  access_token: z.string().min(1),
});

const schemaProfilGoogle = z.object({
  sub: z.string().min(1),
  email: z.email(),
  email_verified: z.boolean().optional().default(false),
  name: z.string().optional(),
});

export interface ProfilGoogleRecu {
  readonly sub: string;
  readonly email: string;
  readonly emailVerifie: boolean;
  readonly nom: string;
}

export function googleConfigure(env: Pick<Env, 'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET'>): boolean {
  return env.GOOGLE_CLIENT_ID !== undefined && env.GOOGLE_CLIENT_SECRET !== undefined;
}

export function uriRedirectionGoogle(env: Pick<Env, 'ATTROUPE_BASE_URL'>): string {
  return `${env.ATTROUPE_BASE_URL}/api/auth/google/retour`;
}

export function construireUrlAutorisationGoogle(
  env: Pick<Env, 'ATTROUPE_BASE_URL' | 'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET'>,
  state: string,
): string {
  if (!googleConfigure(env) || env.GOOGLE_CLIENT_ID === undefined) {
    throw new ErreurHttp(404, 'auth.google_non_configure');
  }
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: uriRedirectionGoogle(env),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  return `${URL_AUTORISATION_GOOGLE}?${params.toString()}`;
}

export async function echangerCodeContreProfilGoogle(
  env: Pick<Env, 'ATTROUPE_BASE_URL' | 'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET'>,
  code: string,
  fetchFn: typeof fetch = fetch,
): Promise<ProfilGoogleRecu> {
  if (!googleConfigure(env) || env.GOOGLE_CLIENT_ID === undefined || env.GOOGLE_CLIENT_SECRET === undefined) {
    throw new ErreurHttp(404, 'auth.google_non_configure');
  }

  const corps = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    code,
    redirect_uri: uriRedirectionGoogle(env),
    grant_type: 'authorization_code',
  });

  const repJeton = await fetchFn(URL_JETON_GOOGLE, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: corps.toString(),
    signal: AbortSignal.timeout(10_000),
  });
  if (!repJeton.ok) {
    throw new ErreurHttp(502, 'auth.google_echec');
  }
  const jeton = schemaJetonGoogle.safeParse(await repJeton.json());
  if (!jeton.success) {
    throw new ErreurHttp(502, 'auth.google_echec');
  }

  const repProfil = await fetchFn(URL_PROFIL_GOOGLE, {
    headers: { authorization: `Bearer ${jeton.data.access_token}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!repProfil.ok) {
    throw new ErreurHttp(502, 'auth.google_echec');
  }
  const profil = schemaProfilGoogle.safeParse(await repProfil.json());
  if (!profil.success) {
    throw new ErreurHttp(502, 'auth.google_echec');
  }

  return {
    sub: profil.data.sub,
    email: profil.data.email,
    emailVerifie: profil.data.email_verified,
    nom: profil.data.name?.trim() || profil.data.email.split('@')[0] || 'Ami',
  };
}

export function connecterAvecGoogle(
  contexte: Contexte,
  profil: ProfilGoogleRecu,
  meta: MetaConnexion,
): SessionOuverte {
  const maintenant = contexte.horloge();
  const resultat = authentifierParGoogle(
    contexte.base,
    {
      googleSub: profil.sub,
      email: profil.email,
      emailVerifie: profil.emailVerifie,
      nomAffiche: profil.nom,
      inscriptionOuverte: contexte.env.ATTROUPE_REGISTRATION === 'open',
    },
    versInstant(maintenant),
  );

  if (!resultat.ok) {
    if (resultat.raison === 'inscription_fermee') throw new ErreurHttp(403, 'inscription.fermee');
    if (resultat.raison === 'email_non_verifie') throw new ErreurHttp(403, 'auth.google_email_non_verifie');
    throw new ErreurHttp(403, 'auth.compte_desactive');
  }

  const jeton = nouveauJeton();
  const expireLe = echeanceSession(maintenant, maintenant);
  creerSession(contexte.base, resultat.preuve, {
    empreinte: empreinteJeton(jeton),
    maintenant: versInstant(maintenant),
    expireLe: versInstant(expireLe),
    userAgent: meta.userAgent,
    ipHash: meta.ipHash,
  });
  return { jeton, expireLe };
}
