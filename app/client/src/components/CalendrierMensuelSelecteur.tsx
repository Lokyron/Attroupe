import { useEffect, useState } from 'react';
import { aujourdhui, grilleMois, moisVoisin } from '../agenda/dates';
import { libelleJour, libelleJourCourt, libelleMois } from '../agenda/format';
import { t } from '../i18n';

export interface CalendrierMensuelSelecteurProps {
  /** Date sélectionnée (`AAAA-MM-JJ`). */
  readonly valeur: string;
  /** Date de fin optionnelle (`AAAA-MM-JJ`) pour matérialiser une plage multi-jours sur le calendrier. */
  readonly dateFin?: string | undefined;
  /** Appelé lors du clic sur un jour (`AAAA-MM-JJ`). */
  readonly onChange: (date: string) => void;
  /** Dates (`AAAA-MM-JJ`) qui comportent déjà au moins un événement ou créneau (point discret sous le chiffre). */
  readonly joursMarques?: ReadonlySet<string> | undefined;
  /** Date minimale sélectionnable (`AAAA-MM-JJ`). */
  readonly minDate?: string | undefined;
  /** Libellé accessible du sélecteur. */
  readonly ariaLabel?: string | undefined;
}

/**
 * Sélecteur de date visuel au format mensuel (Lundi à Dimanche), réutilisable dans les formulaires et modales.
 */
export function CalendrierMensuelSelecteur({
  valeur,
  dateFin,
  onChange,
  joursMarques,
  minDate,
  ariaLabel,
}: CalendrierMensuelSelecteurProps) {
  const aujourdHui = aujourdhui();
  const [moisAffiche, setMoisAffiche] = useState<string>(() =>
    valeur !== '' ? `${valeur.slice(0, 7)}-01` : `${aujourdHui.slice(0, 7)}-01`,
  );

  // Si la valeur change depuis l'extérieur (ex. réouverture avec une nouvelle date), on recale le mois affiché.
  useEffect(() => {
    if (valeur !== '') {
      setMoisAffiche(`${valeur.slice(0, 7)}-01`);
    }
  }, [valeur]);

  const lignes = grilleMois(moisAffiche);
  const entetesJours = (lignes[0] ?? []).map((jour) => {
    const brut = libelleJourCourt(jour).replace('.', '');
    return {
      cle: jour,
      court: brut.charAt(0).toUpperCase() + brut.slice(1),
      complet: libelleJour(jour, { weekday: 'long' }),
    };
  });

  const choisirJour = (jour: string): void => {
    if (minDate !== undefined && jour < minDate) return;
    if (jour.slice(0, 7) !== moisAffiche.slice(0, 7)) {
      setMoisAffiche(`${jour.slice(0, 7)}-01`);
    }
    onChange(jour);
  };

  return (
    <div className="calendrier-selecteur" role="region" aria-label={ariaLabel ?? libelleMois(moisAffiche)}>
      <div className="periode-calendrier-entete">
        <button
          type="button"
          className="periode-nav-bouton"
          aria-label={t('periode.mois_precedent')}
          onClick={() => setMoisAffiche((m) => moisVoisin(m, -1))}
        >
          {t('periode.fleche_precedent')}
        </button>
        <span className="periode-mois-titre">{libelleMois(moisAffiche)}</span>
        <button
          type="button"
          className="periode-nav-bouton"
          aria-label={t('periode.mois_suivant')}
          onClick={() => setMoisAffiche((m) => moisVoisin(m, 1))}
        >
          {t('periode.fleche_suivant')}
        </button>
      </div>

      <div className="periode-jours-semaine" aria-hidden="true">
        {entetesJours.map((e) => (
          <span key={e.cle} className="periode-jour-entete" title={e.complet}>
            {e.court}
          </span>
        ))}
      </div>

      <div className="periode-jours-grille" role="group" aria-label={libelleMois(moisAffiche)}>
        {lignes.flat().map((jour) => {
          const horsMois = jour.slice(0, 7) !== moisAffiche.slice(0, 7);
          const estAujourdhui = jour === aujourdHui;
          const aPlage = dateFin !== undefined && dateFin !== '' && valeur !== '' && dateFin >= valeur;
          const estSelectionne = jour === valeur || (aPlage && jour === dateFin);
          const estDansPlage = aPlage && jour > valeur && jour < dateFin;
          const estDesactive = minDate !== undefined && jour < minDate;
          const estMarque = joursMarques?.has(jour) === true;
          return (
            <button
              key={jour}
              type="button"
              disabled={estDesactive}
              className={`periode-jour calendrier-selecteur-jour${horsMois ? ' hors-mois' : ''}${estAujourdhui ? ' aujourdhui' : ''}${estSelectionne ? ' selectionne' : ''}${estDansPlage ? ' dans-plage' : ''}`}
              aria-label={libelleJour(jour)}
              aria-pressed={estSelectionne || estDansPlage}
              aria-current={estAujourdhui ? 'date' : undefined}
              onClick={() => choisirJour(jour)}
            >
              <span>{Number(jour.slice(8))}</span>
              {estMarque && <span className="calendrier-selecteur-point" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
