import { PiedDePage } from '../components/PiedDePage';
import { t } from '../i18n';

export type OngletLegal = 'mentions' | 'confidentialite';

/**
 * Coordonnées fictives provisoires pour les mentions légales et le RGPD.
 * À remplacer par les informations réelles de l'éditeur avant mise en production.
 */
const EDITEUR_FICTIF = {
  nom: 'Studio Attroupe (éditeur provisoire)',
  statut: 'Entreprise individuelle - informations provisoires à compléter',
  adresse: '10 Rue Exemple, 75000 Paris, France',
  email: 'contact@attroupe.fr',
  dpo: 'dpo@attroupe.fr',
  hebergeur: 'Infrastructure européenne (à préciser)',
  hebergeurAdresse: 'France / Union européenne',
  dateMiseAJour: '1er décembre 2026',
};

interface PropsMentionsLegales {
  onglet: OngletLegal;
  connecte?: boolean;
  onRetour?: () => void;
}

/** Page dédiée aux mentions légales / CGU et à la politique de confidentialité (RGPD). */
export function MentionsLegales({ onglet, connecte = false, onRetour }: PropsMentionsLegales) {
  const estConfidentialite = onglet === 'confidentialite';

  return (
    <div className={connecte ? 'legal-enveloppe legal-connecte' : 'legal-enveloppe'}>
      <div className="legal-barre">
        {onRetour !== undefined ? (
          <button type="button" className="bouton-secondaire" onClick={onRetour}>
            {t('commun.retour')}
          </button>
        ) : (
          <a href="#/" className="bouton bouton-secondaire legal-retour">
            {t('commun.retour')}
          </a>
        )}

        <div className="legal-onglets" role="tablist" aria-label={t('legal.navigation')}>
          <a
            href="#/mentions-legales"
            role="tab"
            aria-selected={!estConfidentialite}
            className={!estConfidentialite ? 'legal-onglet actif' : 'legal-onglet'}
          >
            {t('legal.mentions_lien')}
          </a>
          <a
            href="#/confidentialite"
            role="tab"
            aria-selected={estConfidentialite}
            className={estConfidentialite ? 'legal-onglet actif' : 'legal-onglet'}
          >
            {t('legal.confidentialite_lien')}
          </a>
        </div>
      </div>

      {!estConfidentialite ? (
        <article className="carte legal-carte">
          <header className="legal-entete">
            <div className="legal-entete-ligne">
              <h1>{t('legal.mentions_titre')}</h1>
              <span className="discret">
                {t('legal.maj', { date: EDITEUR_FICTIF.dateMiseAJour })}
              </span>
            </div>
            <p className="discret">{t('legal.lcen')}</p>
          </header>

          <section className="legal-section">
            <h2>{t('legal.s1_titre')}</h2>
            <p>{t('legal.s1_intro', { editeur: EDITEUR_FICTIF.nom })}</p>
            <ul>
              <li>{t('legal.s1_statut', { statut: EDITEUR_FICTIF.statut })}</li>
              <li>{t('legal.s1_adresse', { adresse: EDITEUR_FICTIF.adresse })}</li>
              <li>{t('legal.s1_contact', { email: EDITEUR_FICTIF.email })}</li>
            </ul>
          </section>

          <section className="legal-section">
            <h2>{t('legal.s2_titre')}</h2>
            <p>{t('legal.s2_intro')}</p>
            <ul>
              <li>{t('legal.s2_hebergeur', { hebergeur: EDITEUR_FICTIF.hebergeur })}</li>
              <li>{t('legal.s2_localisation', { adresse: EDITEUR_FICTIF.hebergeurAdresse })}</li>
            </ul>
          </section>

          <section className="legal-section">
            <h2>{t('legal.s3_titre')}</h2>
            <p>{t('legal.s3_p1')}</p>
            <p>{t('legal.s3_p2')}</p>
          </section>

          <section className="legal-section">
            <h2>{t('legal.s4_titre')}</h2>
            <p>{t('legal.s4_p1')}</p>
          </section>
        </article>
      ) : (
        <article className="carte legal-carte">
          <header className="legal-entete">
            <div className="legal-entete-ligne">
              <h1>{t('legal.confidentialite_titre')}</h1>
              <span className="discret">
                {t('legal.maj', { date: EDITEUR_FICTIF.dateMiseAJour })}
              </span>
            </div>
            <p className="discret">{t('legal.rgpd_sous_titre')}</p>
          </header>

          <section className="legal-section">
            <h2>{t('legal.rgpd_s1_titre')}</h2>
            <p>
              {t('legal.rgpd_s1_p1', {
                editeur: EDITEUR_FICTIF.nom,
                adresse: EDITEUR_FICTIF.adresse,
                dpo: EDITEUR_FICTIF.dpo,
              })}
            </p>
          </section>

          <section className="legal-section">
            <h2>{t('legal.rgpd_s2_titre')}</h2>
            <ul>
              <li>{t('legal.rgpd_s2_compte')}</li>
              <li>{t('legal.rgpd_s2_groupes')}</li>
              <li>{t('legal.rgpd_s2_agendas')}</li>
              <li>{t('legal.rgpd_s2_photos')}</li>
              <li>{t('legal.rgpd_s2_notifs')}</li>
            </ul>
          </section>

          <section className="legal-section">
            <h2>{t('legal.rgpd_s3_titre')}</h2>
            <p>{t('legal.rgpd_s3_p1')}</p>
          </section>

          <section className="legal-section">
            <h2>{t('legal.rgpd_s4_titre')}</h2>
            <p>{t('legal.rgpd_s4_p1')}</p>
          </section>

          <section className="legal-section">
            <h2>{t('legal.rgpd_s5_titre')}</h2>
            <p>{t('legal.rgpd_s5_p1')}</p>
          </section>

          <section className="legal-section">
            <h2>{t('legal.rgpd_s6_titre')}</h2>
            <p>{t('legal.rgpd_s6_p1')}</p>
          </section>

          <section className="legal-section">
            <h2>{t('legal.rgpd_s7_titre')}</h2>
            <p>{t('legal.rgpd_s7_p1', { dpo: EDITEUR_FICTIF.dpo })}</p>
          </section>
        </article>
      )}

      {!connecte && <PiedDePage />}
    </div>
  );
}
