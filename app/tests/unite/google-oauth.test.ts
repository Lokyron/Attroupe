import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { authentifierParGoogle, chercherCompteActifParEmail } from '../../server/db/queries/comptes.js';
import {
  construireUrlAutorisationGoogle,
  echangerCodeContreProfilGoogle,
  googleConfigure,
} from '../../server/services/google-oauth.js';
import { baseTemporaire, type BaseTemporaire } from '../fixtures/base.js';

const T0 = '2026-12-03T18:00:00Z';

describe('authentification Google (OAuth 2.0)', () => {
  let b: BaseTemporaire;

  beforeEach(() => {
    b = baseTemporaire();
  });

  afterEach(() => {
    b.nettoyer();
  });

  it('googleConfigure et construireUrlAutorisationGoogle construisent une URL OAuth valide', () => {
    const env = {
      ATTROUPE_BASE_URL: 'https://beta.attroupe.fr',
      GOOGLE_CLIENT_ID: 'client-123',
      GOOGLE_CLIENT_SECRET: 'secret-456',
    };
    expect(googleConfigure(env)).toBe(true);
    expect(googleConfigure({ GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined })).toBe(false);

    const url = new URL(construireUrlAutorisationGoogle(env, 'state-xyz'));
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe('client-123');
    expect(url.searchParams.get('redirect_uri')).toBe('https://beta.attroupe.fr/api/auth/google/retour');
    expect(url.searchParams.get('state')).toBe('state-xyz');
    expect(url.searchParams.get('scope')).toBe('openid email profile');
  });

  it('echangerCodeContreProfilGoogle échange le code contre le profil utilisateur', async () => {
    const env = {
      ATTROUPE_BASE_URL: 'http://localhost:3000',
      GOOGLE_CLIENT_ID: 'client-123',
      GOOGLE_CLIENT_SECRET: 'secret-456',
    };
    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'tok-abc' }), { status: 200 });
      }
      if (url === 'https://openidconnect.googleapis.com/v1/userinfo') {
        return new Response(
          JSON.stringify({ sub: 'sub-999', email: 'Theo@gmail.com', email_verified: true, name: 'Théo' }),
          { status: 200 },
        );
      }
      return new Response('not found', { status: 404 });
    };

    const profil = await echangerCodeContreProfilGoogle(env, 'code-123', fakeFetch);
    expect(profil).toEqual({
      sub: 'sub-999',
      email: 'Theo@gmail.com',
      emailVerifie: true,
      nom: 'Théo',
    });
  });

  it('authentifierParGoogle crée un compte neuf, puis reconnecte via google_sub', () => {
    const premier = authentifierParGoogle(
      b.base,
      {
        googleSub: 'sub-1',
        email: 'Nouveau@gmail.com',
        emailVerifie: true,
        nomAffiche: 'Nouveau',
        inscriptionOuverte: true,
      },
      T0,
    );
    expect(premier.ok).toBe(true);
    if (premier.ok) expect(premier.cree).toBe(true);

    const compte = chercherCompteActifParEmail(b.base, 'nouveau@gmail.com');
    expect(compte).toBeDefined();
    expect(compte?.password_hash).toBeNull();

    const second = authentifierParGoogle(
      b.base,
      {
        googleSub: 'sub-1',
        email: 'autre-email@gmail.com',
        emailVerifie: true,
        nomAffiche: 'Nouveau',
        inscriptionOuverte: false,
      },
      T0,
    );
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.cree).toBe(false);
  });

  it('authentifierParGoogle refuse un inconnu si les inscriptions sont fermées ou l’e-mail non vérifié', () => {
    const ferme = authentifierParGoogle(
      b.base,
      {
        googleSub: 'sub-2',
        email: 'inconnu@gmail.com',
        emailVerifie: true,
        nomAffiche: 'Inconnu',
        inscriptionOuverte: false,
      },
      T0,
    );
    expect(ferme).toEqual({ ok: false, raison: 'inscription_fermee' });

    const nonVerifie = authentifierParGoogle(
      b.base,
      {
        googleSub: 'sub-3',
        email: 'nonverif@gmail.com',
        emailVerifie: false,
        nomAffiche: 'NonVerif',
        inscriptionOuverte: true,
      },
      T0,
    );
    expect(nonVerifie).toEqual({ ok: false, raison: 'email_non_verifie' });
  });
});
