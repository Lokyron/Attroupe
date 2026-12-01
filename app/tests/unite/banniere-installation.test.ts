import { describe, expect, it, vi } from 'vitest';
import {
  CLE_BANNIERE_INSTALLATION,
  declencherInstallation,
  detecterPlateforme,
  doitAfficherBanniereInstallation,
  estApplicationInstallee,
} from '../../client/src/lib/banniere-installation.js';

function fauxStockage(initial: Record<string, string> = {}) {
  const donnees = new Map(Object.entries(initial));
  return {
    getItem: (cle: string) => donnees.get(cle) ?? null,
    setItem: (cle: string, valeur: string) => {
      donnees.set(cle, valeur);
    },
  };
}

describe('bannière d’installation sur l’écran d’accueil', () => {
  it('détecte le mode standalone via display-mode ou navigator.standalone', () => {
    expect(estApplicationInstallee({ matchMedia: () => ({ matches: true }), navigatorStandalone: false })).toBe(true);
    expect(estApplicationInstallee({ matchMedia: () => ({ matches: false }), navigatorStandalone: true })).toBe(true);
    expect(estApplicationInstallee({ matchMedia: () => ({ matches: false }), navigatorStandalone: false })).toBe(false);
  });

  it('s’affiche par défaut dans un navigateur classique', () => {
    expect(
      doitAfficherBanniereInstallation({
        matchMedia: () => ({ matches: false }),
        navigatorStandalone: false,
        stockage: fauxStockage(),
      }),
    ).toBe(true);
  });

  it('se masque si l’application est déjà installée', () => {
    expect(
      doitAfficherBanniereInstallation({
        matchMedia: () => ({ matches: true }),
        navigatorStandalone: false,
        stockage: fauxStockage(),
      }),
    ).toBe(false);
  });

  it('reste masquée après fermeture mémorisée', () => {
    expect(
      doitAfficherBanniereInstallation({
        matchMedia: () => ({ matches: false }),
        navigatorStandalone: false,
        stockage: fauxStockage({ [CLE_BANNIERE_INSTALLATION]: '1' }),
      }),
    ).toBe(false);
  });

  it('reste affichée si le stockage lève une exception', () => {
    expect(
      doitAfficherBanniereInstallation({
        matchMedia: () => ({ matches: false }),
        navigatorStandalone: false,
        stockage: {
          getItem: () => {
            throw new Error('Stockage indisponible');
          },
          setItem: () => undefined,
        },
      }),
    ).toBe(true);
  });

  it('détecte iOS sur iPhone, iPad classique et iPadOS en mode bureau', () => {
    expect(
      detecterPlateforme({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
      }),
    ).toBe('ios');
    expect(
      detecterPlateforme({
        userAgent: 'Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X) AppleWebKit/605.1.15',
      }),
    ).toBe('ios');
    expect(
      detecterPlateforme({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      }),
    ).toBe('ios');
  });

  it('détecte Android et distingue un navigateur de bureau', () => {
    expect(
      detecterPlateforme({
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile',
      }),
    ).toBe('android');
    expect(
      detecterPlateforme({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0',
        platform: 'MacIntel',
        maxTouchPoints: 0,
      }),
    ).toBe('autre');
  });

  it('déclenche le prompt natif et retourne le choix utilisateur', async () => {
    const promptAccepte = vi.fn(async () => undefined);
    const choixAccepte = await declencherInstallation({
      prompt: promptAccepte,
      userChoice: Promise.resolve({ outcome: 'accepted' }),
    });
    expect(promptAccepte).toHaveBeenCalledTimes(1);
    expect(choixAccepte).toBe('accepted');

    const promptRefuse = vi.fn(async () => undefined);
    const choixRefuse = await declencherInstallation({
      prompt: promptRefuse,
      userChoice: Promise.resolve({ outcome: 'dismissed' }),
    });
    expect(promptRefuse).toHaveBeenCalledTimes(1);
    expect(choixRefuse).toBe('dismissed');
  });
});
