import { useState, type Ref } from 'react';
import { aujourdhui, grilleMois, moisVoisin } from '../agenda/dates';
import { libelleJour, libelleJourCourt, libelleMois } from '../agenda/format';
import { t, type CleTexte } from '../i18n';

interface Props {
  /** Journée entière : champs `date` ; sinon `datetime-local`. */
  readonly journee: boolean;
  readonly debut: string;
  readonly fin: string;
  readonly onDebut: (valeur: string) => void;
  readonly onFin: (valeur: string) => void;
  readonly cleLibelleDebut: CleTexte;
  readonly cleLibelleFin: CleTexte;
  /** Pour donner le focus au début depuis l'extérieur. */
  readonly refDebut?: Ref<HTMLInputElement>;
}

/** Sélecteur de période : calendrier mensuel à gauche, créneau horaire et fin facultative à droite. */
export function ChampsPeriode({ journee, debut, fin, onDebut, onFin, cleLibelleDebut, cleLibelleFin, refDebut }: Props) {
  const aujourdHui = aujourdhui();
  const dateDebut = debut.length >= 10 ? debut.slice(0, 10) : '';
  const heureDebut = !journee && debut.length >= 16 ? debut.slice(11, 16) : '';
  const dateFin = fin.length >= 10 ? fin.slice(0, 10) : '';
  const heureFin = !journee && fin.length >= 16 ? fin.slice(11, 16) : '';

  const [moisAffiche, setMoisAffiche] = useState<string>(() =>
    dateDebut !== '' ? `${dateDebut.slice(0, 7)}-01` : `${aujourdHui.slice(0, 7)}-01`,
  );

  const lignes = grilleMois(moisAffiche);
  const entetesJours = (lignes[0] ?? []).map((jour) => ({
    cle: jour,
    court: libelleJourCourt(jour).slice(0, 1).toUpperCase(),
    complet: libelleJour(jour, { weekday: 'long' }),
  }));

  const choisirJour = (jour: string): void => {
    if (jour.slice(0, 7) !== moisAffiche.slice(0, 7)) {
      setMoisAffiche(`${jour.slice(0, 7)}-01`);
    }
    if (journee) {
      onDebut(jour);
      if (fin !== '' && fin < jour) onFin(jour);
      return;
    }
    const h = heureDebut !== '' ? heureDebut : '19:30';
    const nouveauDebut = `${jour}T${h}`;
    onDebut(nouveauDebut);
    if (fin !== '' && fin < nouveauDebut) onFin(nouveauDebut);
  };

  const changerHeureDebut = (nouvelleHeure: string): void => {
    if (nouvelleHeure === '') return;
    const d = dateDebut !== '' ? dateDebut : aujourdHui;
    const nouveauDebut = `${d}T${nouvelleHeure}`;
    onDebut(nouveauDebut);
    if (fin !== '' && fin < nouveauDebut) onFin(nouveauDebut);
  };

  const changerDateFin = (nouvelleDate: string): void => {
    if (nouvelleDate === '') {
      onFin('');
      return;
    }
    if (journee) {
      onFin(dateDebut !== '' && nouvelleDate < dateDebut ? dateDebut : nouvelleDate);
      return;
    }
    const h = heureFin !== '' ? heureFin : heureDebut !== '' ? heureDebut : '23:00';
    const nouvelleFin = `${nouvelleDate}T${h}`;
    onFin(debut !== '' && nouvelleFin < debut ? debut : nouvelleFin);
  };

  const changerHeureFin = (nouvelleHeure: string): void => {
    if (nouvelleHeure === '') {
      onFin('');
      return;
    }
    const d = dateFin !== '' ? dateFin : dateDebut !== '' ? dateDebut : aujourdHui;
    onFin(`${d}T${nouvelleHeure}`);
  };

  return (
    <div className="periode-grille-2">
      <div className="periode-calendrier">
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
            const aPlage = dateDebut !== '' && dateFin !== '' && dateFin >= dateDebut;
            const estSelectionne = jour === dateDebut || (aPlage && jour === dateFin);
            const estDansPlage = aPlage && jour > dateDebut && jour < dateFin;
            return (
              <button
                key={jour}
                type="button"
                className={`periode-jour${horsMois ? ' hors-mois' : ''}${estAujourdhui ? ' aujourdhui' : ''}${estSelectionne ? ' selectionne' : ''}${estDansPlage ? ' dans-plage' : ''}`}
                aria-label={libelleJour(jour)}
                aria-pressed={estSelectionne || estDansPlage}
                aria-current={estAujourdhui ? 'date' : undefined}
                onClick={() => choisirJour(jour)}
              >
                {Number(jour.slice(8))}
              </button>
            );
          })}
        </div>
      </div>

      <div className="periode-creneau">
        <p className={`periode-date-selectionnee${dateDebut === '' ? ' discret' : ''}`}>
          {dateDebut === ''
            ? t('periode.aucune_date')
            : dateFin !== '' && dateFin > dateDebut
              ? t('agenda.du_au', { du: libelleJour(dateDebut), au: libelleJour(dateFin) })
              : libelleJour(dateDebut)}
        </p>

        <div className="periode-champ-groupe">
          <span className="periode-champ-titre">{t(cleLibelleDebut)}</span>
          {journee ? (
            <input
              ref={refDebut}
              type="date"
              value={dateDebut}
              aria-label={t('periode.date_debut')}
              onChange={(e) => {
                if (e.target.value !== '') choisirJour(e.target.value);
              }}
              required
            />
          ) : (
            <input
              ref={refDebut}
              type="time"
              value={heureDebut}
              aria-label={t('periode.heure_debut')}
              onChange={(e) => changerHeureDebut(e.target.value)}
              required
            />
          )}
        </div>

        <div className="periode-champ-groupe">
          <div className="periode-champ-entete">
            <span className="periode-champ-titre">{t(cleLibelleFin)}</span>
            {fin !== '' && (
              <button type="button" className="bouton-compact" onClick={() => onFin('')}>
                {t('periode.effacer_fin')}
              </button>
            )}
          </div>
          {journee ? (
            <input
              type="date"
              value={dateFin}
              min={dateDebut !== '' ? dateDebut : undefined}
              aria-label={t('periode.date_fin')}
              onChange={(e) => changerDateFin(e.target.value)}
            />
          ) : (
            <div className="periode-fin-champs">
              <input
                type="date"
                value={dateFin !== '' ? dateFin : dateDebut}
                min={dateDebut !== '' ? dateDebut : undefined}
                aria-label={t('periode.date_fin')}
                onChange={(e) => changerDateFin(e.target.value)}
              />
              <input
                type="time"
                value={heureFin}
                aria-label={t('periode.heure_fin')}
                onChange={(e) => changerHeureFin(e.target.value)}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
