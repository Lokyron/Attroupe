import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { joursDeSemaine } from '../../agenda/dates';
import type { GroupeResume } from '../../api/groupes';
import { libelleJour, libelleMois } from '../../agenda/format';
import type { EntreeGrille } from '../../agenda/grille-semaine';
import { ApercuEvenementDialog, type ApercuCible } from '../../components/ApercuEvenementDialog';
import { ChargementPage, SqueletteListe } from '../../components/ChargementPage';
import { Erreur } from '../../components/Erreur';
import { GrilleSemaine } from '../../components/GrilleSemaine';
import type { EtatLecture } from '../../hooks/useLecture';
import { t } from '../../i18n';
import { cleAccord } from '../../lib/pluriel';
import { BarreOutilsCalendrier } from './BarreOutilsCalendrier';
import { formaterDateEvenement, libellePastilleCalendrier } from './formats';
import { GrilleMois } from './GrilleMois';
import { ListeAgenda } from './ListeAgenda';
import { RubanHebdoMobile } from './RubanHebdoMobile';
import {
  compterSurJours,
  entreesGrilleDepuisElements,
  grouperParJour,
  lienElementCalendrier,
  type CouleurGroupe,
  type ElementCalendrier,
  type FiltreCalendrier,
  type VueCalendrier,
} from './selecteurs';

/**
 * Sa semaine. `elements` vient de la lecture de la FENÊTRE (`useFenetreCalendrier`) : c'est le seul bloc du tableau de
 * bord qui suit la navigation. `lecture` décrit l'état de cette lecture, pas celui de la page.
 * Vue « liste » (celle d'arrivée) : le ruban des sept jours, qui montre les événements du jour touché. De là, on ouvre la
 * grille horaire de la semaine ou le mois ; ces deux vues portent la barre d'outils (source, vue, navigation).
 */
export function WidgetAgenda({
  elements,
  lecture,
  groupes,
  couleurParGroupe,
  jourActuel,
  ancre,
  vue,
  onVue,
  filtre,
  onFiltre,
  jourSelectionne,
  onJour,
  onPrecedent,
  onAujourdhui,
  onSuivant,
  onRsvpChange,
}: {
  elements: readonly ElementCalendrier[];
  lecture: { etat: EtatLecture; erreur: string | null; recharger: () => void; enCours: boolean };
  groupes?: readonly GroupeResume[] | undefined;
  couleurParGroupe: ReadonlyMap<string, CouleurGroupe>;
  jourActuel: string;
  ancre: string;
  vue: VueCalendrier;
  onVue: (vue: VueCalendrier) => void;
  filtre: FiltreCalendrier;
  onFiltre: (filtre: FiltreCalendrier) => void;
  jourSelectionne: string | null;
  onJour: (jour: string | null) => void;
  onPrecedent: () => void;
  onAujourdhui: () => void;
  onSuivant: () => void;
  onRsvpChange?: (() => void) | undefined;
}) {
  const [apercu, setApercu] = useState<ApercuCible | null>(null);
  const [creneauEnAttente, setCreneauEnAttente] = useState<{ debut: string; fin?: string; journee?: boolean } | null>(null);
  const dialogGroupeRef = useRef<HTMLDialogElement>(null);
  const titreChoixGroupeId = useId();

  useEffect(() => {
    const dialog = dialogGroupeRef.current;
    if (dialog === null) return;
    if (creneauEnAttente !== null && !dialog.open) dialog.showModal();
    if (creneauEnAttente === null && dialog.open) dialog.close();
  }, [creneauEnAttente]);

  const lienCreation = (groupId: string, creneau: { debut: string; fin?: string; journee?: boolean }): string => {
    const params = new URLSearchParams({ debut: creneau.debut });
    if (creneau.fin !== undefined) params.set('fin', creneau.fin);
    if (creneau.journee === true) params.set('journee', '1');
    return `#/groupe/${encodeURIComponent(groupId)}/evenement-nouveau?${params.toString()}`;
  };

  const ouvrirCreation =
    groupes === undefined || groupes.length === 0
      ? undefined
      : (debut: string, fin?: string, journee?: boolean): void => {
          const creneau = { debut, ...(fin !== undefined ? { fin } : {}), ...(journee === true ? { journee: true } : {}) };
          if (groupes.length === 1) {
            const seul = groupes[0];
            if (seul !== undefined) window.location.hash = lienCreation(seul.group_id, creneau);
            return;
          }
          setCreneauEnAttente(creneau);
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

  const ouvrirEntreeGrille = (entree: EntreeGrille): void => {
    const trouve = elements.find((el) => lienElementCalendrier(el) === entree.lien);
    if (trouve !== undefined) ouvrirElement(trouve);
  };
  // `elements` est stable tant que la fenêtre et les filtres ne changent pas (mémoïsé par l'appelant) :
  // basculer de vue ou sélectionner un jour ne regroupe donc pas les événements à nouveau.
  const parJour = useMemo(() => grouperParJour(elements), [elements]);
  const semaine = useMemo(() => joursDeSemaine(ancre), [ancre]);
  const entreesGrille = useMemo(
    () => entreesGrilleDepuisElements(elements, couleurParGroupe, libellePastilleCalendrier),
    [elements, couleurParGroupe],
  );
  const duJour = jourSelectionne !== null ? (parJour.get(jourSelectionne) ?? []) : [];
  const libellePeriode =
    vue === 'mois'
      ? libelleMois(ancre)
      : t('agenda.semaine_du', { jour: libelleJour(semaine[0] ?? ancre, { day: 'numeric', month: 'long' }) });
  const nbEvenementsSemaine = compterSurJours(semaine, parJour);

  return (
    <section className="carte widget-agenda" aria-busy={lecture.enCours} aria-labelledby="semaine-titre">
      <div className="carte-entete">
        <h2 id="semaine-titre" className="bloc-titre">
          <span>{t('tableau.semaine_titre')}</span>
        </h2>
        {/* Le compteur est celui de la semaine affichée : en vue « mois », il ne dirait plus rien de ce qu'on regarde. */}
        {vue !== 'mois' && (
          <span className="discret">
            {nbEvenementsSemaine > 0
              ? t(cleAccord('tableau.ruban_hebdo_compte', nbEvenementsSemaine), { n: String(nbEvenementsSemaine) })
              : t('tableau.ruban_hebdo_aucun')}
          </span>
        )}
      </div>

      <BarreOutilsCalendrier
        filtre={filtre}
        onFiltre={onFiltre}
        vue={vue}
        onVue={onVue}
        libellePeriode={libellePeriode}
        onPrecedent={onPrecedent}
        onAujourdhui={onAujourdhui}
        onSuivant={onSuivant}
      />

      <ChargementPage etat={lecture.etat} erreur={lecture.erreur} onReessayer={lecture.recharger} squelette={<SqueletteListe />}>
        {/* Une relecture de fenêtre ratée garde l'ancienne grille à l'écran : le message s'affiche à côté. */}
        {lecture.etat === 'pret' && <Erreur message={lecture.erreur} onReessayer={lecture.recharger} />}

        {vue === 'liste' && (
          <>
            <RubanHebdoMobile
              semaine={semaine}
              parJour={parJour}
              couleurParGroupe={couleurParGroupe}
              jourActuel={jourActuel}
              jourSelectionne={jourSelectionne}
              onJour={onJour}
            />
            {jourSelectionne !== null && <ListeAgenda elements={duJour} onChoisir={ouvrirElement} />}
          </>
        )}
        {vue === 'mois' && (
          <GrilleMois
            ancre={ancre}
            parJour={parJour}
            couleurParGroupe={couleurParGroupe}
            jourActuel={jourActuel}
            libellePeriode={libellePeriode}
            onChoisir={ouvrirElement}
            onCreerJour={ouvrirCreation === undefined ? undefined : (jour) => ouvrirCreation(jour, jour, true)}
          />
        )}
        {vue === 'semaine' && (
          <GrilleSemaine
            semaine={semaine}
            entrees={entreesGrille}
            jourActuel={jourActuel}
            periode={libellePeriode}
            onChoisir={ouvrirEntreeGrille}
            onCreerCreneau={ouvrirCreation === undefined ? undefined : (debut, fin) => ouvrirCreation(debut, fin)}
          />
        )}
      </ChargementPage>

      <ApercuEvenementDialog cible={apercu} onFermer={() => setApercu(null)} onRsvpChange={onRsvpChange} />

      <dialog
        ref={dialogGroupeRef}
        className="dialogue-confirmation"
        aria-labelledby={titreChoixGroupeId}
        onCancel={(e) => {
          e.preventDefault();
          setCreneauEnAttente(null);
        }}
        onClick={(e) => {
          if (e.target === dialogGroupeRef.current) setCreneauEnAttente(null);
        }}
      >
        {creneauEnAttente !== null && groupes !== undefined && (
          <div className="dialogue-corps">
            <h3 id={titreChoixGroupeId}>{t('creation.groupe_pour')}</h3>
            <ul className="liste-elements">
              {groupes.map((g) => (
                <li key={g.group_id}>
                  <a
                    className="bouton"
                    href={lienCreation(g.group_id, creneauEnAttente)}
                    onClick={() => setCreneauEnAttente(null)}
                  >
                    {g.name}
                  </a>
                </li>
              ))}
            </ul>
            <div className="barre-compacte">
              <button type="button" className="bouton-secondaire" onClick={() => setCreneauEnAttente(null)}>
                {t('creation.fermer')}
              </button>
            </div>
          </div>
        )}
      </dialog>

      {vue !== 'mois' && (
        <div className="widget-agenda-liens">
          {vue === 'liste' && jourSelectionne !== null && (
            <button type="button" className="lien" onClick={() => onJour(null)}>
              {t('tableau.jour_filtre_effacer')}
            </button>
          )}
          {vue === 'liste' && (
            <button type="button" className="lien" onClick={() => onVue('semaine')}>
              {t('tableau.voir_semaine')}
            </button>
          )}
          <button type="button" className="lien" onClick={() => onVue('mois')}>
            {t('tableau.ouvrir_mois')}
          </button>
        </div>
      )}
    </section>
  );
}
