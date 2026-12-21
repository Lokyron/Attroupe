import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';
import { ajouterJours } from '../agenda/dates';
import { estMultiJours, libelleHeure, libelleHoraire, libelleHoraireDansJour, libelleJour, libelleJourCourt, libellePlageCourte } from '../agenda/format';
import {
  MINUTES_PAR_JOUR,
  composerSemaine,
  indexJourVisible,
  minuteDeCalage,
  premierDebut,
  semaineVide,
  type EntreeGrille,
} from '../agenda/grille-semaine';
import { t } from '../i18n';

// Ce composant vit dans `components/` et non dans `pages/tableau/` : la page agenda d'un groupe et le tableau de bord
// le montent tous les deux, il n'appartient à aucune des deux. Le placement est dans `agenda/grille-semaine.ts`.

/** Variables CSS posées en ligne (`--decalage`, `--colonne`…) : le calcul est en TS, la géométrie en CSS. */
type StyleVariables = CSSProperties & Record<`--${string}`, string | number>;

const HEURES = Array.from({ length: 24 }, (_, h) => h);
const PAS_MINUTES = 15;
const DUREE_CLIC_DEFAUT = 60;

interface SelectionCreneau {
  jour: string;
  ancreMinute: number;
  debutMinute: number;
  finMinute: number;
  aGlisse: boolean;
}

function formaterMinute(minute: number): string {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formaterChampDateHeure(jour: string, minute: number): string {
  if (minute >= MINUTES_PAR_JOUR) return `${ajouterJours(jour, 1)}T00:00`;
  return `${jour}T${formaterMinute(minute)}`;
}

function minuteDepuisPointeur(clientY: number, element: HTMLElement): number {
  const rect = element.getBoundingClientRect();
  if (rect.height <= 0) return 0;
  const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
  return ratio * MINUTES_PAR_JOUR;
}

function ContenuEntree({ entree, jour, masquerHoraire }: { entree: EntreeGrille; jour: string; masquerHoraire: boolean }) {
  return (
    <>
      <time className={masquerHoraire ? 'sr-only' : 'semaine-heure'} dateTime={entree.starts_at}>
        {libelleHoraireDansJour(entree, jour)}
      </time>{' '}
      <span className="semaine-titre">
        {entree.titre}
        {entree.annule && ` (${t('agenda.annule')})`}
      </span>
    </>
  );
}

function Bloc({
  entree,
  jour,
  style,
  masquerHoraire = false,
  onChoisir,
}: {
  entree: EntreeGrille;
  jour: string;
  style?: StyleVariables;
  masquerHoraire?: boolean;
  onChoisir?: ((entree: EntreeGrille) => void) | undefined;
}) {
  const classe = `semaine-bloc ${entree.genre === 'occupe' ? 'semaine-occupe' : `bordure-${entree.couleur}`}${entree.annule ? ' evenement-annule' : ''}`;
  const libelle = estMultiJours(entree) ? libellePlageCourte(entree) : libelleHoraire(entree);
  const titre = `${libelle} — ${entree.titre}`;
  const contenu = <ContenuEntree entree={entree} jour={jour} masquerHoraire={masquerHoraire} />;
  return entree.lien === null ? (
    <div className={classe} style={style} title={titre}>
      {contenu}
    </div>
  ) : (
    <a
      className={classe}
      style={style}
      href={entree.lien}
      title={titre}
      onClick={(e) => {
        if (onChoisir !== undefined && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
          e.preventDefault();
          onChoisir(entree);
        }
      }}
    >
      {contenu}
    </a>
  );
}

/**
 * Grille horaire de la semaine : heures en lignes, jours en colonnes. Tant que le CONTENEUR est trop étroit pour sept
 * colonnes lisibles (`@container semaine`, voir la feuille de style) un seul jour tient à l'écran : les jours défilent
 * horizontalement (`scroll-snap`) et un ruban de pastilles permet de sauter à l'un d'eux ; au-delà, les sept jours sont
 * côte à côte. Le seuil n'existe qu'en CSS : le JavaScript lit son effet (voir `unSeulJour`) au lieu de le répéter. Sémantique : une région au clavier (défilable), un groupe étiqueté par jour, des liens dans
 * l'ordre chronologique. Pas de `role="grid"` : les blocs positionnés ne forment pas un tableau de cellules.
 */
export function GrilleSemaine({
  semaine,
  entrees,
  jourActuel,
  periode,
  onChoisir,
  onCreerCreneau,
}: {
  semaine: readonly string[];
  entrees: readonly EntreeGrille[];
  jourActuel: string;
  /** Libellé de la période (« Semaine du 16 mars »), repris dans le nom de la région. */
  periode: string;
  onChoisir?: ((entree: EntreeGrille) => void) | undefined;
  onCreerCreneau?: ((debut: string, fin: string) => void) | undefined;
}) {
  const placee = useMemo(() => composerSemaine(semaine, entrees), [semaine, entrees]);
  const zone = useRef<HTMLDivElement>(null);
  const corpsHeures = useRef<HTMLDivElement>(null);
  const idBase = useId();
  const premierJour = semaine[0] ?? '';
  // La semaine s'ouvre sur aujourd'hui si elle le contient, sinon sur son lundi.
  const indexInitial = Math.max(0, semaine.indexOf(jourActuel));
  const [indexVisible, setIndexVisible] = useState(indexInitial);
  const [selection, setSelection] = useState<SelectionCreneau | null>(null);
  const traiteParPointeurRef = useRef(false);

  // Mode « un jour à la fois » = l'aimantation horizontale est active. On lit le style calculé plutôt que de redupliquer le
  // seuil du `@container` en JS : les deux ne peuvent pas se désynchroniser (le seuil se règle à un seul endroit, le CSS).
  const unSeulJour = (): boolean => zone.current !== null && getComputedStyle(zone.current).scrollSnapType !== 'none';
  const largeurJour = (): number => zone.current?.querySelector<HTMLElement>('.semaine-jour')?.offsetWidth ?? 0;

  useEffect(() => {
    if (zone.current === null || !unSeulJour()) return;
    zone.current.scrollTo({
      left: indexInitial * largeurJour(),
      behavior: 'auto',
    });
    setIndexVisible(indexInitial);
  }, [premierJour, indexInitial]);

  // Les heures hors plage restent atteignables en défilant ; à l'ouverture on se cale sur l'heure courante (semaine en cours),
  // sinon sur le premier événement du jour affiché (ou de la semaine, jours côte à côte), sinon sur le début de la plage.
  const semaineEnCours = semaine.includes(jourActuel);
  // L'heure courante pilote seule le calage de la semaine en cours : y changer de jour ne fait pas remonter la grille.
  const indexCalage = semaineEnCours ? -1 : indexVisible;
  useEffect(() => {
    if (zone.current === null || corpsHeures.current === null) return;
    const pxParMinute = corpsHeures.current.offsetHeight / MINUTES_PAR_JOUR;
    const maintenant = new Date();
    const minutesVisibles = (zone.current.clientHeight - corpsHeures.current.offsetTop) / pxParMinute;
    const minute = minuteDeCalage(
      placee.plage,
      semaineEnCours ? maintenant.getHours() * 60 + maintenant.getMinutes() : null,
      premierDebut(placee.jours, unSeulJour() ? indexVisible : null),
      minutesVisibles,
    );
    zone.current.scrollTop = minute * pxParMinute;
  }, [premierJour, semaineEnCours, indexCalage, placee]);

  const surDefilement = (): void => {
    if (zone.current === null || !unSeulJour()) return;
    setIndexVisible(indexJourVisible(zone.current.scrollLeft, largeurJour(), semaine.length));
  };

  const aller = (index: number): void => {
    if (zone.current === null) return;
    const reduit = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    zone.current.scrollTo({
      left: index * largeurJour(),
      behavior: reduit ? 'auto' : 'smooth',
    });
    setIndexVisible(index);
  };

  const clicSurBloc = (target: EventTarget | null): boolean =>
    target instanceof Element && target.closest('.semaine-bloc') !== null;

  const surPointerDown = (jour: string, e: PointerEvent<HTMLDivElement>): void => {
    if (onCreerCreneau === undefined || e.pointerType === 'touch' || e.button !== 0 || clicSurBloc(e.target)) return;
    const debut = Math.min(
      MINUTES_PAR_JOUR - PAS_MINUTES,
      Math.floor(minuteDepuisPointeur(e.clientY, e.currentTarget) / PAS_MINUTES) * PAS_MINUTES,
    );
    e.currentTarget.setPointerCapture(e.pointerId);
    traiteParPointeurRef.current = false;
    setSelection({
      jour,
      ancreMinute: debut,
      debutMinute: debut,
      finMinute: debut + PAS_MINUTES,
      aGlisse: false,
    });
  };

  const surPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (selection === null) return;
    const courante = Math.max(
      0,
      Math.min(MINUTES_PAR_JOUR, Math.round(minuteDepuisPointeur(e.clientY, e.currentTarget) / PAS_MINUTES) * PAS_MINUTES),
    );
    const debutMinute = courante >= selection.ancreMinute ? selection.ancreMinute : courante;
    const finMinute =
      courante >= selection.ancreMinute
        ? Math.max(selection.ancreMinute + PAS_MINUTES, courante)
        : Math.min(MINUTES_PAR_JOUR, selection.ancreMinute + PAS_MINUTES);
    const aGlisse = selection.aGlisse || finMinute - debutMinute > PAS_MINUTES || debutMinute !== selection.ancreMinute;
    if (debutMinute !== selection.debutMinute || finMinute !== selection.finMinute || aGlisse !== selection.aGlisse) {
      setSelection({ ...selection, debutMinute, finMinute, aGlisse });
    }
  };

  const surPointerUp = (e: PointerEvent<HTMLDivElement>): void => {
    if (selection === null || onCreerCreneau === undefined) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const { jour, debutMinute, finMinute, aGlisse } = selection;
    setSelection(null);
    traiteParPointeurRef.current = true;
    const finEffective = aGlisse ? finMinute : Math.min(MINUTES_PAR_JOUR, debutMinute + DUREE_CLIC_DEFAUT);
    onCreerCreneau(formaterChampDateHeure(jour, debutMinute), formaterChampDateHeure(jour, finEffective));
  };

  const surPointerCancel = (): void => {
    if (selection !== null) setSelection(null);
  };

  const surClicCorps = (jour: string, e: MouseEvent<HTMLDivElement>): void => {
    if (traiteParPointeurRef.current) {
      traiteParPointeurRef.current = false;
      return;
    }
    if (onCreerCreneau === undefined || clicSurBloc(e.target)) return;
    const debut = Math.min(
      MINUTES_PAR_JOUR - PAS_MINUTES,
      Math.floor(minuteDepuisPointeur(e.clientY, e.currentTarget) / PAS_MINUTES) * PAS_MINUTES,
    );
    const fin = Math.min(MINUTES_PAR_JOUR, debut + DUREE_CLIC_DEFAUT);
    onCreerCreneau(formaterChampDateHeure(jour, debut), formaterChampDateHeure(jour, fin));
  };

  const style: StyleVariables = {
    '--plage-heures': placee.plage.fin - placee.plage.debut,
    '--bande-lignes': placee.lignesBande,
  };

  return (
    <div className="semaine">
      <div className="ruban-hebdo-mobile">
        <div className="ruban-hebdo-jours" role="group" aria-label={t('agenda.semaine_jours')}>
          {placee.jours.map((j, i) => {
            const premiere = j.journee[0] ?? j.blocs[0]?.entree;
            return (
              <button
                key={j.jour}
                type="button"
                className={`ruban-jour${j.jour === jourActuel ? ' aujourdhui' : ''}${i === indexVisible ? ' selectionne' : ''}${premiere !== undefined ? ' avec-evenement' : ''}`}
                aria-current={i === indexVisible ? 'true' : undefined}
                aria-label={libelleJour(j.jour, {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })}
                onClick={() => aller(i)}
              >
                <span className="ruban-jour-nom">{libelleJourCourt(j.jour)}</span>
                <span className="ruban-jour-num">{Number(j.jour.slice(8))}</span>
                {premiere !== undefined && <span className={`ruban-jour-point couleur-${premiere.couleur}`} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </div>

      <div
        ref={zone}
        className="semaine-defilement"
        role="region"
        aria-label={t('agenda.semaine_grille', { periode })}
        tabIndex={0}
        style={style}
        onScroll={surDefilement}
      >
        <div className="semaine-heures" aria-hidden="true">
          <div className="semaine-entete" />
          {placee.lignesBande > 0 && <div className="semaine-bande" />}
          <div ref={corpsHeures} className="semaine-corps">
            {HEURES.slice(1).map((h) => (
              <span key={h} className="semaine-heure-ligne" style={{ '--heure': h } as StyleVariables}>
                {libelleHeure(h)}
              </span>
            ))}
          </div>
        </div>

        {placee.jours.map((j) => (
          <div
            key={j.jour}
            role="group"
            aria-labelledby={`${idBase}-${j.jour}`}
            aria-current={j.jour === jourActuel ? 'date' : undefined}
            className={`semaine-jour${j.jour === jourActuel ? ' aujourdhui' : ''}`}
          >
            <h3 id={`${idBase}-${j.jour}`} className="semaine-entete">
              <time dateTime={j.jour}>
                <span aria-hidden="true">{libelleJour(j.jour, { weekday: 'short', day: 'numeric' })}</span>
                <span className="sr-only">
                  {libelleJour(j.jour, {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                  })}
                </span>
              </time>
            </h3>
            {placee.lignesBande > 0 && (
              <div className="semaine-bande">
                {j.journee.map((entree) => (
                  <Bloc key={entree.cle} entree={entree} jour={j.jour} masquerHoraire onChoisir={onChoisir} />
                ))}
              </div>
            )}
            <div
              className={`semaine-corps${onCreerCreneau !== undefined ? ' semaine-corps-creatable' : ''}${selection !== null ? ' semaine-corps-selection' : ''}`}
              onPointerDown={(e) => surPointerDown(j.jour, e)}
              onPointerMove={surPointerMove}
              onPointerUp={surPointerUp}
              onPointerCancel={surPointerCancel}
              onClick={(e) => surClicCorps(j.jour, e)}
            >
              {selection !== null && selection.jour === j.jour && (
                <div
                  className="semaine-bloc-creation"
                  style={
                    {
                      '--decalage': selection.debutMinute,
                      '--hauteur': selection.finMinute - selection.debutMinute,
                    } as StyleVariables
                  }
                  aria-hidden="true"
                >
                  {`${formaterMinute(selection.debutMinute)} – ${formaterMinute(selection.finMinute)}`}
                </div>
              )}
              {j.blocs.map((b) => (
                <Bloc
                  key={b.entree.cle}
                  entree={b.entree}
                  jour={j.jour}
                  onChoisir={onChoisir}
                  style={{
                    '--decalage': b.decalage,
                    '--hauteur': b.hauteur,
                    '--colonne': b.colonne,
                    '--colonnes': b.colonnes,
                  }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      {semaineVide(placee) && <p className="discret semaine-vide">{t('agenda.rien')}</p>}
    </div>
  );
}
