import { useState } from 'react';
import { IconeCalendrier, IconeCloche } from '../components/Icones';
import { PiedDePage } from '../components/PiedDePage';
import { t } from '../i18n';

type OngletDemo = 'soiree' | 'courses' | 'comptes';
type PresenceDemo = 'oui' | 'peut_etre' | 'non';

interface ArticleCourseDemo {
  id: string;
  libelle: string;
  qui: string;
  fait: boolean;
}

/** Page d'accueil publique présentant Attroupe avant la connexion ou l'inscription. */
export function Landing() {
  const [onglet, setOnglet] = useState<OngletDemo>('soiree');
  const [presence, setPresence] = useState<PresenceDemo>('oui');
  const [articles, setArticles] = useState<ArticleCourseDemo[]>([
    { id: 'fromage', libelle: t('landing.demo_course_1'), qui: t('landing.demo_qui_1'), fait: true },
    { id: 'patates', libelle: t('landing.demo_course_2'), qui: t('landing.demo_qui_2'), fait: false },
    { id: 'charcut', libelle: t('landing.demo_course_3'), qui: t('landing.demo_qui_3'), fait: false },
    { id: 'appareil', libelle: t('landing.demo_course_4'), qui: t('landing.demo_qui_4'), fait: false },
  ]);

  const basculerArticle = (id: string): void => {
    setArticles((courant) =>
      courant.map((item) => (item.id === id ? { ...item, fait: !item.fait } : item)),
    );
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

            <div className="carte landing-apercu" aria-label={t('landing.apercu_label')}>
              <div className="landing-apercu-barre">
                <div className="landing-apercu-groupe">
                  <span className="landing-point-groupe" aria-hidden="true" />
                  <span>{t('landing.apercu_groupe')}</span>
                </div>
                <div className="landing-apercu-onglets" role="tablist" aria-label={t('landing.apercu_onglets')}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={onglet === 'soiree'}
                    className={onglet === 'soiree' ? 'landing-onglet actif' : 'landing-onglet'}
                    onClick={() => setOnglet('soiree')}
                  >
                    {t('landing.onglet_soiree')}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={onglet === 'courses'}
                    className={onglet === 'courses' ? 'landing-onglet actif' : 'landing-onglet'}
                    onClick={() => setOnglet('courses')}
                  >
                    {t('landing.onglet_courses')}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={onglet === 'comptes'}
                    className={onglet === 'comptes' ? 'landing-onglet actif' : 'landing-onglet'}
                    onClick={() => setOnglet('comptes')}
                  >
                    {t('landing.onglet_comptes')}
                  </button>
                </div>
              </div>

              {onglet === 'soiree' && (
                <div role="tabpanel">
                  <div className="landing-carte-demo">
                    <span className="landing-badge landing-badge-agenda">
                      {t('landing.demo_badge_date')}
                    </span>
                    <h2 className="landing-demo-titre">{t('landing.demo_soiree_titre')}</h2>
                    <p className="discret landing-demo-meta">{t('landing.demo_soiree_meta')}</p>
                    <div className="landing-presences">
                      <button
                        type="button"
                        className={presence === 'oui' ? 'landing-pilule actif' : 'landing-pilule'}
                        onClick={() => setPresence('oui')}
                      >
                        {t('landing.demo_oui')}
                      </button>
                      <button
                        type="button"
                        className={presence === 'peut_etre' ? 'landing-pilule actif' : 'landing-pilule'}
                        onClick={() => setPresence('peut_etre')}
                      >
                        {t('landing.demo_peut_etre')}
                      </button>
                      <button
                        type="button"
                        className={presence === 'non' ? 'landing-pilule actif' : 'landing-pilule'}
                        onClick={() => setPresence('non')}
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

              {onglet === 'courses' && (
                <div role="tabpanel">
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
                <div role="tabpanel">
                  <div className="landing-soldes">
                    <div className="landing-ligne-solde">
                      <span>{t('landing.demo_solde_1')}</span>
                      <span className="landing-montant-negatif">{t('landing.demo_solde_1_montant')}</span>
                    </div>
                    <div className="landing-ligne-solde">
                      <span>{t('landing.demo_solde_2')}</span>
                      <span className="landing-montant-negatif">{t('landing.demo_solde_2_montant')}</span>
                    </div>
                    <div className="landing-ligne-solde">
                      <span>{t('landing.demo_solde_3')}</span>
                      <span className="landing-montant-positif">{t('landing.demo_solde_3_montant')}</span>
                    </div>
                  </div>
                  <p className="discret landing-demo-note">{t('landing.demo_comptes_note')}</p>
                </div>
              )}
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
