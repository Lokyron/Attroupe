import { useMemo, useState, type MouseEvent } from 'react';
import { aujourdhui } from '../agenda/dates';
import { repondre, type ReponsePresence } from '../api/evenements';
import type { Moi } from '../api/groupes';
import { ApercuEvenementDialog, type ApercuCible } from '../components/ApercuEvenementDialog';
import { BoiteExcuseAbsence } from '../components/BoiteExcuseAbsence';
import { ChargementPage, SqueletteCarte } from '../components/ChargementPage';
import { Erreur } from '../components/Erreur';
import {
  IconeBalance,
  IconeCalendrier,
  IconeCamera,
  IconeCoche,
  IconeEtincelles,
  IconeGroupes,
  IconeLieu,
  IconeUtilisateur,
} from '../components/Icones';
import { useModeInterface } from '../hooks/useModeInterface';
import { useTableauDeBord } from '../hooks/useTableauDeBord';
import { t } from '../i18n';
import { etatActionsCreation } from '../lib/actions-creation';
import { cleAccord } from '../lib/pluriel';
import {
  actionsAttendues,
  couleursParGroupe,
  elementsCalendrier,
  groupeDesPhotos,
  lienElementCalendrier,
  nonTermines,
  prochainEvenement,
  resumerSoldes,
  soldesParGroupe,
  type ElementCalendrier,
} from './tableau/selecteurs';
import {
  cleStatutCompact,
  formaterDateEnClair,
  formaterDateEvenement,
  formaterMontant,
  partiesSoldeAffichees,
} from './tableau/formats';

function IconeChevronDroit({ className = 'icone' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

function IconeInfo({ className = 'icone' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 16v-4" />
      <path d="M12 8h.01" />
    </svg>
  );
}

function initialesAmi(nom: string): string {
  const propre = nom.trim();
  return propre === '' ? '?' : (propre[0]?.toUpperCase() ?? '?');
}

/**
 * Tableau de bord d'accueil de l'utilisateur connecté, adapté dynamiquement au mode Téléphone ou PC.
 * - Téléphone : en-tête avec indicateur d'actions, pilule « Mon solde », prochain événement, carrousel « À faire & répondre », accès rapide « Mes groupes ».
 * - PC : ruban 4 KPIs en haut, puis grille Bento 3 colonnes (événements, à faire & répondre + soldes + amis, groupes + photos).
 */
export function TableauDeBord({ moi }: { moi: Moi }) {
  const modeInterface = useModeInterface();
  const estTelephone = modeInterface === 'telephone';
  const jourActuel = aujourdhui();
  const [envoiRsvpId, setEnvoiRsvpId] = useState<string | null>(null);
  const [excuseOuverteId, setExcuseOuverteId] = useState<string | null>(null);
  const [excuseEnregistreeId, setExcuseEnregistreeId] = useState<string | null>(null);
  const [apercu, setApercu] = useState<ApercuCible | null>(null);
  const tableau = useTableauDeBord();
  const donnees = tableau.donnees;

  const repondreDirectement = async (groupId: string, eventId: string, status: ReponsePresence): Promise<void> => {
    if (envoiRsvpId !== null) return;
    setEnvoiRsvpId(eventId);
    setExcuseEnregistreeId(null);
    try {
      await repondre(groupId, eventId, { status, guests_count: 0, comment: null });
      setExcuseOuverteId(status === 'no' ? eventId : null);
      await tableau.rafraichir();
    } finally {
      setEnvoiRsvpId(null);
    }
  };

  const enregistrerExcuse = async (groupId: string, eventId: string, raison: string): Promise<void> => {
    if (envoiRsvpId !== null) return;
    setEnvoiRsvpId(eventId);
    try {
      await repondre(groupId, eventId, {
        status: 'no',
        guests_count: 0,
        comment: raison === '' ? null : raison,
      });
      setExcuseEnregistreeId(eventId);
      await tableau.rafraichir();
    } finally {
      setEnvoiRsvpId(null);
    }
  };

  const ouvrirElement = (el: ElementCalendrier): void => {
    const horaire = formaterDateEvenement(el.starts_at, el.all_day, el.time_zone, el.ends_at);
    const lienComplet = lienElementCalendrier(el);
    if (el.sorte === 'groupe') {
      setApercu({
        sorte: 'groupe',
        groupId: el.group_id,
        eventId: el.id,
        titre: el.title,
        nomGroupe: el.group_name,
        horaire,
        lieu: el.location_name,
        lienComplet,
      });
    } else {
      setApercu({
        sorte: 'perso',
        creneauId: el.id,
        titre: el.title,
        horaire,
        lieu: el.location_name,
        lienComplet,
      });
    }
  };
  // Tant que la lecture n'a pas abouti (ou a échoué), les groupes de `moi` tiennent lieu de repli.
  const groupesConnus = donnees?.groupes ?? moi.groupes;
  const couleurParGroupe = useMemo(() => couleursParGroupe(groupesConnus), [groupesConnus]);
  // Un seul groupe : l'événement se crée d'un geste ; plusieurs : c'est la feuille « Créer » qui laisse choisir.
  const lienCreation = useMemo(() => etatActionsCreation(groupesConnus, '')[0]?.lien ?? null, [groupesConnus]);

  const tousNonTermines = useMemo(
    () => (donnees === null ? [] : nonTermines(elementsCalendrier(donnees, 'tous'), new Date(), jourActuel)),
    [donnees, jourActuel],
  );
  const prochain = useMemo(
    () => (donnees === null ? null : prochainEvenement(elementsCalendrier(donnees, 'tous'), new Date(), jourActuel)),
    [donnees, jourActuel],
  );
  const autresEvenements = useMemo(
    () => tousNonTermines.filter((el) => !(prochain !== null && el.sorte === prochain.sorte && el.id === prochain.id)).slice(0, 3),
    [tousNonTermines, prochain],
  );
  const aFaire = useMemo(
    () => actionsAttendues(tousNonTermines, moi.invitations_en_attente, prochain),
    [tousNonTermines, moi.invitations_en_attente, prochain],
  );
  const soldes = useMemo(() => soldesParGroupe(donnees?.soldes ?? []), [donnees]);
  const resumeSoldes = useMemo(() => resumerSoldes(donnees?.soldes ?? []), [donnees]);
  const groupePhotos = groupeDesPhotos(donnees?.groupes ?? [], []);
  const photos = donnees?.photos ?? [];
  const nbEvenementsParGroupe = useMemo(() => {
    const compte = new Map<string, number>();
    if (donnees === null) return compte;
    for (const ev of donnees.evenements) {
      compte.set(ev.group_id, (compte.get(ev.group_id) ?? 0) + 1);
    }
    return compte;
  }, [donnees]);

  const premierGroupeId = donnees?.groupes[0]?.group_id ?? null;
  const groupeSoldeId =
    donnees?.soldes.find((s) => s.net_minor !== 0)?.group_id ?? soldes[0]?.group_id ?? premierGroupeId;
  const premiereDevise = resumeSoldes.devises[0];
  const deviseUnique = resumeSoldes.sens !== 'multi' ? (premiereDevise?.[0] ?? 'EUR') : null;
  const totalOnVousDoit =
    deviseUnique === null || donnees === null
      ? 0
      : donnees.soldes.reduce((acc, s) => (s.net_minor > 0 ? acc + s.net_minor : acc), 0);
  const totalVousDevez =
    deviseUnique === null || donnees === null
      ? 0
      : donnees.soldes.reduce((acc, s) => (s.net_minor < 0 ? acc + Math.abs(s.net_minor) : acc), 0);

  const libelleBalanceKpi =
    resumeSoldes.sens === 'aucun' || premiereDevise === undefined
      ? formaterMontant(0, 'EUR')
      : resumeSoldes.sens === 'multi'
        ? resumeSoldes.devises.map(([dev, val]) => formaterMontant(val, dev, true)).join(' · ')
        : formaterMontant(resumeSoldes.total, premiereDevise[0], true);

  const sousBalanceKpi =
    resumeSoldes.sens === 'multi'
      ? t('tableau.stats_multi_devises', { n: String(resumeSoldes.devises.length) })
      : resumeSoldes.sens === 'positif'
        ? t('tableau.stats_on_vous_doit')
        : resumeSoldes.sens === 'negatif'
          ? t('tableau.stats_a_equilibrer')
          : t('tableau.stats_comptes_equilibre');

  const sousPiluleSolde =
    deviseUnique !== null && donnees !== null && donnees.soldes.length > 0
      ? `On te doit ${formaterMontant(totalOnVousDoit, deviseUnique)} · Tu dois ${formaterMontant(totalVousDevez, deviseUnique)}`
      : resumeSoldes.sens === 'multi'
        ? sousBalanceKpi
        : t('tableau.depenses_titre');

  const libelleActionsEnAttente =
    aFaire.total > 0
      ? `${aFaire.total} action(s) ou réponse(s) en attente`
      : 'Tout est à jour';

  const ouvrirApercuAuClic = (e: MouseEvent<HTMLAnchorElement>, el: ElementCalendrier): void => {
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
      e.preventDefault();
      ouvrirElement(el);
    }
  };

  const couleurProchain =
    prochain === null
      ? 'indigo'
      : prochain.sorte === 'perso'
        ? 'violet'
        : (couleurParGroupe.get(prochain.group_id) ?? 'indigo');

  return (
    <div className={estTelephone ? 'm-stack' : 'd-col-stack'}>
      <ChargementPage
        etat={tableau.etat}
        erreur={tableau.erreur}
        onReessayer={tableau.recharger}
        squelette={
          <>
            <SqueletteCarte />
            <SqueletteCarte />
          </>
        }
      >
        {/* Une relecture ratée garde l'écran intact : le message s'affiche à côté du contenu. */}
        {tableau.etat === 'pret' && <Erreur message={tableau.erreur} onReessayer={tableau.rafraichir} />}
        {donnees !== null && estTelephone && (
          <>
            <header className="m-hero-greeting">
              <h2 className="m-hero-title">{t('tableau.bonjour', { nom: moi.display_name })}</h2>
              <p className="m-hero-sub">{libelleActionsEnAttente}</p>
            </header>

            <a
              href={groupeSoldeId !== null ? `#/groupe/${encodeURIComponent(groupeSoldeId)}/depenses` : '#/groupes'}
              className="m-balance-pill"
              style={{ textDecoration: 'none' }}
            >
              <span className="m-row">
                <span className="m-balance-pill-icon" aria-hidden="true">
                  <IconeBalance className="icone-sm" />
                </span>
                <span>
                  <span className="fw-700" style={{ display: 'block', fontSize: 'var(--taille-s)' }}>
                    {t('tableau.solde_titre')}
                  </span>
                  <span className="text-xxs m-muted">{sousPiluleSolde}</span>
                </span>
              </span>
              <span className="m-balance-pill-figures">
                <span
                  className={`m-balance-net${
                    resumeSoldes.sens === 'positif'
                      ? ' m-balance-net--pos'
                      : resumeSoldes.sens === 'negatif'
                        ? ' m-balance-net--neg'
                        : ''
                  }`}
                >
                  {libelleBalanceKpi}
                </span>
                <IconeChevronDroit className="icone-sm" />
              </span>
            </a>

            <div className="m-stack-sm">
              <div className="m-section-head">
                <h2 className="m-section-title">
                  <IconeCalendrier />
                  <span>{t('tableau.prochain_titre')}</span>
                </h2>
                {prochain !== null && (
                  <a
                    href={lienElementCalendrier(prochain)}
                    className="m-link-action"
                    style={{ textDecoration: 'none' }}
                    onClick={(e) => ouvrirApercuAuClic(e, prochain)}
                  >
                    <span>{t('tableau.prochain_voir')}</span>
                    <IconeChevronDroit className="icone-sm" />
                  </a>
                )}
              </div>

              {prochain !== null ? (
                <article className={`m-next-carte couleur-${couleurProchain}`}>
                  <a
                    href={lienElementCalendrier(prochain)}
                    className="m-next-cover"
                    style={{
                      textDecoration: 'none',
                      background:
                        'linear-gradient(135deg, var(--c, var(--primaire)) 0%, var(--accent-agenda) 55%, var(--primaire-degrade) 100%)',
                    }}
                    onClick={(e) => ouvrirApercuAuClic(e, prochain)}
                  >
                    <div className="m-next-cover-inner">
                      <div className="m-row-between m-wrap">
                        <span className="m-next-chip">
                          <span className="m-dot" style={{ background: 'var(--c, var(--primaire-degrade))' }} aria-hidden="true" />
                          <span>{prochain.sorte === 'groupe' ? prochain.group_name : t('tableau.badge_perso')}</span>
                        </span>
                        {prochain.sorte === 'groupe' && (prochain.nb_presents ?? 0) > 0 && (
                          <span className="m-next-chip">
                            {t(cleAccord('tableau.prochain_presents', prochain.nb_presents ?? 0), {
                              n: String(prochain.nb_presents ?? 0),
                            })}
                          </span>
                        )}
                      </div>
                      <h3 className="m-next-title">{prochain.title}</h3>
                      <div className="m-next-meta">
                        <span className="m-next-meta-line">
                          <IconeCalendrier />
                          <span>{formaterDateEnClair(prochain, jourActuel)}</span>
                        </span>
                        {prochain.location_name !== null && (
                          <span className="m-next-meta-line">
                            <IconeLieu />
                            <span className="m-truncate">{prochain.location_name}</span>
                          </span>
                        )}
                        {prochain.sorte === 'groupe' &&
                          prochain.created_by_name !== undefined &&
                          prochain.created_by_name !== '' && (
                            <span className="m-next-meta-line">
                              <IconeUtilisateur />
                              <span className="m-truncate">
                                {t('evenement.organise_par', { nom: prochain.created_by_name })}
                              </span>
                            </span>
                          )}
                      </div>
                    </div>
                  </a>

                  {prochain.sorte === 'groupe' && (
                    <div className="m-next-body">
                      <div className="m-rsvp-bar" role="group" aria-label={t('presence.titre')}>
                        {(['yes', 'maybe', 'no'] as const).map((statut) => {
                          const actif = prochain.mon_statut === statut;
                          const classeEtat =
                            statut === 'yes' && actif
                              ? ' m-is-going'
                              : statut === 'maybe' && actif
                                ? ' m-is-maybe'
                                : statut === 'no' && actif
                                  ? ' m-is-declined'
                                  : '';
                          return (
                            <button
                              key={statut}
                              type="button"
                              disabled={envoiRsvpId === prochain.id}
                              aria-pressed={actif}
                              className={`m-rsvp-btn${classeEtat}`}
                              onClick={() => void repondreDirectement(prochain.group_id, prochain.id, statut)}
                            >
                              {statut === 'yes' && <IconeCoche className="icone-sm" />}
                              <span>{statut === 'no' ? t('presence.no_court') : t(`presence.${statut}`)}</span>
                            </button>
                          );
                        })}
                      </div>
                      <div className="m-row-between">
                        <span className="text-xs m-muted">
                          {t(cleStatutCompact(prochain.mon_statut))}
                        </span>
                        <a
                          href={lienElementCalendrier(prochain)}
                          className="m-link-action"
                          style={{ minHeight: '36px', textDecoration: 'none' }}
                        >
                          {t('tableau.preciser_reponse')}
                        </a>
                      </div>
                      {excuseOuverteId === prochain.id && (
                        <BoiteExcuseAbsence
                          enCours={envoiRsvpId === prochain.id}
                          enregistree={excuseEnregistreeId === prochain.id}
                          onEnregistrer={(raison) => void enregistrerExcuse(prochain.group_id, prochain.id, raison)}
                          onFermer={() => setExcuseOuverteId(null)}
                        />
                      )}
                    </div>
                  )}
                </article>
              ) : (
                <div className="m-empty">
                  <p>{donnees.groupes.length === 0 ? t('tableau.groupes_vide') : t('tableau.prochain_vide')}</p>
                  {donnees.groupes.length === 0 ? (
                    <a href="#/nouveau" className="m-btn m-btn--primary" style={{ textDecoration: 'none' }}>
                      {t('tableau.action_groupe')}
                    </a>
                  ) : lienCreation !== null ? (
                    <a href={lienCreation} className="m-btn m-btn--primary" style={{ textDecoration: 'none' }}>
                      {t('tableau.prochain_planifier')}
                    </a>
                  ) : (
                    <p className="text-xs m-muted">{t('tableau.prochain_vide_aide')}</p>
                  )}
                </div>
              )}
            </div>

            <div className="m-stack-sm">
              <div className="m-section-head">
                <h2 className="m-section-title">
                  <IconeCoche />
                  <span>{t('tableau.a_faire_titre')}</span>
                </h2>
                <span className="m-badge m-badge--primary">{aFaire.total}</span>
              </div>
              {aFaire.total > 0 ? (
                <div className="m-carousel">
                  {aFaire.invitations > 0 && (
                    <article className="m-todo-carte">
                      <div className="m-stack-sm">
                        <div className="m-row-between">
                          <span className="m-badge m-badge--primary">
                            <IconeGroupes />
                            <span>{t('nav.invitations')}</span>
                          </span>
                        </div>
                        <div className="fw-700">
                          {t(cleAccord('tableau.a_faire_invitations', aFaire.invitations), {
                            n: String(aFaire.invitations),
                          })}
                        </div>
                      </div>
                      <div className="m-todo-actions">
                        <a href="#/invitations" className="m-btn m-btn--primary m-btn--compact m-grow" style={{ textDecoration: 'none' }}>
                          {t('tableau.a_faire_repondre')}
                        </a>
                      </div>
                    </article>
                  )}
                  {aFaire.reponses.map((el) => {
                    const couleur = couleurParGroupe.get(el.group_id) ?? 'indigo';
                    return (
                      <article key={el.id} className={`m-todo-carte couleur-${couleur}`}>
                        <div className="m-stack-sm">
                          <div className="m-row-between">
                            <span className="m-badge m-badge--agenda">
                              <span className="m-dot" style={{ background: 'var(--c, var(--accent-agenda))' }} aria-hidden="true" />
                              <span className="m-truncate">{el.group_name}</span>
                            </span>
                            <span className="m-badge">{t(cleStatutCompact(el.mon_statut))}</span>
                          </div>
                          <a
                            href={lienElementCalendrier(el)}
                            className="fw-700"
                            style={{ color: 'var(--texte)', textDecoration: 'none' }}
                            onClick={(e) => ouvrirApercuAuClic(e, el)}
                          >
                            {el.title}
                          </a>
                          <p className="text-xs m-muted">{formaterDateEvenement(el.starts_at, el.all_day, el.time_zone, el.ends_at)}</p>
                        </div>
                        <div className="m-todo-actions">
                          <button
                            type="button"
                            disabled={envoiRsvpId === el.id}
                            className="m-btn m-btn--primary m-btn--compact m-grow"
                            onClick={() => void repondreDirectement(el.group_id, el.id, 'yes')}
                          >
                            {t('presence.yes')}
                          </button>
                          <button
                            type="button"
                            disabled={envoiRsvpId === el.id}
                            className="m-btn m-btn--compact"
                            onClick={() => void repondreDirectement(el.group_id, el.id, 'no')}
                          >
                            {t('presence.no_court')}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="m-banner m-banner--positif">
                  <IconeCoche />
                  <span>{t('tableau.a_faire_vide')}</span>
                </div>
              )}
            </div>

            <div className="m-stack-sm">
              <div className="m-section-head">
                <h2 className="m-section-title">
                  <IconeGroupes />
                  <span>{t('tableau.groupes_titre')}</span>
                </h2>
                <a href="#/groupes" className="m-link-action" style={{ textDecoration: 'none' }}>
                  <span>{t('tableau.voir_tout')}</span>
                  <IconeChevronDroit className="icone-sm" />
                </a>
              </div>
              {donnees.groupes.length > 0 ? (
                <div className="m-quick-groups">
                  {donnees.groupes.map((g) => {
                    const couleur = couleurParGroupe.get(g.group_id) ?? 'indigo';
                    const nbEvts = nbEvenementsParGroupe.get(g.group_id) ?? 0;
                    return (
                      <a
                        key={g.group_id}
                        href={`#/groupe/${encodeURIComponent(g.group_id)}`}
                        className={`m-quick-group-carte couleur-${couleur}`}
                        style={{ textDecoration: 'none' }}
                      >
                        <div className="m-row-between" style={{ width: '100%' }}>
                          <span className="m-quick-group-bar" style={{ background: 'var(--c, var(--primaire))' }} aria-hidden="true" />
                        </div>
                        <span className="fw-700 m-truncate" style={{ width: '100%' }}>
                          {g.name}
                        </span>
                        <span className="text-xxs m-muted">
                          {t('commun.paire_puce', {
                            a: t(g.role === 'admin' ? 'tableau.role_admin' : 'tableau.role_member'),
                            b: `${nbEvts} évts`,
                          })}
                        </span>
                      </a>
                    );
                  })}
                </div>
              ) : (
                <div className="m-empty">
                  <p>{t('tableau.groupes_vide')}</p>
                  <a href="#/nouveau" className="m-btn m-btn--primary" style={{ textDecoration: 'none' }}>
                    {t('tableau.action_groupe')}
                  </a>
                </div>
              )}
            </div>
          </>
        )}

        {donnees !== null && !estTelephone && (
          <>
            <section className="d-kpi-strip" aria-label={t('tableau.stats_titre')}>
              <a
                href={prochain !== null ? lienElementCalendrier(prochain) : (lienCreation ?? '#/nouveau')}
                className="d-kpi-tile tint-agenda"
                style={{ textDecoration: 'none' }}
                onClick={prochain !== null ? (e) => ouvrirApercuAuClic(e, prochain) : undefined}
              >
                <div className="d-kpi-meta">
                  <span className="d-kpi-label">{t('tableau.prochain_titre')}</span>
                  <span className="d-kpi-val">
                    {prochain !== null ? formaterDateEnClair(prochain, jourActuel) : t('agenda.rien')}
                  </span>
                  <span className="d-kpi-sub">
                    {prochain !== null ? prochain.title : t('tableau.prochain_planifier')}
                  </span>
                </div>
                <span className="d-kpi-icon" aria-hidden="true">
                  <IconeCalendrier />
                </span>
              </a>

              <a
                href={aFaire.invitations > 0 ? '#/invitations' : '#a-faire-titre'}
                className="d-kpi-tile tint-photos"
                style={{ textDecoration: 'none' }}
                onClick={
                  aFaire.invitations === 0
                    ? (e) => {
                        e.preventDefault();
                        const reduit = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                        document.getElementById('a-faire-titre')?.scrollIntoView({ behavior: reduit ? 'auto' : 'smooth' });
                      }
                    : undefined
                }
              >
                <div className="d-kpi-meta">
                  <span className="d-kpi-label">{t('tableau.a_faire_titre')}</span>
                  <span className="d-kpi-val">{aFaire.total}</span>
                  <span className="d-kpi-sub">{libelleActionsEnAttente}</span>
                </div>
                <span className="d-kpi-icon" aria-hidden="true">
                  <IconeCoche />
                </span>
              </a>

              <a
                href={groupeSoldeId !== null ? `#/groupe/${encodeURIComponent(groupeSoldeId)}/depenses` : '#/nouveau'}
                className={`d-kpi-tile ${
                  resumeSoldes.sens === 'positif'
                    ? 'tint-positif'
                    : resumeSoldes.sens === 'negatif'
                      ? 'tint-negatif'
                      : 'tint-primary'
                }`}
                style={{ textDecoration: 'none' }}
              >
                <div className="d-kpi-meta">
                  <span className="d-kpi-label">{t('tableau.stats_comptes_titre')}</span>
                  <span className="d-kpi-val">{libelleBalanceKpi}</span>
                  <span className="d-kpi-sub">{sousBalanceKpi}</span>
                </div>
                <span className="d-kpi-icon" aria-hidden="true">
                  <IconeBalance />
                </span>
              </a>

              <a href="#/groupes" className="d-kpi-tile tint-cyan" style={{ textDecoration: 'none' }}>
                <div className="d-kpi-meta">
                  <span className="d-kpi-label">{t('tableau.stats_rythme_titre')}</span>
                  <span className="d-kpi-val">
                    {t(cleAccord('tableau.stats_n_sorties', donnees.statistiques.nb_sorties), {
                      n: String(donnees.statistiques.nb_sorties),
                    })}
                  </span>
                  <span className="d-kpi-sub">
                    {t('tableau.stats_rythme_details', {
                      taux: String(donnees.statistiques.taux_presence),
                      hote: t(cleAccord('tableau.stats_hote', donnees.statistiques.nb_hote), {
                        n: String(donnees.statistiques.nb_hote),
                      }),
                    })}
                  </span>
                </div>
                <span className="d-kpi-icon" aria-hidden="true">
                  <IconeEtincelles />
                </span>
              </a>
            </section>

            <div className="d-bento-grid">
              <div className="d-col-stack">
                {prochain !== null ? (
                  <article className={`d-hero-event couleur-${couleurProchain}`}>
                    <div
                      className="d-hero-banner"
                      style={{
                        background:
                          'linear-gradient(135deg, var(--c, var(--primaire)) 0%, var(--accent-agenda) 55%, var(--primaire-degrade) 100%)',
                      }}
                    >
                      <div className="d-hero-top">
                        <span className="d-glass-chip">
                          <span className="d-group-dot" aria-hidden="true" />
                          <span>{prochain.sorte === 'groupe' ? prochain.group_name : t('tableau.badge_perso')}</span>
                        </span>
                        {prochain.sorte === 'groupe' && (prochain.nb_presents ?? 0) > 0 && (
                          <span className="d-glass-chip">
                            {t(cleAccord('tableau.prochain_presents', prochain.nb_presents ?? 0), {
                              n: String(prochain.nb_presents ?? 0),
                            })}
                          </span>
                        )}
                      </div>
                      <div>
                        <h2 className="d-hero-title">{prochain.title}</h2>
                        <div className="d-hero-meta">
                          <span>
                            <IconeCalendrier className="icone-sm" /> {formaterDateEnClair(prochain, jourActuel)}
                          </span>
                          {prochain.location_name !== null && (
                            <span>
                              <IconeLieu className="icone-sm" /> {prochain.location_name}
                            </span>
                          )}
                          {prochain.sorte === 'groupe' &&
                            prochain.created_by_name !== undefined &&
                            prochain.created_by_name !== '' && (
                              <span>
                                <IconeUtilisateur className="icone-sm" />{' '}
                                {t('evenement.organise_par', { nom: prochain.created_by_name })}
                              </span>
                            )}
                        </div>
                      </div>
                    </div>
                    <div className="d-hero-body">
                      {prochain.sorte === 'groupe' && (
                        <>
                          <div className="d-rsvp-seg" role="group" aria-label={t('presence.titre')}>
                            {(['yes', 'maybe', 'no'] as const).map((statut) => {
                              const actif = prochain.mon_statut === statut;
                              const classeEtat =
                                statut === 'yes' && actif
                                  ? ' is-going'
                                  : statut === 'maybe' && actif
                                    ? ' is-maybe'
                                    : statut === 'no' && actif
                                      ? ' is-declined'
                                      : '';
                              return (
                                <button
                                  key={statut}
                                  type="button"
                                  disabled={envoiRsvpId === prochain.id}
                                  aria-pressed={actif}
                                  className={`d-rsvp-btn${classeEtat}`}
                                  onClick={() => void repondreDirectement(prochain.group_id, prochain.id, statut)}
                                >
                                  {statut === 'yes' && <IconeCoche className="icone-sm" />}
                                  <span>{t(`presence.${statut}`)}</span>
                                </button>
                              );
                            })}
                          </div>
                          {excuseOuverteId === prochain.id && (
                            <BoiteExcuseAbsence
                              enCours={envoiRsvpId === prochain.id}
                              enregistree={excuseEnregistreeId === prochain.id}
                              onEnregistrer={(raison) => void enregistrerExcuse(prochain.group_id, prochain.id, raison)}
                              onFermer={() => setExcuseOuverteId(null)}
                            />
                          )}
                        </>
                      )}
                      <div className="flex-between gap-2">
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => ouvrirElement(prochain)}>
                          {t('apercu.ouvrir_complet')}
                        </button>
                        <a
                          href={lienElementCalendrier(prochain)}
                          className="btn btn-primary btn-sm"
                          style={{ textDecoration: 'none' }}
                        >
                          {t('tableau.ouvrir_espace_evenement')}
                        </a>
                      </div>
                    </div>
                  </article>
                ) : (
                  <section className="d-carte" aria-labelledby="prochain-titre">
                    <div className="d-carte-head">
                      <h2 id="prochain-titre" className="d-carte-title">
                        <IconeCalendrier />
                        <span>{t('tableau.prochain_titre')}</span>
                      </h2>
                    </div>
                    <div className="empty-state">
                      <p>{donnees.groupes.length === 0 ? t('tableau.groupes_vide') : t('tableau.prochain_vide')}</p>
                      {donnees.groupes.length === 0 ? (
                        <a href="#/nouveau" className="btn btn-primary btn-sm" style={{ textDecoration: 'none' }}>
                          {t('tableau.action_groupe')}
                        </a>
                      ) : lienCreation !== null ? (
                        <a href={lienCreation} className="btn btn-primary btn-sm" style={{ textDecoration: 'none' }}>
                          {t('tableau.prochain_planifier')}
                        </a>
                      ) : null}
                    </div>
                  </section>
                )}

                <section className="d-carte" aria-labelledby="autres-evenements-titre">
                  <div className="d-carte-head">
                    <h2 id="autres-evenements-titre" className="d-carte-title">
                      <IconeCalendrier />
                      <span>{t('tableau.autres_evenements')}</span>
                    </h2>
                    <a href="#/agenda" className="link-btn" style={{ textDecoration: 'none' }}>
                      <span>{t('tableau.agenda_tout_voir')}</span>
                      <IconeChevronDroit className="icone-sm" />
                    </a>
                  </div>
                  {autresEvenements.length > 0 ? (
                    <div className="stack-sm">
                      {autresEvenements.map((ev) => {
                        const couleur =
                          ev.sorte === 'perso' ? 'violet' : (couleurParGroupe.get(ev.group_id) ?? 'indigo');
                        return (
                          <div key={`${ev.sorte}-${ev.id}`} className={`d-event-row couleur-${couleur}`}>
                            <div className="d-event-row-head">
                              <div style={{ minWidth: 0 }}>
                                <div className="flex gap-2" style={{ marginBottom: '0.2rem' }}>
                                  <span className="d-group-dot" aria-hidden="true" />
                                  <span className="text-xs fw-600 text-muted">
                                    {t('commun.paire_puce', {
                                      a: ev.sorte === 'groupe' ? ev.group_name : t('tableau.badge_perso'),
                                      b: formaterDateEvenement(ev.starts_at, ev.all_day, ev.time_zone, ev.ends_at),
                                    })}
                                  </span>
                                </div>
                                <div className="fw-700">{ev.title}</div>
                                {(ev.location_name !== null ||
                                  (ev.sorte === 'groupe' &&
                                    ev.created_by_name !== undefined &&
                                    ev.created_by_name !== '')) && (
                                  <div className="text-xs text-muted truncate">
                                    {[
                                      ev.location_name,
                                      ev.sorte === 'groupe' &&
                                      ev.created_by_name !== undefined &&
                                      ev.created_by_name !== ''
                                        ? t('evenement.organise_par', { nom: ev.created_by_name })
                                        : null,
                                    ]
                                      .filter((x): x is string => x !== null)
                                      .join(' · ')}
                                  </div>
                                )}
                              </div>
                              {ev.sorte === 'groupe' && (
                                <span className={`badge${ev.mon_statut === 'yes' ? ' badge-positif' : ev.mon_statut === 'maybe' ? ' badge-photos' : ev.mon_statut === 'no' ? ' badge-negatif' : ''}`}>
                                  {t(cleStatutCompact(ev.mon_statut))}
                                </span>
                              )}
                            </div>
                            <div className="flex-between gap-2">
                              {ev.sorte === 'groupe' ? (
                                <div className="flex gap-1">
                                  {(['yes', 'maybe', 'no'] as const).map((statut) => (
                                    <button
                                      key={statut}
                                      type="button"
                                      disabled={envoiRsvpId === ev.id}
                                      className={`btn btn-xs ${
                                        ev.mon_statut === statut
                                          ? statut === 'yes'
                                            ? 'btn-positive'
                                            : statut === 'maybe'
                                              ? 'btn-primary'
                                              : 'btn-danger'
                                          : 'btn-secondary'
                                      }`}
                                      onClick={() => void repondreDirectement(ev.group_id, ev.id, statut)}
                                    >
                                      {statut === 'no' ? t('presence.no_court') : t(`presence.${statut}`)}
                                    </button>
                                  ))}
                                </div>
                              ) : (
                                <span />
                              )}
                              <a
                                href={lienElementCalendrier(ev)}
                                className="link-btn"
                                style={{ textDecoration: 'none' }}
                                onClick={(e) => ouvrirApercuAuClic(e, ev)}
                              >
                                <span>{t('tableau.ouvrir')}</span>
                                <IconeChevronDroit className="icone-sm" />
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="empty-state">{t('tableau.aucun_autre_evenement')}</div>
                  )}
                </section>
              </div>

              <div className="d-col-stack">
                <section className="d-carte" aria-labelledby="a-faire-titre">
                  <div className="d-carte-head">
                    <h2 id="a-faire-titre" className="d-carte-title">
                      <IconeCoche />
                      <span>{t('tableau.a_faire_titre')}</span>
                    </h2>
                    <span className="badge badge-primary">{aFaire.total}</span>
                  </div>
                  <div className="stack-sm">
                    {aFaire.total === 0 ? (
                      <div className="banner banner-positive">
                        <IconeCoche className="icone-sm" />
                        <span>{t('tableau.a_faire_vide')}</span>
                      </div>
                    ) : (
                      <>
                        {aFaire.invitations > 0 && (
                          <div className="d-todo-row">
                            <div className="d-todo-text" style={{ flex: 1 }}>
                              <span className="d-todo-title">
                                {t(cleAccord('tableau.a_faire_invitations', aFaire.invitations), {
                                  n: String(aFaire.invitations),
                                })}
                              </span>
                            </div>
                            <a href="#/invitations" className="btn btn-primary btn-xs" style={{ textDecoration: 'none' }}>
                              {t('tableau.a_faire_repondre')}
                            </a>
                          </div>
                        )}
                        {aFaire.reponses.map((el) => (
                          <div key={el.id} className="d-todo-row">
                            <a
                              href={lienElementCalendrier(el)}
                              className="d-todo-text"
                              style={{ flex: 1, textDecoration: 'none', color: 'inherit' }}
                              onClick={(e) => ouvrirApercuAuClic(e, el)}
                            >
                              <span className="d-todo-title">{el.title}</span>
                              <span className="text-xxs text-muted">
                                {t('commun.paire_puce', {
                                  a: el.group_name,
                                  b: formaterDateEvenement(el.starts_at, el.all_day, el.time_zone, el.ends_at),
                                })}
                              </span>
                            </a>
                            <div className="flex gap-1">
                              <button
                                type="button"
                                disabled={envoiRsvpId === el.id}
                                className="btn btn-positive btn-xs"
                                onClick={() => void repondreDirectement(el.group_id, el.id, 'yes')}
                              >
                                {t('presence.yes')}
                              </button>
                              <button
                                type="button"
                                disabled={envoiRsvpId === el.id}
                                className="btn btn-secondary btn-xs"
                                onClick={() => void repondreDirectement(el.group_id, el.id, 'no')}
                              >
                                {t('presence.no_court')}
                              </button>
                            </div>
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                </section>

                <section className="d-carte" aria-labelledby="solde-titre">
                  <div className="d-carte-head">
                    <h2 id="solde-titre" className="d-carte-title">
                      <IconeBalance />
                      <span>{t('tableau.solde_titre')}</span>
                    </h2>
                    {groupeSoldeId !== null && (
                      <a
                        href={`#/groupe/${encodeURIComponent(groupeSoldeId)}/depenses`}
                        className="link-btn"
                        style={{ textDecoration: 'none' }}
                      >
                        <span>{t('tableau.voir_depenses')}</span>
                      </a>
                    )}
                  </div>
                  <div className="banner banner-info">
                    <IconeInfo className="icone-sm" />
                    <span>{t('depenses.aucun_flux_bancaire')}</span>
                  </div>
                  {soldes.length > 0 ? (
                    <div className="stack-sm">
                      {soldes.map((s) => (
                        <a
                          key={s.group_id}
                          href={`#/groupe/${encodeURIComponent(s.group_id)}/depenses`}
                          className="d-todo-row"
                          style={{ textDecoration: 'none', color: 'inherit' }}
                        >
                          <span className="d-todo-text">
                            <span className="d-todo-title">{s.group_name}</span>
                            {partiesSoldeAffichees(s).map((p) => (
                              <span
                                key={p.devise}
                                className={`text-xxs fw-600 ${
                                  p.sens === 'positif'
                                    ? 'd-balance-val is-pos'
                                    : p.sens === 'negatif'
                                      ? 'd-balance-val is-neg'
                                      : 'text-muted'
                                }`}
                              >
                                {`${p.etiquette} ${p.montant}`}
                              </span>
                            ))}
                          </span>
                          <IconeChevronDroit className="icone-sm" />
                        </a>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted">{t('tableau.stats_comptes_equilibre')}</p>
                  )}
                </section>

                <section className="d-carte" aria-labelledby="amis-stats-titre">
                  <div className="d-carte-head">
                    <h2 id="amis-stats-titre" className="d-carte-title">
                      <IconeGroupes />
                      <span>{t('tableau.stats_amis_titre')}</span>
                    </h2>
                    <span className="text-xxs text-muted">{t('tableau.stats_periode')}</span>
                  </div>
                  {donnees.statistiques.amis_les_plus_vus.length === 0 ? (
                    <p className="text-xs text-muted">{t('tableau.stats_amis_vide')}</p>
                  ) : (
                    <div className="stack-sm">
                      {donnees.statistiques.amis_les_plus_vus.map((ami, idx) => (
                        <div key={ami.user_id} className="d-todo-row">
                          <span className="flex gap-2" style={{ minWidth: 0 }}>
                            <span className={`pastille-ami pastille-ami-${idx % 3}`} aria-hidden="true">
                              {initialesAmi(ami.display_name)}
                            </span>
                            <strong className="text-sm truncate">{ami.display_name}</strong>
                          </span>
                          <span className="badge badge-primary">
                            {t(cleAccord('tableau.stats_n_sorties', ami.nb_sorties), { n: String(ami.nb_sorties) })}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {donnees.statistiques.qg_groupe_nom !== null && (
                    <div className="banner banner-info">
                      <IconeLieu className="icone-sm" />
                      <span>
                        <strong>{t('commun.deux_points', { libelle: t('tableau.stats_qg_titre') })}</strong>{' '}
                        {t('tableau.stats_qg_bandeau', {
                          groupe: donnees.statistiques.qg_groupe_nom,
                          details: t('tableau.stats_qg_details', {
                            evts: t(cleAccord('tableau.stats_qg_evenements', donnees.statistiques.qg_nb_evenements), {
                              n: String(donnees.statistiques.qg_nb_evenements),
                            }),
                            amis: t(cleAccord('tableau.stats_qg_amis', donnees.statistiques.qg_nb_amis), {
                              n: String(donnees.statistiques.qg_nb_amis),
                            }),
                          }),
                        })}
                      </span>
                    </div>
                  )}
                </section>
              </div>

              <div className="d-col-stack d-bento-col-side">
                <section className="d-carte" aria-labelledby="groupes-rapide-titre">
                  <div className="d-carte-head">
                    <h2 id="groupes-rapide-titre" className="d-carte-title">
                      <IconeGroupes />
                      <span>{t('tableau.groupes_titre')}</span>
                    </h2>
                    <a href="#/groupes" className="link-btn" style={{ textDecoration: 'none' }}>
                      <span>{t('tableau.mes_groupes_voir_tous')}</span>
                      <IconeChevronDroit className="icone-sm" />
                    </a>
                  </div>
                  <div className="stack-sm">
                    {donnees.groupes.length === 0 ? (
                      <p className="text-xs text-muted">{t('tableau.groupes_vide')}</p>
                    ) : (
                      donnees.groupes.map((g) => {
                        const couleur = couleurParGroupe.get(g.group_id) ?? 'indigo';
                        return (
                          <a
                            key={g.group_id}
                            href={`#/groupe/${encodeURIComponent(g.group_id)}`}
                            className={`list-row carte-interactive couleur-${couleur}`}
                            style={{ textDecoration: 'none', color: 'var(--texte)' }}
                          >
                            <span className="flex gap-2" style={{ minWidth: 0 }}>
                              <span className="d-group-dot" aria-hidden="true" />
                              <span style={{ minWidth: 0 }}>
                                <span className="fw-700 text-sm truncate" style={{ display: 'block' }}>
                                  {g.name}
                                </span>
                                <span className="text-xxs text-muted">
                                  {t(g.role === 'admin' ? 'tableau.role_admin' : 'tableau.role_member')}
                                </span>
                              </span>
                            </span>
                            <IconeChevronDroit className="icone-sm" />
                          </a>
                        );
                      })
                    )}
                  </div>
                </section>

                {photos.length > 0 && (
                  <section className="d-carte" aria-labelledby="photos-side-titre">
                    <div className="d-carte-head">
                      <h2 id="photos-side-titre" className="d-carte-title">
                        <IconeCamera />
                        <span>{t('tableau.photos_titre')}</span>
                      </h2>
                      {groupePhotos !== undefined && (
                        <a
                          href={`#/groupe/${encodeURIComponent(groupePhotos.group_id)}/albums`}
                          className="link-btn"
                          style={{ textDecoration: 'none' }}
                        >
                          <span>{t('tableau.photos_galerie')}</span>
                        </a>
                      )}
                    </div>
                    <div className="d-photo-strip">
                      {photos.slice(0, 4).map((p) => (
                        <a
                          key={`${p.album_id}-${p.immich_asset_id}`}
                          href={`#/groupe/${encodeURIComponent(p.group_id)}/albums`}
                          className="d-photo-thumb photo-gradient"
                          title={t('tableau.photo_legende', { album: p.album_title, groupe: p.group_name })}
                        >
                          <img
                            src={p.thumbnail_url}
                            alt={t('tableau.photo_legende', { album: p.album_title, groupe: p.group_name })}
                            loading="lazy"
                            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                          />
                        </a>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            </div>
          </>
        )}
      </ChargementPage>
      <ApercuEvenementDialog
        cible={apercu}
        onFermer={() => setApercu(null)}
        onRsvpChange={() => void tableau.rafraichir()}
      />
    </div>
  );
}
