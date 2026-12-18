import { useEffect, useState, type FocusEvent } from 'react';
import {
  IconeBalance,
  IconeCalendrier,
  IconeCamera,
  IconeCloche,
  IconeListe,
  IconeSondage,
} from '../components/Icones';
import { PiedDePage } from '../components/PiedDePage';
import { t } from '../i18n';

type OngletDemo = 'soiree' | 'sondage' | 'courses' | 'comptes' | 'photos';
type PresenceDemo = 'oui' | 'peut_etre' | 'non';
type OptionSondageDemo = 'sam_14' | 'ven_20' | 'sam_21';
type IdPhotoDemo = 'chalet' | 'table' | 'toast' | 'nuit';

interface ArticleCourseDemo {
  id: string;
  libelle: string;
  qui: string;
  fait: boolean;
}

interface DefinitionSondageDemo {
  id: OptionSondageDemo;
  libelle: string;
  votesBase: number;
}

interface ReglementDemo {
  id: string;
  libelle: string;
  montant: string;
  regle: boolean;
}

interface PhotoDemo {
  id: IdPhotoDemo;
  titre: string;
  auteur: string;
  classeFond: string;
}

const ORDRE_ONGLETS: readonly OngletDemo[] = ['soiree', 'sondage', 'courses', 'comptes', 'photos'];
const DELAI_DEFILEMENT_MS = 4500;
const AVATARS_SOIREE = ['C', 'L', 'T', 'A', 'M'] as const;

const OPTIONS_SONDAGE: readonly DefinitionSondageDemo[] = [
  { id: 'sam_14', libelle: 'landing.demo_sondage_opt_1', votesBase: 5 },
  { id: 'ven_20', libelle: 'landing.demo_sondage_opt_2', votesBase: 3 },
  { id: 'sam_21', libelle: 'landing.demo_sondage_opt_3', votesBase: 2 },
];

/** Page d'accueil publique présentant Attroupe avant la connexion ou l'inscription. */
export function Landing() {
  const [onglet, setOnglet] = useState<OngletDemo>('soiree');
  const [survol, setSurvol] = useState(false);
  const [focusInterne, setFocusInterne] = useState(false);
  const [interactionManuelle, setInteractionManuelle] = useState(false);
  const [mouvementReduit, setMouvementReduit] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const [presence, setPresence] = useState<PresenceDemo>('oui');
  const [voteSondage, setVoteSondage] = useState<OptionSondageDemo>('sam_14');
  const [articles, setArticles] = useState<ArticleCourseDemo[]>([
    { id: 'fromage', libelle: t('landing.demo_course_1'), qui: t('landing.demo_qui_1'), fait: true },
    { id: 'patates', libelle: t('landing.demo_course_2'), qui: t('landing.demo_qui_2'), fait: false },
    { id: 'charcut', libelle: t('landing.demo_course_3'), qui: t('landing.demo_qui_3'), fait: false },
    { id: 'appareil', libelle: t('landing.demo_course_4'), qui: t('landing.demo_qui_4'), fait: false },
  ]);
  const [reglements, setReglements] = useState<ReglementDemo[]>([
    { id: 'r1', libelle: t('landing.demo_solde_1'), montant: t('landing.demo_solde_1_montant'), regle: false },
    { id: 'r2', libelle: t('landing.demo_solde_2'), montant: t('landing.demo_solde_2_montant'), regle: false },
  ]);
  const [photoActive, setPhotoActive] = useState<IdPhotoDemo>('chalet');

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const requete = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mettreAJour = () => setMouvementReduit(requete.matches);
    mettreAJour();
    requete.addEventListener('change', mettreAJour);
    return () => requete.removeEventListener('change', mettreAJour);
  }, []);

  const autoActif = !mouvementReduit && !survol && !focusInterne && !interactionManuelle;

  useEffect(() => {
    if (!autoActif) return undefined;
    const minuteur = window.setInterval(() => {
      setOnglet((courant) => {
        const index = ORDRE_ONGLETS.indexOf(courant);
        return ORDRE_ONGLETS[(index + 1) % ORDRE_ONGLETS.length] ?? 'soiree';
      });
    }, DELAI_DEFILEMENT_MS);
    return () => window.clearInterval(minuteur);
  }, [autoActif]);

  const choisirOnglet = (cible: OngletDemo): void => {
    setInteractionManuelle(true);
    setOnglet(cible);
  };

  const gererFocus = (): void => {
    setFocusInterne(true);
  };

  const gererPerteFocus = (e: FocusEvent<HTMLDivElement>): void => {
    if (!e.currentTarget.contains(e.relatedTarget)) {
      setFocusInterne(false);
    }
  };

  const basculerArticle = (id: string): void => {
    setInteractionManuelle(true);
    setArticles((courant) =>
      courant.map((item) => {
        if (item.id !== id) return item;
        const prochainFait = !item.fait;
        const qui =
          item.id === 'charcut'
            ? prochainFait
              ? t('landing.demo_qui_vous')
              : t('landing.demo_qui_3')
            : item.qui;
        return { ...item, fait: prochainFait, qui };
      }),
    );
  };

  const basculerReglement = (id: string): void => {
    setInteractionManuelle(true);
    setReglements((courant) =>
      courant.map((r) => (r.id === id ? { ...r, regle: !r.regle } : r)),
    );
  };

  const nbPresents = 5 + (presence === 'oui' ? 1 : 0);
  const nbPeutEtre = 2 + (presence === 'peut_etre' ? 1 : 0);

  const optionsCalculees = OPTIONS_SONDAGE.map((opt) => ({
    ...opt,
    votes: opt.votesBase + (voteSondage === opt.id ? 1 : 0),
  }));
  const maxVotes = Math.max(...optionsCalculees.map((o) => o.votes));
  const totalReponsesSondage = optionsCalculees.reduce((acc, o) => acc + o.votes, 0);

  const articlesFaits = articles.filter((a) => a.fait).length;
  const pourcentCourses = Math.round((articlesFaits / articles.length) * 100);

  const photosDemo: readonly [PhotoDemo, ...PhotoDemo[]] = [
    {
      id: 'chalet',
      titre: t('landing.demo_photo_1_titre'),
      auteur: t('landing.demo_photo_1_auteur'),
      classeFond: 'landing-photo-tuile-1',
    },
    {
      id: 'table',
      titre: t('landing.demo_photo_2_titre'),
      auteur: t('landing.demo_photo_2_auteur'),
      classeFond: 'landing-photo-tuile-2',
    },
    {
      id: 'toast',
      titre: t('landing.demo_photo_3_titre'),
      auteur: t('landing.demo_photo_3_auteur'),
      classeFond: 'landing-photo-tuile-3',
    },
    {
      id: 'nuit',
      titre: t('landing.demo_photo_4_titre'),
      auteur: t('landing.demo_photo_4_auteur'),
      classeFond: 'landing-photo-tuile-4',
    },
  ];
  const photoSelectionnee = photosDemo.find((p) => p.id === photoActive) ?? photosDemo[0];

  const libelleOnglet = (id: OngletDemo): string => {
    switch (id) {
      case 'soiree':
        return t('landing.onglet_soiree');
      case 'sondage':
        return t('landing.onglet_sondage');
      case 'courses':
        return t('landing.onglet_courses');
      case 'comptes':
        return t('landing.onglet_comptes');
      case 'photos':
        return t('landing.onglet_photos');
    }
  };

  const iconeOnglet = (id: OngletDemo) => {
    switch (id) {
      case 'soiree':
        return <IconeCalendrier />;
      case 'sondage':
        return <IconeSondage />;
      case 'courses':
        return <IconeListe />;
      case 'comptes':
        return <IconeBalance />;
      case 'photos':
        return <IconeCamera />;
    }
  };

  return (
    <div className="landing-page">
      <header className="landing-entete">
        <div className="landing-conteneur landing-entete-interne">
          <a href="#/" className="landing-marque">
            <img src="/icons/logo.png" alt={t('app.nom')} className="landing-logo" />
            <span>{t('app.nom')}</span>
          </a>

          <nav className="landing-nav" aria-label={t('nav.principale')}>
            <a href="#pourquoi">{t('landing.nav_pourquoi')}</a>
            <a href="#fonctionnalites">{t('landing.nav_fonctions')}</a>
            <a href="#comment">{t('landing.nav_comment')}</a>
            <a href="#confiance">{t('landing.nav_confiance')}</a>
            <a href="#/documentation">{t('doc.lien')}</a>
          </nav>

          <div className="landing-actions">
            <a href="#/connexion" className="bouton-secondaire landing-btn">
              {t('connexion.se_connecter')}
            </a>
            <a href="#/inscription" className="bouton-primaire landing-btn">
              {t('landing.creer_compte')}
            </a>
          </div>
        </div>
      </header>

      <main>
        <section className="landing-hero">
          <div className="landing-conteneur landing-hero-grille">
            <div>
              <span className="landing-pastille">{t('landing.hero_pastille')}</span>
              <h1>{t('landing.hero_titre')}</h1>
              <p className="landing-sous-titre">{t('landing.hero_sous_titre')}</p>
              <div className="landing-hero-actions">
                <a href="#/inscription" className="bouton-primaire landing-btn-grand">
                  {t('landing.creer_mon_compte')}
                </a>
                <a href="#fonctionnalites" className="bouton-secondaire landing-btn-grand">
                  {t('landing.hero_decouvrir')}
                </a>
              </div>
              <ul className="landing-gages">
                <li>
                  <svg className="icone landing-coche" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                  {t('landing.gage_etanche')}
                </li>
                <li>
                  <svg className="icone landing-coche" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                  {t('landing.gage_calendriers')}
                </li>
                <li>
                  <svg className="icone landing-coche" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                  {t('landing.gage_sans_banque')}
                </li>
              </ul>
            </div>

            <div
              className="landing-apercu-enveloppe"
              aria-label={t('landing.apercu_label')}
              onMouseEnter={() => setSurvol(true)}
              onMouseLeave={() => setSurvol(false)}
              onFocus={gererFocus}
              onBlur={gererPerteFocus}
            >
              <div className="landing-apercu-barre-externe">
                <div
                  className="landing-apercu-onglets"
                  role="tablist"
                  aria-label={t('landing.apercu_onglets')}
                >
                  {ORDRE_ONGLETS.map((id) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={onglet === id}
                      className={onglet === id ? 'landing-onglet actif' : 'landing-onglet'}
                      onClick={() => choisirOnglet(id)}
                    >
                      {libelleOnglet(id)}
                    </button>
                  ))}
                </div>
                {!mouvementReduit && (
                  <button
                    type="button"
                    className="landing-auto-bouton"
                    aria-label={
                      interactionManuelle
                        ? t('landing.apercu_auto_reprendre')
                        : t('landing.apercu_auto_pause')
                    }
                    title={
                      interactionManuelle
                        ? t('landing.apercu_auto_reprendre')
                        : t('landing.apercu_auto_pause')
                    }
                    onClick={() => setInteractionManuelle((v) => !v)}
                  >
                    {interactionManuelle ? (
                      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M8 5v14l11-7z" />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M6 5h4v14H6zm8 0h4v14h-4z" />
                      </svg>
                    )}
                  </button>
                )}
              </div>

              <div className="landing-telephone">
                <div className="landing-telephone-ecran">
                  <div className="landing-telephone-statut" aria-hidden="true">
                    <span className="landing-telephone-heure">{t('landing.apercu_heure')}</span>
                    <span className="landing-telephone-ilot">
                      <span className="landing-telephone-capteur" />
                    </span>
                    <span className="landing-telephone-indicateurs">
                      <svg viewBox="0 0 16 12" fill="currentColor">
                        <rect x="1" y="8" width="2.2" height="3" rx="0.6" />
                        <rect x="4.6" y="6" width="2.2" height="5" rx="0.6" />
                        <rect x="8.2" y="3.5" width="2.2" height="7.5" rx="0.6" />
                        <rect x="11.8" y="1" width="2.2" height="10" rx="0.6" />
                      </svg>
                      <svg viewBox="0 0 22 12" fill="none" stroke="currentColor" strokeWidth="1.3">
                        <rect x="1" y="2" width="17" height="8" rx="2" />
                        <rect x="3" y="4" width="11" height="4" rx="0.8" fill="currentColor" stroke="none" />
                        <path d="M19.5 4.5v3" strokeLinecap="round" />
                      </svg>
                    </span>
                  </div>

                  <div className="landing-telephone-entete">
                    <div className="landing-telephone-marque">
                      <img src="/icons/logo.png" alt={t('app.nom')} className="landing-telephone-logo" />
                      <span>{t('app.nom')}</span>
                    </div>
                    <div className="landing-telephone-groupe">
                      <span className="landing-point-groupe" aria-hidden="true" />
                      <span>{t('landing.apercu_groupe')}</span>
                    </div>
                  </div>

                  <div className="landing-telephone-contenu" role="tabpanel" key={onglet}>
                    {onglet === 'soiree' && (
                      <div className="landing-ecran-anime">
                        <div className="landing-carte-demo">
                          <span className="landing-badge landing-badge-agenda">
                            {t('landing.demo_badge_date')}
                          </span>
                          <h2 className="landing-demo-titre">{t('landing.demo_soiree_titre')}</h2>
                          <div className="landing-demo-compteurs">
                            <span key={nbPresents} className="landing-compteur-anime">
                              {t('landing.demo_presents_compteur', { n: String(nbPresents) })}
                            </span>
                            <span aria-hidden="true">{t('landing.demo_separateur')}</span>
                            <span key={`pe-${nbPeutEtre}`} className="landing-compteur-anime">
                              {t('landing.demo_peut_etre_compteur', { n: String(nbPeutEtre) })}
                            </span>
                          </div>
                          <div className="landing-avatars-pile" aria-hidden="true">
                            {AVATARS_SOIREE.map((initiale) => (
                              <span key={initiale} className="landing-avatar-mini">
                                {initiale}
                              </span>
                            ))}
                            {presence === 'oui' && (
                              <span className="landing-avatar-mini landing-avatar-vous">
                                {t('landing.demo_vous').slice(0, 1)}
                              </span>
                            )}
                            <span className="landing-fil-resume">{t('landing.demo_fil_resume')}</span>
                          </div>
                          <div className="landing-presences">
                            <button
                              type="button"
                              aria-pressed={presence === 'oui'}
                              className={presence === 'oui' ? 'landing-pilule actif' : 'landing-pilule'}
                              onClick={() => {
                                setInteractionManuelle(true);
                                setPresence('oui');
                              }}
                            >
                              {t('landing.demo_oui')}
                            </button>
                            <button
                              type="button"
                              aria-pressed={presence === 'peut_etre'}
                              className={presence === 'peut_etre' ? 'landing-pilule actif' : 'landing-pilule'}
                              onClick={() => {
                                setInteractionManuelle(true);
                                setPresence('peut_etre');
                              }}
                            >
                              {t('landing.demo_peut_etre')}
                            </button>
                            <button
                              type="button"
                              aria-pressed={presence === 'non'}
                              className={presence === 'non' ? 'landing-pilule actif' : 'landing-pilule'}
                              onClick={() => {
                                setInteractionManuelle(true);
                                setPresence('non');
                              }}
                            >
                              {t('landing.demo_non')}
                            </button>
                          </div>
                        </div>
                        <div className="landing-carte-demo landing-carte-demo-finale">
                          <span className="landing-badge landing-badge-perso">
                            {t('landing.demo_sync_badge')}
                          </span>
                          <p className="discret landing-demo-note">{t('landing.demo_sync_texte')}</p>
                        </div>
                      </div>
                    )}

                    {onglet === 'sondage' && (
                      <div className="landing-ecran-anime">
                        <div className="landing-carte-demo landing-carte-demo-finale">
                          <span className="landing-badge landing-badge-perso">
                            {t('landing.demo_sondage_badge')}
                          </span>
                          <h2 className="landing-demo-titre">{t('landing.demo_sondage_titre')}</h2>
                          <p className="discret landing-demo-meta">
                            {t('landing.demo_sondage_meta', { n: String(totalReponsesSondage) })}
                          </p>
                          <div className="landing-sondage-options">
                            {optionsCalculees.map((opt) => {
                              const pourcent = Math.round((opt.votes / totalReponsesSondage) * 100);
                              const choisi = voteSondage === opt.id;
                              const enTete = opt.votes === maxVotes;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  aria-pressed={choisi}
                                  className={choisi ? 'landing-sondage-option actif' : 'landing-sondage-option'}
                                  onClick={() => {
                                    setInteractionManuelle(true);
                                    setVoteSondage(opt.id);
                                  }}
                                >
                                  <div
                                    className="landing-sondage-barre"
                                    style={{ width: `${pourcent}%` }}
                                    aria-hidden="true"
                                  />
                                  <div className="landing-sondage-ligne">
                                    <span className="landing-sondage-date">
                                      {t(opt.libelle as Parameters<typeof t>[0])}
                                    </span>
                                    <span className="landing-sondage-stats">
                                      {enTete && (
                                        <span className="landing-sondage-tag">
                                          {t('landing.demo_sondage_en_tete')}
                                        </span>
                                      )}
                                      <strong>{t('landing.demo_sondage_votes', { n: String(opt.votes) })}</strong>
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    {onglet === 'courses' && (
                      <div className="landing-ecran-anime">
                        <div className="landing-courses-entete">
                          <h2 className="landing-demo-titre">{t('landing.demo_courses_titre')}</h2>
                          <span className="landing-badge landing-badge-positif">
                            {t('landing.demo_courses_progres', {
                              faits: String(articlesFaits),
                              total: String(articles.length),
                            })}
                          </span>
                        </div>
                        <div className="landing-progres-piste" aria-hidden="true">
                          <div
                            className="landing-progres-remplissage"
                            style={{ width: `${pourcentCourses}%` }}
                          />
                        </div>
                        <ul className="landing-liste-courses">
                          {articles.map((article) => (
                            <li
                              key={article.id}
                              className={article.fait ? 'landing-item-course fait' : 'landing-item-course'}
                            >
                              <label>
                                <input
                                  type="checkbox"
                                  checked={article.fait}
                                  onChange={() => basculerArticle(article.id)}
                                />
                                <span className="landing-nom-item">{article.libelle}</span>
                              </label>
                              <span className="landing-qui-apporte">{article.qui}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {onglet === 'comptes' && (
                      <div className="landing-ecran-anime">
                        <div className="landing-courses-entete">
                          <h2 className="landing-demo-titre">{t('landing.demo_comptes_titre')}</h2>
                        </div>
                        <div className="landing-soldes">
                          <div className="landing-ligne-solde landing-ligne-solde-resume">
                            <span>{t('landing.demo_solde_3')}</span>
                            <span className="landing-montant-positif">{t('landing.demo_solde_3_montant')}</span>
                          </div>
                          {reglements.map((reg) => (
                            <div
                              key={reg.id}
                              className={reg.regle ? 'landing-ligne-solde regle' : 'landing-ligne-solde'}
                            >
                              <div className="landing-solde-info">
                                <span className="landing-solde-libelle">{reg.libelle}</span>
                                <span className="landing-montant-negatif">{reg.montant}</span>
                              </div>
                              <button
                                type="button"
                                aria-pressed={reg.regle}
                                className={reg.regle ? 'landing-pilule actif' : 'landing-pilule'}
                                onClick={() => basculerReglement(reg.id)}
                              >
                                {reg.regle
                                  ? t('landing.demo_comptes_regle')
                                  : t('landing.demo_comptes_confirmer')}
                              </button>
                            </div>
                          ))}
                        </div>
                        <p className="discret landing-demo-note">{t('landing.demo_comptes_note_sans_flux')}</p>
                      </div>
                    )}

                    {onglet === 'photos' && (
                      <div className="landing-ecran-anime">
                        <div className="landing-photos-entete">
                          <div>
                            <span className="landing-badge landing-badge-photos">
                              {t('landing.demo_photos_badge')}
                            </span>
                            <h2 className="landing-demo-titre">{t('landing.demo_photos_titre')}</h2>
                            <p className="discret landing-demo-meta">{t('landing.demo_photos_meta')}</p>
                          </div>
                        </div>
                        <div className="landing-photos-grille">
                          {photosDemo.map((photo) => (
                            <button
                              key={photo.id}
                              type="button"
                              aria-pressed={photoActive === photo.id}
                              className={
                                photoActive === photo.id
                                  ? `landing-photo-tuile ${photo.classeFond} actif`
                                  : `landing-photo-tuile ${photo.classeFond}`
                              }
                              onClick={() => {
                                setInteractionManuelle(true);
                                setPhotoActive(photo.id);
                              }}
                            >
                              <svg viewBox="0 0 80 56" className="landing-photo-svg" aria-hidden="true">
                                {photo.id === 'chalet' && (
                                  <>
                                    <circle cx="60" cy="14" r="6" fill="currentColor" opacity="0.7" />
                                    <path d="M4 52 L28 22 L46 42 L58 28 L76 52 Z" fill="currentColor" opacity="0.35" />
                                    <path d="M18 52 L42 26 L68 52 Z" fill="currentColor" opacity="0.55" />
                                  </>
                                )}
                                {photo.id === 'table' && (
                                  <>
                                    <ellipse cx="40" cy="38" rx="26" ry="10" fill="currentColor" opacity="0.4" />
                                    <circle cx="26" cy="24" r="5" fill="currentColor" opacity="0.6" />
                                    <circle cx="40" cy="20" r="6" fill="currentColor" opacity="0.75" />
                                    <circle cx="54" cy="24" r="5" fill="currentColor" opacity="0.6" />
                                  </>
                                )}
                                {photo.id === 'toast' && (
                                  <>
                                    <path d="M24 44 L30 22 L38 24 L32 46 Z" fill="currentColor" opacity="0.55" />
                                    <path d="M56 44 L50 22 L42 24 L48 46 Z" fill="currentColor" opacity="0.55" />
                                    <circle cx="40" cy="14" r="3" fill="currentColor" opacity="0.85" />
                                    <circle cx="32" cy="11" r="1.8" fill="currentColor" opacity="0.7" />
                                    <circle cx="48" cy="11" r="1.8" fill="currentColor" opacity="0.7" />
                                  </>
                                )}
                                {photo.id === 'nuit' && (
                                  <>
                                    <circle cx="20" cy="14" r="1.5" fill="currentColor" opacity="0.85" />
                                    <circle cx="35" cy="10" r="1.2" fill="currentColor" opacity="0.7" />
                                    <circle cx="54" cy="16" r="1.8" fill="currentColor" opacity="0.9" />
                                    <path d="M40 24 C46 32, 48 40, 40 46 C32 40, 34 32, 40 24 Z" fill="currentColor" opacity="0.6" />
                                  </>
                                )}
                              </svg>
                              <span className="landing-photo-titre">{photo.titre}</span>
                            </button>
                          ))}
                        </div>
                        <div className="landing-photo-legende">
                          <strong>{photoSelectionnee.titre}</strong>
                          <span className="discret">{photoSelectionnee.auteur}</span>
                        </div>
                      </div>
                    )}
                  </div>

                  <nav className="landing-telephone-nav" aria-label={t('landing.apercu_nav_telephone')}>
                    {ORDRE_ONGLETS.map((id) => (
                      <button
                        key={id}
                        type="button"
                        aria-current={onglet === id ? 'page' : undefined}
                        className={onglet === id ? 'landing-telephone-nav-btn actif' : 'landing-telephone-nav-btn'}
                        onClick={() => choisirOnglet(id)}
                      >
                        {iconeOnglet(id)}
                        <span>{libelleOnglet(id)}</span>
                      </button>
                    ))}
                  </nav>

                  <div className="landing-telephone-barre-accueil" aria-hidden="true" />
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="pourquoi" className="landing-section">
          <div className="landing-conteneur">
            <div className="landing-section-entete">
              <h2>{t('landing.pourquoi_titre')}</h2>
              <p className="discret">{t('landing.pourquoi_sous')}</p>
            </div>

            <div className="landing-grille-3">
              <article className="carte landing-carte">
                <div className="landing-etiquette-avant">{t('landing.avant_1_tag')}</div>
                <h3>{t('landing.avant_1_titre')}</h3>
                <p className="discret">{t('landing.avant_1_texte')}</p>
              </article>

              <article className="carte landing-carte">
                <div className="landing-etiquette-avant">{t('landing.avant_2_tag')}</div>
                <h3>{t('landing.avant_2_titre')}</h3>
                <p className="discret">{t('landing.avant_2_texte')}</p>
              </article>

              <article className="carte landing-carte">
                <div className="landing-etiquette-avant">{t('landing.avant_3_tag')}</div>
                <h3>{t('landing.avant_3_titre')}</h3>
                <p className="discret">{t('landing.avant_3_texte')}</p>
              </article>
            </div>
          </div>
        </section>

        <section id="fonctionnalites" className="landing-section">
          <div className="landing-conteneur">
            <div className="landing-section-entete">
              <h2>{t('landing.fonctions_titre')}</h2>
              <p className="discret">{t('landing.fonctions_sous')}</p>
            </div>

            <div className="landing-grille-fonctions">
              <article className="carte landing-carte landing-carte-fonction">
                <span className="landing-tuile landing-tuile-agenda" aria-hidden="true">
                  <IconeCalendrier />
                </span>
                <h3>{t('landing.f1_titre')}</h3>
                <p className="discret">{t('landing.f1_texte')}</p>
              </article>

              <article className="carte landing-carte landing-carte-fonction">
                <span className="landing-tuile landing-tuile-perso" aria-hidden="true">
                  <svg className="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3 2" />
                  </svg>
                </span>
                <h3>{t('landing.f2_titre')}</h3>
                <p className="discret">{t('landing.f2_texte')}</p>
              </article>

              <article className="carte landing-carte landing-carte-fonction">
                <span className="landing-tuile landing-tuile-positif" aria-hidden="true">
                  <svg className="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 11l3 3L22 4" />
                    <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                  </svg>
                </span>
                <h3>{t('landing.f3_titre')}</h3>
                <p className="discret">{t('landing.f3_texte')}</p>
              </article>

              <article className="carte landing-carte landing-carte-fonction">
                <span className="landing-tuile landing-tuile-positif" aria-hidden="true">
                  <svg className="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 3v18" />
                    <path d="M5 7h14" />
                    <path d="M3 14l2-7 2 7a2 2 0 0 1-4 0Z" />
                    <path d="M17 14l2-7 2 7a2 2 0 0 1-4 0Z" />
                    <path d="M8 21h8" />
                  </svg>
                </span>
                <h3>{t('landing.f4_titre')}</h3>
                <p className="discret">{t('landing.f4_texte')}</p>
              </article>

              <article className="carte landing-carte landing-carte-fonction">
                <span className="landing-tuile landing-tuile-photos" aria-hidden="true">
                  <svg className="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="5" width="18" height="14" rx="2" />
                    <circle cx="8.5" cy="10.5" r="1.5" />
                    <path d="m21 15-5-5L5 19" />
                  </svg>
                </span>
                <h3>{t('landing.f5_titre')}</h3>
                <p className="discret">{t('landing.f5_texte')}</p>
              </article>

              <article className="carte landing-carte landing-carte-fonction">
                <span className="landing-tuile landing-tuile-primaire" aria-hidden="true">
                  <IconeCloche />
                </span>
                <h3>{t('landing.f6_titre')}</h3>
                <p className="discret">{t('landing.f6_texte')}</p>
              </article>
            </div>
          </div>
        </section>

        <section id="comment" className="landing-section">
          <div className="landing-conteneur">
            <div className="landing-section-entete">
              <h2>{t('landing.comment_titre')}</h2>
              <p className="discret">{t('landing.comment_sous')}</p>
            </div>

            <div className="landing-grille-3">
              <article className="carte landing-carte">
                <span className="landing-numero">{t('landing.e1_num')}</span>
                <h3>{t('landing.e1_titre')}</h3>
                <p className="discret">{t('landing.e1_texte')}</p>
              </article>

              <article className="carte landing-carte">
                <span className="landing-numero">{t('landing.e2_num')}</span>
                <h3>{t('landing.e2_titre')}</h3>
                <p className="discret">{t('landing.e2_texte')}</p>
              </article>

              <article className="carte landing-carte">
                <span className="landing-numero">{t('landing.e3_num')}</span>
                <h3>{t('landing.e3_titre')}</h3>
                <p className="discret">{t('landing.e3_texte')}</p>
              </article>
            </div>
          </div>
        </section>

        <section id="confiance" className="landing-section">
          <div className="landing-conteneur">
            <div className="carte landing-confiance">
              <div>
                <h2>{t('landing.confiance_titre')}</h2>
                <p className="discret">{t('landing.confiance_texte')}</p>
              </div>
              <ul className="landing-liste-confiance">
                <li>
                  <svg className="icone landing-icone-confiance" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="4" y="11" width="16" height="10" rx="2" />
                    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                  </svg>
                  <span>{t('landing.confiance_1')}</span>
                </li>
                <li>
                  <svg className="icone landing-icone-confiance" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  </svg>
                  <span>{t('landing.confiance_2')}</span>
                </li>
                <li>
                  <svg className="icone landing-icone-confiance" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="2" y="5" width="20" height="14" rx="2" />
                    <path d="M2 10h20" />
                    <path d="m4 2 16 20" />
                  </svg>
                  <span>{t('landing.confiance_3')}</span>
                </li>
              </ul>
            </div>
          </div>
        </section>

        <section className="landing-section">
          <div className="landing-conteneur">
            <div className="carte landing-cta-final">
              <h2>{t('landing.cta_titre')}</h2>
              <p className="discret">{t('landing.cta_texte')}</p>
              <div className="landing-hero-actions landing-hero-actions-centre">
                <a href="#/inscription" className="bouton-primaire landing-btn-grand">
                  {t('landing.creer_compte')}
                </a>
                <a href="#/connexion" className="bouton-secondaire landing-btn-grand">
                  {t('landing.deja_compte')}
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <div className="landing-conteneur">
        <PiedDePage />
      </div>
    </div>
  );
}
