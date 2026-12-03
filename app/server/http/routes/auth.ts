import { randomBytes } from 'node:crypto';
import { Router, type Request } from 'express';
import { authentification, effacerCookieSession, hacherAdresse, poserCookieSession } from '../middleware/session.js';
import { revoquerSession } from '../../db/queries/comptes.js';
import { egalTempsConstant } from '../../domain/jetons.js';
import { versInstant } from '../../domain/instant.js';
import { connecter, demanderReinitialisation, inscrire, reinitialiser, verifierEmail } from '../../services/authentification.js';
import {
  connecterAvecGoogle,
  construireUrlAutorisationGoogle,
  echangerCodeContreProfilGoogle,
  googleConfigure,
} from '../../services/google-oauth.js';
import { cadence, adresseClient, cleCouple } from '../middleware/cadence.js';
import { ErreurHttp } from '../erreurs.js';
import type { Contexte } from '../contexte.js';
import { schemaConnexion, schemaInscription, schemaOubli, schemaReinitialisation, schemaVerification } from '../schemas/auth.js';
import { analyser } from '../schemas/valider.js';

// /api/auth : routes SANS session (sauf la déconnexion, qui est tolérante). Ordre sur chaque route :
// CSRF (global) → corps JSON (global) → cadence → validation → cas d'usage.

/** User-Agent tronqué et nettoyé : affiché dans « mes appareils », jamais interprété. */
function userAgentDe(req: Request): string | null {
  const brut = req.get('user-agent');
  // eslint-disable-next-line no-control-regex -- on retire précisément les caractères de contrôle
  const propre = brut?.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200);
  return propre === undefined || propre === '' ? null : propre;
}

const NOM_COOKIE_OAUTH_STATE = 'attroupe_oauth_state';

function lireCookie(req: Request, nom: string): string | undefined {
  const entete = req.headers.cookie;
  if (entete === undefined) return undefined;
  for (const morceau of entete.split(';')) {
    const egal = morceau.indexOf('=');
    if (egal < 0 || morceau.slice(0, egal).trim() !== nom) continue;
    return morceau.slice(egal + 1).trim();
  }
  return undefined;
}

export function routesAuth(contexte: Contexte): Router {
  const routeur = Router();

  routeur.get('/methodes', (_req, res) => {
    res.json({
      google: googleConfigure(contexte.env),
      inscription_ouverte: contexte.env.ATTROUPE_REGISTRATION === 'open',
    });
  });

  routeur.get('/google', cadence(contexte, 'connexion'), (_req, res) => {
    const state = randomBytes(24).toString('hex');
    const url = construireUrlAutorisationGoogle(contexte.env, state);
    res.cookie(NOM_COOKIE_OAUTH_STATE, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: contexte.env.ATTROUPE_BASE_URL.startsWith('https:'),
      path: '/api/auth/google',
      maxAge: 10 * 60 * 1000,
    });
    res.redirect(302, url);
  });

  routeur.get('/google/retour', cadence(contexte, 'connexion'), async (req, res) => {
    const stateCookie = lireCookie(req, NOM_COOKIE_OAUTH_STATE);
    res.clearCookie(NOM_COOKIE_OAUTH_STATE, {
      httpOnly: true,
      sameSite: 'lax',
      secure: contexte.env.ATTROUPE_BASE_URL.startsWith('https:'),
      path: '/api/auth/google',
    });

    const erreurGoogle = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    if (erreurGoogle !== undefined) {
      res.redirect(302, '/#/connexion?erreur=google_annule');
      return;
    }

    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    if (
      stateCookie === undefined ||
      state === undefined ||
      !egalTempsConstant(stateCookie, state) ||
      code === undefined ||
      code === ''
    ) {
      res.redirect(302, '/#/connexion?erreur=google_state');
      return;
    }

    try {
      const profil = await echangerCodeContreProfilGoogle(contexte.env, code);
      const session = connecterAvecGoogle(contexte, profil, {
        userAgent: userAgentDe(req),
        ipHash: hacherAdresse(contexte, adresseClient(req)),
      });
      poserCookieSession(res, contexte, session.jeton, session.expireLe);
      res.redirect(302, '/#/');
    } catch (err: unknown) {
      const codeErreur =
        err instanceof ErreurHttp && err.message === 'inscription.fermee'
          ? 'inscription_fermee'
          : err instanceof ErreurHttp && err.message === 'auth.google_email_non_verifie'
            ? 'google_email_non_verifie'
            : 'google_echec';
      res.redirect(302, `/#/connexion?erreur=${codeErreur}`);
    }
  });

  // Réponse volontairement identique que l'adresse soit nouvelle ou déjà inscrite.
  routeur.post('/inscription', cadence(contexte, 'inscription'), async (req, res) => {
    const corps = analyser(schemaInscription, req.body);
    await inscrire(contexte, { email: corps.email, username: corps.username, display_name: corps.display_name, password: corps.password });
    res.status(202).json({ ok: true });
  });

  routeur.post('/email/verification', cadence(contexte, 'jeton'), (req, res) => {
    verifierEmail(contexte, analyser(schemaVerification, req.body).token);
    res.json({ ok: true });
  });

  routeur.post('/connexion', cadence(contexte, 'connexion'), async (req, res) => {
    const corps = analyser(schemaConnexion, req.body);
    const session = await connecter(contexte, corps.email, corps.password, {
      userAgent: userAgentDe(req),
      ipHash: hacherAdresse(contexte, adresseClient(req)),
    });
    // Connexion réussie : le compteur du couple (CETTE adresse e-mail, CETTE IP) repart de zéro ; ni celui de l'IP,
    // ni celui, large, de l'adresse e-mail ne bougent.
    contexte.limiteur.oublier(cleCouple('connexion', corps.email, adresseClient(req)));
    poserCookieSession(res, contexte, session.jeton, session.expireLe);
    res.json({ ok: true });
  });

  // Tolérante : sans session valide on efface quand même le cookie et on répond 200 (déconnexion idempotente).
  routeur.post('/deconnexion', (req, res) => {
    const auth = authentification(req);
    if (auth !== undefined) revoquerSession(auth.portee, auth.sessionId, versInstant(contexte.horloge()));
    effacerCookieSession(res, contexte);
    res.json({ ok: true });
  });

  routeur.post('/mot-de-passe/oubli', cadence(contexte, 'oubli'), async (req, res) => {
    await demanderReinitialisation(contexte, analyser(schemaOubli, req.body).email);
    res.status(202).json({ ok: true });
  });

  routeur.post('/mot-de-passe/reinitialisation', cadence(contexte, 'jeton'), async (req, res) => {
    const corps = analyser(schemaReinitialisation, req.body);
    await reinitialiser(contexte, corps.token, corps.password);
    res.json({ ok: true });
  });

  return routeur;
}
