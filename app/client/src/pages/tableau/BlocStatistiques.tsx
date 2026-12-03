import type { StatistiquesTableauDeBord } from '../../api/tableau-de-bord';
import {
  IconeBalance,
  IconeCalendrier,
  IconeCamera,
  IconeEtincelles,
  IconeGroupes,
  IconeLieu,
} from '../../components/Icones';
import { t } from '../../i18n';
import { cleAccord } from '../../lib/pluriel';
import { formaterMontant } from './formats';
import type { ResumeSoldes } from './selecteurs';

function initiales(nom: string): string {
  const propre = nom.trim();
  return propre === '' ? '?' : (propre[0]?.toUpperCase() ?? '?');
}

/**
 * Bloc chaleureux de statistiques entre amis : amis les plus vus, rythme de sorties,
 * groupe le plus actif et rappel rapide de la balance.
 */
export function BlocStatistiques({
  statistiques,
  resumeSoldes,
  premierGroupeId,
}: {
  statistiques: StatistiquesTableauDeBord;
  resumeSoldes: ResumeSoldes;
  premierGroupeId: string | null;
}) {
  const { sens, devises, total } = resumeSoldes;
  const premiereDevise = devises[0];
  const libelleBalance =
    sens === 'aucun' || premiereDevise === undefined
      ? formaterMontant(0, 'EUR')
      : sens === 'multi'
        ? devises.map(([dev, val]) => formaterMontant(val, dev, true)).join(' · ')
        : formaterMontant(total, premiereDevise[0], true);
  const classeBalance = sens === 'positif' ? 'kpi-positif' : sens === 'negatif' ? 'kpi-negatif' : 'kpi-neutre';
  const sousBalance =
    sens === 'multi'
      ? t('tableau.stats_multi_devises', { n: String(devises.length) })
      : sens === 'positif'
        ? t('tableau.stats_on_vous_doit')
        : sens === 'negatif'
          ? t('tableau.stats_a_equilibrer')
          : t('tableau.stats_comptes_equilibre');

  const lienDepenses = premierGroupeId !== null ? `#/groupe/${encodeURIComponent(premierGroupeId)}/depenses` : '#/nouveau';

  return (
    <section className="bloc-stats" aria-labelledby="stats-tableau-titre">
      <div className="bloc-stats-entete">
        <h2 id="stats-tableau-titre" className="bloc-titre">
          <IconeEtincelles className="widget-titre-icone icone-indigo" />
          <span>{t('tableau.stats_titre')}</span>
        </h2>
        <span className="discret">{t('tableau.stats_periode')}</span>
      </div>

      <div className="grille-stats">
        <article className="carte carte-stat">
          <div className="carte-stat-haut">
            <span className="carte-stat-titre">{t('tableau.stats_amis_titre')}</span>
            <IconeGroupes className="icone-mini carte-stat-icone" />
          </div>
          {statistiques.amis_les_plus_vus.length === 0 ? (
            <p className="discret">{t('tableau.stats_amis_vide')}</p>
          ) : (
            <ul className="liste-amis-stats">
              {statistiques.amis_les_plus_vus.map((ami, idx) => (
                <li key={ami.user_id} className="ligne-ami-stat">
                  <span className="ligne-ami-nom">
                    <span className={`pastille-ami pastille-ami-${idx % 3}`} aria-hidden="true">
                      {initiales(ami.display_name)}
                    </span>
                    <strong>{ami.display_name}</strong>
                  </span>
                  <span className="ligne-ami-compte">
                    {t(cleAccord('tableau.stats_n_sorties', ami.nb_sorties), { n: String(ami.nb_sorties) })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="carte carte-stat">
          <div className="carte-stat-haut">
            <span className="carte-stat-titre">{t('tableau.stats_rythme_titre')}</span>
            <IconeCalendrier className="icone-mini carte-stat-icone" />
          </div>
          <div>
            <strong className="stat-grosse-valeur">
              {t(cleAccord('tableau.stats_n_sorties', statistiques.nb_sorties), { n: String(statistiques.nb_sorties) })}
            </strong>
            <p className="discret">
              {t('tableau.stats_rythme_details', {
                taux: String(statistiques.taux_presence),
                hote: t(cleAccord('tableau.stats_hote', statistiques.nb_hote), { n: String(statistiques.nb_hote) }),
              })}
            </p>
          </div>
          <div className="barre-progression" aria-hidden="true">
            <div className="barre-progression-remplissage" style={{ width: `${Math.min(100, statistiques.taux_presence)}%` }} />
          </div>
        </article>

        <article className="carte carte-stat">
          <div className="carte-stat-haut">
            <span className="carte-stat-titre">{t('tableau.stats_qg_titre')}</span>
            <IconeLieu className="icone-mini carte-stat-icone" />
          </div>
          {statistiques.qg_groupe_nom === null ? (
            <p className="discret">{t('tableau.stats_qg_vide')}</p>
          ) : (
            <>
              <div>
                <strong className="stat-titre-groupe">{statistiques.qg_groupe_nom}</strong>
                <p className="discret">
                  {t('tableau.stats_qg_details', {
                    evts: t(cleAccord('tableau.stats_qg_evenements', statistiques.qg_nb_evenements), {
                      n: String(statistiques.qg_nb_evenements),
                    }),
                    amis: t(cleAccord('tableau.stats_qg_amis', statistiques.qg_nb_amis), {
                      n: String(statistiques.qg_nb_amis),
                    }),
                  })}
                </p>
              </div>
              {statistiques.nb_photos_total > 0 && (
                <p className="discret stat-ligne-icone">
                  <IconeCamera className="icone-mini" />
                  <span>
                    {t(cleAccord('tableau.stats_qg_photos', statistiques.nb_photos_total), {
                      n: String(statistiques.nb_photos_total),
                    })}
                  </span>
                </p>
              )}
            </>
          )}
        </article>

        <a href={lienDepenses} className="carte carte-stat carte-stat-lien">
          <div className="carte-stat-haut">
            <span className="carte-stat-titre">{t('tableau.stats_comptes_titre')}</span>
            <IconeBalance className="icone-mini carte-stat-icone" />
          </div>
          <div>
            <strong className={`stat-grosse-valeur ${classeBalance}`}>{libelleBalance}</strong>
            <p className="discret">{sousBalance}</p>
          </div>
          <span className="lien-stat">{t('tableau.voir_depenses')}</span>
        </a>
      </div>
    </section>
  );
}
