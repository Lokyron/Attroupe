import { describe, expect, it } from 'vitest';
import {
  CLE_BANNIERE_INSTALLATION,
  doitAfficherBanniereInstallation,
  estApplicationInstallee,
} from '../../client/src/components/BanniereInstallation.js';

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
});
