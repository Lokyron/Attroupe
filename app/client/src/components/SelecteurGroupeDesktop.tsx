import { useEffect, useRef, useState } from 'react';
import type { GroupeResume } from '../api/groupes';
import { t } from '../i18n';
import { badgeDeGroupe } from '../lib/icone-groupe';
import { COULEURS_GROUPES } from '../pages/tableau/selecteurs';
import { IconeCoche, IconeGroupes } from './Icones';

interface PropsSelecteurGroupeDesktop {
  readonly groupes: readonly GroupeResume[];
  readonly groupeCourant: string;
  readonly libelleTousGroupes: string;
  readonly onChoisir: (hash: string) => void;
}

/** Sélecteur visuel de groupe dans la barre supérieure desktop (badge coloré + icône + menu). */
export function SelecteurGroupeDesktop({
  groupes,
  groupeCourant,
  libelleTousGroupes,
  onChoisir,
}: PropsSelecteurGroupeDesktop) {
  const [ouvert, setOuvert] = useState(false);
  const conteneurRef = useRef<HTMLDivElement>(null);

  const indexActif = groupes.findIndex((g) => g.group_id === groupeCourant);
  const groupeActif = indexActif >= 0 ? groupes[indexActif] : undefined;
  const couleurActive =
    indexActif >= 0 ? (COULEURS_GROUPES[indexActif % COULEURS_GROUPES.length] ?? 'indigo') : 'indigo';
  const badgeActif = groupeActif !== undefined ? badgeDeGroupe(groupeActif.icon, groupeActif.name) : null;

  useEffect(() => {
    if (!ouvert) return;
    const surClicExterieur = (e: MouseEvent): void => {
      if (conteneurRef.current !== null && !conteneurRef.current.contains(e.target as Node)) {
        setOuvert(false);
      }
    };
    const surTouche = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOuvert(false);
    };
    document.addEventListener('mousedown', surClicExterieur);
    document.addEventListener('keydown', surTouche);
    return () => {
      document.removeEventListener('mousedown', surClicExterieur);
      document.removeEventListener('keydown', surTouche);
    };
  }, [ouvert]);

  const selectionner = (hash: string): void => {
    setOuvert(false);
    onChoisir(hash);
  };

  return (
    <div ref={conteneurRef} className="d-group-switcher">
      <button
        type="button"
        className={`d-group-switcher-btn${ouvert ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={ouvert}
        aria-label={t('nav.selecteur')}
        onClick={() => setOuvert((v) => !v)}
      >
        {groupeActif !== undefined && badgeActif !== null ? (
          <span
            className={`d-group-switcher-badge couleur-${couleurActive}${badgeActif.estEmoji ? ' est-emoji' : ''}`}
            aria-hidden="true"
          >
            {badgeActif.texte}
          </span>
        ) : (
          <span className="d-group-switcher-badge est-tous" aria-hidden="true">
            <IconeGroupes className="icone-sm" />
          </span>
        )}
        <span className="d-group-switcher-meta">
          <span className="d-group-switcher-eyebrow">
            {groupeActif !== undefined ? t('nav.selecteur_groupe_actif') : t('nav.selecteur_vue_globale')}
          </span>
          <span className="d-group-switcher-name">
            {groupeActif !== undefined ? groupeActif.name : libelleTousGroupes}
          </span>
        </span>
        <svg
          className="d-group-switcher-chevron"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {ouvert && (
        <div className="d-group-switcher-menu" role="listbox" aria-label={t('nav.selecteur')}>
          <button
            type="button"
            role="option"
            aria-selected={groupeCourant === ''}
            className={`d-group-switcher-item${groupeCourant === '' ? ' is-active' : ''}`}
            onClick={() => selectionner('#/')}
          >
            <span className="d-group-switcher-item-badge est-tous" aria-hidden="true">
              <IconeGroupes className="icone-sm" />
            </span>
            <span className="d-group-switcher-item-main">
              <span className="d-group-switcher-item-name">{libelleTousGroupes}</span>
            </span>
            {groupeCourant === '' && <IconeCoche className="icone-sm d-group-switcher-check" />}
          </button>

          {groupes.length > 0 && (
            <div className="d-group-switcher-sep" aria-hidden="true">
              {t('nav.selecteur_liste_groupes')}
            </div>
          )}

          {groupes.map((g, index) => {
            const actif = g.group_id === groupeCourant;
            const couleur = COULEURS_GROUPES[index % COULEURS_GROUPES.length] ?? 'indigo';
            const badge = badgeDeGroupe(g.icon, g.name);
            return (
              <button
                key={g.group_id}
                type="button"
                role="option"
                aria-selected={actif}
                className={`d-group-switcher-item couleur-${couleur}${actif ? ' is-active' : ''}`}
                onClick={() => selectionner(`#/groupe/${encodeURIComponent(g.group_id)}`)}
              >
                <span
                  className={`d-group-switcher-item-badge${badge.estEmoji ? ' est-emoji' : ''}`}
                  aria-hidden="true"
                >
                  {badge.texte}
                </span>
                <span className="d-group-switcher-item-main">
                  <span className="d-group-switcher-item-name">{g.name}</span>
                  <span className="d-group-switcher-item-role">
                    {t(g.role === 'admin' ? 'groupe.role_admin_court' : 'groupe.role_member_court')}
                  </span>
                </span>
                {actif && <IconeCoche className="icone-sm d-group-switcher-check" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
