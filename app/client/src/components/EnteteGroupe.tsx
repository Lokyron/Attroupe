import type { ReactNode } from 'react';
import { useModeInterface } from '../hooks/useModeInterface';
import { t } from '../i18n';
import { useGroupe } from './FournisseurGroupe';
import {
  IconeCalendrier,
  IconeCamera,
  IconeGroupes,
  IconeListe,
  IconeMessage,
  IconeRecu,
  IconeRetour,
  IconeSondage,
} from './Icones';

export type OngletGroupe = 'apercu' | 'agenda' | 'listes' | 'sondages' | 'depenses' | 'fils' | 'photos';

export interface PropsEnteteGroupe {
  readonly ongletActif: OngletGroupe;
  readonly titre?: string | undefined;
  readonly meta?: ReactNode | undefined;
  readonly actions?: ReactNode | undefined;
  readonly lienRetour?: { readonly href: string; readonly libelle: string } | undefined;
}

/** En-tête compact partagé par toutes les pages internes d'un groupe + barre d'onglets défilable. */
export function EnteteGroupe({ ongletActif, titre, meta, actions, lienRetour }: PropsEnteteGroupe) {
  const modeInterface = useModeInterface();
  const { groupId, groupe, nom } = useGroupe();
  const base = `#/groupe/${encodeURIComponent(groupId)}`;
  // `nom` vient de `moi.groupes` dès le premier rendu : plus de « Groupe » puis saut vers le vrai nom.
  const nomAffiche = nom !== '' ? nom : t('nav.groupe');
  const titreAffiche = titre ?? nomAffiche;
  // Inconnu avant la lecture : l'onglet n'est pas affiché plutôt qu'affiché à faux.
  const afficherPhotos = groupe?.fonctionnalites.photos ?? false;

  const onglets: Array<{
    readonly id: OngletGroupe;
    readonly href: string;
    readonly libelle: string;
    readonly icone: ReactNode;
    readonly visible?: boolean;
  }> = [
    { id: 'apercu', href: base, libelle: t('groupe_nav.apercu'), icone: <IconeGroupes className="icone-sm" /> },
    { id: 'agenda', href: `${base}/agenda`, libelle: t('groupe_nav.agenda'), icone: <IconeCalendrier className="icone-sm" /> },
    { id: 'listes', href: `${base}/listes`, libelle: t('groupe_nav.listes'), icone: <IconeListe className="icone-sm" /> },
    { id: 'sondages', href: `${base}/sondages`, libelle: t('groupe_nav.sondages'), icone: <IconeSondage className="icone-sm" /> },
    { id: 'depenses', href: `${base}/depenses`, libelle: t('groupe_nav.depenses'), icone: <IconeRecu className="icone-sm" /> },
    { id: 'fils', href: `${base}/fils`, libelle: t('groupe_nav.fils'), icone: <IconeMessage className="icone-sm" /> },
    {
      id: 'photos',
      href: `${base}/albums`,
      libelle: t('groupe_nav.photos'),
      icone: <IconeCamera className="icone-sm" />,
      visible: afficherPhotos,
    },
  ];
  const ongletsVisibles = onglets.filter((o) => o.visible !== false);

  if (modeInterface === 'pc') {
    const afficherBandeau =
      titre !== undefined || actions !== undefined || lienRetour !== undefined || meta !== undefined;
    return (
      <>
        <nav className="d-group-tabs-bar" aria-label={nomAffiche}>
          {ongletsVisibles.map((o) => {
            const actif = o.id === ongletActif;
            return (
              <a
                key={o.id}
                href={o.href}
                className={`d-group-tab${actif ? ' is-active' : ''}`}
                style={{ textDecoration: 'none' }}
                aria-current={actif ? 'page' : undefined}
              >
                {o.icone}
                <span>{o.libelle}</span>
              </a>
            );
          })}
        </nav>
        {afficherBandeau && (
          <header
            className={`d-carte${groupe?.cover_url !== null && groupe?.cover_url !== undefined ? ' d-carte-couverture' : ''}`}
            style={{
              padding: 'var(--espace-3) var(--espace-4)',
              ...(groupe?.cover_url !== null && groupe?.cover_url !== undefined
                ? {
                    background: `linear-gradient(180deg, rgba(15, 23, 42, 0.48) 0%, rgba(15, 23, 42, 0.76) 100%), url("${groupe.cover_url}") center / cover no-repeat`,
                  }
                : {}),
            }}
          >
            <div className="d-carte-head">
              <div className="stack-sm" style={{ gap: '0.25rem', minWidth: 0 }}>
                {lienRetour !== undefined && (
                  <a
                    href={lienRetour.href}
                    className="link-btn"
                    style={{ width: 'fit-content', textDecoration: 'none' }}
                  >
                    <IconeRetour className="icone-sm" />
                    <span>{lienRetour.libelle}</span>
                  </a>
                )}
                <div className="flex gap-2" style={{ flexWrap: 'wrap', alignItems: 'baseline' }}>
                  <h2 style={{ fontSize: '1.25rem', fontWeight: 700, margin: 0 }}>{titreAffiche}</h2>
                  {titre !== undefined && titre !== nomAffiche && (
                    <span className="text-xs text-muted">{nomAffiche}</span>
                  )}
                </div>
                {meta !== undefined && <div className="groupe-meta">{meta}</div>}
              </div>
              {actions !== undefined && (
                <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                  {actions}
                </div>
              )}
            </div>
          </header>
        )}
      </>
    );
  }

  return (
    <header className="m-carte" style={{ padding: 'var(--espace-3)' }}>
      <div className="m-section-head m-wrap">
        <div className="m-stack-sm" style={{ gap: '0.2rem', minWidth: 0, flex: '1 1 auto' }}>
          {lienRetour !== undefined && (
            <a
              href={lienRetour.href}
              className="m-link-action"
              style={{ width: 'fit-content', textDecoration: 'none', paddingLeft: 0 }}
            >
              <IconeRetour className="icone-sm" />
              <span>{lienRetour.libelle}</span>
            </a>
          )}
          <div className="m-row m-wrap" style={{ alignItems: 'baseline' }}>
            <h2 className="m-section-title" style={{ fontSize: 'var(--taille-l)' }}>
              {titreAffiche}
            </h2>
            {titre !== undefined && titre !== nomAffiche && <span className="text-xs m-muted">{nomAffiche}</span>}
          </div>
          {meta !== undefined && <div className="m-row m-wrap">{meta}</div>}
        </div>
        {actions !== undefined && <div className="m-row m-wrap">{actions}</div>}
      </div>
      <nav className="m-pills-scroll" aria-label={nomAffiche}>
        {ongletsVisibles.map((o) => {
          const actif = o.id === ongletActif;
          return (
            <a
              key={o.id}
              href={o.href}
              className={`m-pill m-pill--compact${actif ? ' m-is-active' : ''}`}
              style={{ textDecoration: 'none' }}
              aria-current={actif ? 'page' : undefined}
            >
              {o.icone}
              <span>{o.libelle}</span>
            </a>
          );
        })}
      </nav>
    </header>
  );
}
