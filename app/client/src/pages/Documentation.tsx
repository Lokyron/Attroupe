import { PiedDePage } from '../components/PiedDePage';
import { t } from '../i18n';

interface PropsDocumentation {
  connecte?: boolean;
}

const PERMISSIONS_IMMICH = [
  { nom: 'user.read', detail: 'Vérifier la connexion lors du test (GET /users/me).' },
  { nom: 'album.create, album.read, album.share', detail: 'Créer et lister les albums du groupe dans Immich.' },
  { nom: 'albumAsset.create, albumAsset.delete', detail: 'Ajouter et retirer des photos ou vidéos dans un album.' },
  { nom: 'asset.upload, asset.view, asset.download, asset.read', detail: 'Envoyer les médias, afficher les vignettes et télécharger les originaux ou archives ZIP.' },
  { nom: 'tag.create, tag.asset (facultatif)', detail: 'Étiqueter automatiquement les médias importés avec le nom du groupe.' },
];

/** Page de documentation dédiée à la connexion d'une bibliothèque Immich dans Attroupe. */
export function Documentation({ connecte = false }: PropsDocumentation) {
  return (
    <div className={connecte ? 'legal-enveloppe legal-connecte' : 'legal-enveloppe'}>
      <div className="legal-barre">
        {!connecte && (
          <a href="#/" className="bouton-secondaire">
            {t('doc.retour')}
          </a>
        )}
        {connecte && (
          <a href="#/" className="btn btn-secondary btn-sm" style={{ textDecoration: 'none' }}>
            {t('doc.retour_app')}
          </a>
        )}
      </div>

      <article className="carte legal-carte doc-article">
        <header className="legal-entete">
          <h1>{t('doc.titre')}</h1>
          <p className="discret">{t('doc.sous_titre')}</p>
        </header>

        <section className="legal-section">
          <h2>{t('doc.prerequis_titre')}</h2>
          <p>{t('doc.prerequis_intro')}</p>
          <ul className="doc-liste">
            <li>{t('doc.prerequis_1')}</li>
            <li>{t('doc.prerequis_2')}</li>
            <li>{t('doc.prerequis_3')}</li>
          </ul>
          <div className="doc-encadre">
            <strong>{t('doc.reseau_local_titre')}</strong>
            <p>{t('doc.reseau_local_texte')}</p>
          </div>
        </section>

        <section className="legal-section">
          <h2>{t('doc.etape1_titre')}</h2>
          <p>{t('doc.etape1_intro')}</p>
          <ol className="doc-liste">
            <li>{t('doc.etape1_1')}</li>
            <li>{t('doc.etape1_2')}</li>
            <li>{t('doc.etape1_3')}</li>
          </ol>
          <ul className="doc-permissions">
            {PERMISSIONS_IMMICH.map((perm) => (
              <li key={perm.nom}>
                <code>{perm.nom}</code>
                <span>{perm.detail}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="legal-section">
          <h2>{t('doc.etape2_titre')}</h2>
          <p>{t('doc.etape2_intro')}</p>
          <div className="doc-encadre">
            <strong>{t('doc.url_exemple_titre')}</strong>
            <ul className="doc-liste">
              <li>
                <code>{t('doc.url_exemple_public_url')}</code> {t('doc.url_exemple_public')}
              </li>
              <li>
                <code>{t('doc.url_exemple_local_url')}</code> {t('doc.url_exemple_local')}
              </li>
            </ul>
          </div>
        </section>

        <section className="legal-section">
          <h2>{t('doc.etape3_titre')}</h2>
          <ol className="doc-liste">
            <li>{t('doc.etape3_1')}</li>
            <li>{t('doc.etape3_2')}</li>
            <li>{t('doc.etape3_3')}</li>
          </ol>
          <figure className="doc-figure">
            <img
              src="/docs/immich-parametres-groupe.png"
              alt={t('doc.capture_1_alt')}
              className="doc-capture"
              loading="lazy"
            />
            <figcaption className="discret">{t('doc.capture_1_legende')}</figcaption>
          </figure>

          <ol className="doc-liste" start={4}>
            <li>{t('doc.etape3_4')}</li>
            <li>{t('doc.etape3_5')}</li>
          </ol>
          <figure className="doc-figure">
            <img
              src="/docs/immich-formulaire.png"
              alt={t('doc.capture_2_alt')}
              className="doc-capture"
              loading="lazy"
            />
            <figcaption className="discret">{t('doc.capture_2_legende')}</figcaption>
          </figure>
        </section>

        <section className="legal-section">
          <h2>{t('doc.etape4_titre')}</h2>
          <p>{t('doc.etape4_intro')}</p>
          <ul className="doc-liste">
            <li>
              <strong>{t('immich.statut_ok')}</strong>
              {t('doc.statut_ok_desc')}
            </li>
            <li>
              <strong>{t('immich.statut_unauthorized')}</strong>
              {t('doc.statut_unauth_desc')}
            </li>
            <li>
              <strong>{t('immich.statut_unreachable')}</strong>
              {t('doc.statut_unreach_desc')}
            </li>
          </ul>
          <p>{t('doc.etape4_suite')}</p>
        </section>

        <section className="legal-section">
          <h2>{t('doc.securite_titre')}</h2>
          <p>{t('doc.securite_p1')}</p>
          <p>{t('doc.securite_p2')}</p>
        </section>
      </article>

      {!connecte && <PiedDePage />}
    </div>
  );
}
