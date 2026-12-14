import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type RefObject } from 'react';
import {
  ajouterJours,
  aujourdhui,
  debutSemaine,
  heureLocaleDepuisInstant,
  instantDepuisHeureLocale,
  jourDeDebut,
  joursDe,
  joursDeSemaine,
} from '../agenda/dates';
import { libelleDateHoraire, libelleHoraire, libelleJour, libelleJourCourt, libelleMois } from '../agenda/format';
import {
  ajouterSource,
  listerSources,
  modifierSource,
  supprimerSource,
  synchroniserSource,
  type SourceAgenda,
  type StatutSource,
} from '../api/agenda-externe';
import {
  creerCreneauPersonnel,
  listerMonAgenda,
  supprimerCreneauPersonnel,
  type CreneauPersonnel,
} from '../api/agenda-personnel';
import {
  lireEvenement,
  lirePresences,
  repondre,
  type DetailEvenement,
  type Presences,
  type ReponsePresence,
} from '../api/evenements';
import {
  creerAbonnement,
  listerAbonnements,
  revoquerAbonnement,
  type Abonnement,
  type AbonnementCree,
} from '../api/flux';
import { lireTableauDeBord } from '../api/tableau-de-bord';
import type { Moi } from '../api/groupes';
import { lienGoogleAgenda } from '../api/lien-google';
import { ChampFuseau } from '../components/ChampFuseau';
import { ChampsPeriode } from '../components/ChampsPeriode';
import { ChargementPage, SqueletteCarte } from '../components/ChargementPage';
import { DialogueConfirmation } from '../components/DialogueConfirmation';
import { Erreur, messageDe } from '../components/Erreur';
import {
  IconeCalendrier,
  IconeCalendrierPlus,
  IconeCoche,
  IconeCopier,
  IconeLieu,
  IconeListe,
  IconePlus,
  IconePoubelle,
  IconeRetour,
} from '../components/Icones';
import { TexteAvecLiens } from '../components/TexteAvecLiens';
import { useFenetreCalendrier, useNavigationCalendrier } from '../hooks/useFenetreCalendrier';
import { remplacerFragment, useFragment } from '../hooks/useFragment';
import { useLecture } from '../hooks/useLecture';
import { useModeInterface } from '../hooks/useModeInterface';
import { useSoumission } from '../hooks/useSoumission';
import { useTableauDeBord } from '../hooks/useTableauDeBord';
import { t, type CleTexte } from '../i18n';
import { JOURS_LISTE_DEFAUT, JOURS_LISTE_MAX } from '../lib/etat-agenda';
import { separerFragment } from '../lib/fragment-route';
import { cleAccord } from '../lib/pluriel';
import { cleStatutCompact, formaterDateEnClair, formaterDateEvenement } from './tableau/formats';
import {
  couleursParGroupe,
  elementsCalendrier,
  grouperParJour,
  lienElementCalendrier,
  nonTermines,
  termines,
  type CouleurGroupe,
  type ElementCalendrier,
  type FiltreCalendrier,
} from './tableau/selecteurs';

type OngletMobile = 'upcoming' | 'week' | 'ical';
type VuePc = 'semaine' | 'liste';

interface SelectionAgenda {
  readonly sorte: 'groupe' | 'perso';
  readonly id: string;
}

interface BlocGrillePc {
  readonly element: ElementCalendrier;
  readonly couleur: CouleurGroupe;
  readonly heureLibelle: string;
  readonly topPx: number;
  readonly hauteurPx: number;
  readonly colonne: number;
  readonly colonnes: number;
}

const HEURE_DEBUT_GRILLE = 8;
const HEURE_FIN_GRILLE = 23;
const PIXELS_PAR_MINUTE = 0.6;
const HAUTEUR_BLOC_MIN = 30;
const DUREE_DEFAUT_MIN = 60;
const DUREE_MIN_BLOC = 45;
const HEURES_GRILLE = Array.from(
  { length: HEURE_FIN_GRILLE - HEURE_DEBUT_GRILLE + 1 },
  (_, i) => HEURE_DEBUT_GRILLE + i,
);

const STATUTS_SOURCE: Readonly<Record<StatutSource, CleTexte>> = {
  ok: 'source.statut_ok',
  vide: 'source.statut_vide',
  injoignable: 'source.statut_injoignable',
  trop_gros: 'source.statut_trop_gros',
  illisible: 'source.statut_illisible',
  refuse: 'source.statut_refuse',
  cle_illisible: 'source.statut_cle_illisible',
};

const REPONSES: readonly ReponsePresence[] = ['yes', 'maybe', 'no'];

function IconeChevronDroit({ className = 'icone' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

function IconeFermer({ className = 'icone' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

function dateCourte(instant: string): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return instant;
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function libelleEnteteJour(jourIso: string, jourActuel: string): string {
  if (jourIso === jourActuel) return t('tableau.aujourdhui');
  if (jourIso === ajouterJours(jourActuel, 1)) return t('tableau.demain');
  return libelleJour(jourIso, { weekday: 'long', day: 'numeric', month: 'long' });
}

function heureDepuisIso(instant: string, fuseau: string): string {
  try {
    return heureLocaleDepuisInstant(instant, fuseau).slice(11, 16);
  } catch {
    return '';
  }
}

function heuresElement(el: ElementCalendrier): { readonly debut: string; readonly fin: string | null } {
  if (el.all_day) {
    return { debut: t('tableau.journee_entiere'), fin: null };
  }
  const debut = heureDepuisIso(el.starts_at, el.time_zone);
  const fin = el.ends_at !== null ? heureDepuisIso(el.ends_at, el.time_zone) : null;
  return { debut: debut !== '' ? debut : libelleHoraire(el), fin: fin !== '' ? fin : null };
}

function minutesDepuisHhMm(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number.parseInt(hStr ?? '18', 10);
  const m = Number.parseInt(mStr ?? '0', 10);
  if (Number.isNaN(h) || Number.isNaN(m)) return 18 * 60;
  return h * 60 + m;
}

function calculerBlocsPourJour(
  jourIso: string,
  elements: readonly ElementCalendrier[],
  couleurParGroupe: ReadonlyMap<string, CouleurGroupe>,
): BlocGrillePc[] {
  const candidats: Array<{
    readonly element: ElementCalendrier;
    readonly couleur: CouleurGroupe;
    readonly heureLibelle: string;
    readonly startMin: number;
    readonly endMin: number;
  }> = [];

  for (const el of elements) {
    if (!joursDe(el).includes(jourIso)) continue;
    const couleur: CouleurGroupe =
      el.sorte === 'perso' ? 'violet' : (couleurParGroupe.get(el.group_id) ?? 'indigo');

    let startMin = HEURE_DEBUT_GRILLE * 60;
    let endMin = HEURE_DEBUT_GRILLE * 60 + DUREE_MIN_BLOC;
    let heureLibelle = t('tableau.journee_entiere');

    if (!el.all_day) {
      const debutLocal = heureLocaleDepuisInstant(el.starts_at, el.time_zone);
      const finLocal = el.ends_at !== null ? heureLocaleDepuisInstant(el.ends_at, el.time_zone) : null;
      const jourDebut = debutLocal.slice(0, 10);
      const jourFin = finLocal !== null ? finLocal.slice(0, 10) : jourDebut;
      const heureDebut = debutLocal.slice(11, 16);
      const heureFin = finLocal !== null ? finLocal.slice(11, 16) : null;

      heureLibelle = heureDebut;
      const minJourDebut =
        jourIso === jourDebut
          ? minutesDepuisHhMm(heureDebut)
          : HEURE_DEBUT_GRILLE * 60;
      const minJourFin =
        jourFin > jourIso
          ? 24 * 60
          : heureFin !== null
            ? minutesDepuisHhMm(heureFin)
            : minJourDebut + DUREE_DEFAUT_MIN;

      startMin = Math.max(HEURE_DEBUT_GRILLE * 60, Math.min(HEURE_FIN_GRILLE * 60, minJourDebut));
      endMin = Math.max(startMin + DUREE_MIN_BLOC, Math.min(24 * 60, minJourFin));
    }

    candidats.push({ element: el, couleur, heureLibelle, startMin, endMin });
  }

  candidats.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  // Placement en colonnes pour les créneaux qui se chevauchent sur la même journée.
  const finsColonnes: number[] = [];
  const places: Array<{
    readonly c: (typeof candidats)[number];
    readonly colonne: number;
  }> = [];

  for (const c of candidats) {
    let colLibre = finsColonnes.findIndex((fin) => fin <= c.startMin);
    if (colLibre === -1) {
      colLibre = finsColonnes.length;
      finsColonnes.push(c.endMin);
    } else {
      finsColonnes[colLibre] = c.endMin;
    }
    places.push({ c, colonne: colLibre });
  }

  const nbColonnes = Math.max(1, finsColonnes.length);
  return places.map(({ c, colonne }) => ({
    element: c.element,
    couleur: c.couleur,
    heureLibelle: c.heureLibelle,
    topPx: Math.round((c.startMin - HEURE_DEBUT_GRILLE * 60) * PIXELS_PAR_MINUTE),
    hauteurPx: Math.max(HAUTEUR_BLOC_MIN, Math.round((c.endMin - c.startMin) * PIXELS_PAR_MINUTE)),
    colonne,
    colonnes: nbColonnes,
  }));
}

function classeBadgePresence(statut: ElementCalendrier extends never ? never : 'yes' | 'maybe' | 'no' | null, estTelephone: boolean): string {
  if (estTelephone) {
    if (statut === 'yes') return 'm-badge m-badge--positif';
    if (statut === 'maybe') return 'm-badge m-badge--photos';
    if (statut === 'no') return 'm-badge m-badge--negatif';
    return 'm-badge';
  }
  if (statut === 'yes') return 'badge badge-positif';
  if (statut === 'maybe') return 'badge badge-photos';
  if (statut === 'no') return 'badge badge-negatif';
  return 'badge';
}

function FormulaireCreneauPerso({
  fuseauDefaut,
  dateInitiale,
  estTelephone,
  enCours,
  erreur,
  onSoumettre,
  onAnnuler,
}: {
  fuseauDefaut: string;
  dateInitiale: string;
  estTelephone: boolean;
  enCours: boolean;
  erreur: string | null;
  onSoumettre: (valeurs: {
    title: string;
    description: string | null;
    location_name: string | null;
    all_day: boolean;
    starts_at: string;
    ends_at: string | null;
    time_zone: string;
  }) => void;
  onAnnuler: () => void;
}) {
  const [titre, setTitre] = useState('');
  const [journeeEntiere, setJourneeEntiere] = useState(false);
  const [debut, setDebut] = useState(() => `${dateInitiale}T19:00`);
  const [fin, setFin] = useState('');
  const [fuseau, setFuseau] = useState(fuseauDefaut);
  const [lieu, setLieu] = useState('');
  const [description, setDescription] = useState('');
  const [erreurLocale, setErreurLocale] = useState<string | null>(null);

  const gererSoumission = (e: FormEvent): void => {
    e.preventDefault();
    setErreurLocale(null);
    const fuseauNet = fuseau.trim();
    let startsAt: string;
    let endsAt: string | null = null;
    try {
      startsAt = journeeEntiere ? debut : instantDepuisHeureLocale(debut, fuseauNet);
      if (fin !== '') endsAt = journeeEntiere ? fin : instantDepuisHeureLocale(fin, fuseauNet);
    } catch {
      setErreurLocale(t('evenement_form.fuseau_invalide'));
      return;
    }
    onSoumettre({
      title: titre.trim(),
      description: description.trim() === '' ? null : description.trim(),
      location_name: lieu.trim() === '' ? null : lieu.trim(),
      all_day: journeeEntiere,
      starts_at: startsAt,
      ends_at: endsAt,
      time_zone: fuseauNet,
    });
  };

  return (
    <form onSubmit={gererSoumission} className={estTelephone ? 'm-stack' : 'form-stack'}>
      <label className="form-field">
        <span className="form-label">{t('agenda_perso.champ_titre')}</span>
        <input
          type="text"
          value={titre}
          maxLength={140}
          onChange={(e) => setTitre(e.target.value)}
          required
        />
      </label>
      <label className="checkbox-line">
        <input
          type="checkbox"
          checked={journeeEntiere}
          onChange={(e) => {
            setJourneeEntiere(e.target.checked);
            const versJournee = e.target.checked;
            const convertir = (v: string): string =>
              v === '' ? v : versJournee ? v.slice(0, 10) : v.length === 10 ? `${v}T00:00` : v;
            setDebut(convertir);
            setFin(convertir);
          }}
        />
        <span>{t('agenda_perso.champ_journee')}</span>
      </label>
      <ChampsPeriode
        journee={journeeEntiere}
        debut={debut}
        fin={fin}
        onDebut={setDebut}
        onFin={setFin}
        cleLibelleDebut="agenda_perso.champ_debut"
        cleLibelleFin="agenda_perso.champ_fin"
      />
      <div className="grille-champs-2">
        <label className="form-field">
          <span className="form-label">{t('agenda_perso.champ_fuseau')}</span>
          <ChampFuseau value={fuseau} onChange={setFuseau} />
        </label>
        <label className="form-field">
          <span className="form-label">{t('agenda_perso.champ_lieu')}</span>
          <input type="text" value={lieu} maxLength={140} onChange={(e) => setLieu(e.target.value)} />
        </label>
      </div>
      <label className="form-field">
        <span className="form-label">{t('agenda_perso.champ_description')}</span>
        <textarea
          value={description}
          maxLength={5000}
          rows={2}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <Erreur message={erreurLocale ?? erreur} />
      <div className={estTelephone ? 'm-row' : 'flex-between gap-2'}>
        <button
          type="button"
          className={estTelephone ? 'm-btn m-grow' : 'btn btn-secondary btn-sm'}
          disabled={enCours}
          onClick={onAnnuler}
        >
          {t('commun.annuler')}
        </button>
        <button
          type="submit"
          className={estTelephone ? 'm-btn m-btn--primary m-grow' : 'btn btn-primary btn-sm'}
          disabled={enCours || titre.trim() === '' || debut === ''}
        >
          {enCours ? t('commun.creation') : t('agenda_perso.ajouter')}
        </button>
      </div>
    </form>
  );
}

function FormulaireAjoutSourceIcal({
  estTelephone,
  onAjoutee,
  onAnnuler,
}: {
  estTelephone: boolean;
  onAjoutee: (message: string) => void;
  onAnnuler: () => void;
}) {
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const enVol = useRef(false);

  const soumettre = (e: FormEvent): void => {
    e.preventDefault();
    if (enVol.current) return;
    setErreur(null);
    enVol.current = true;
    setEnvoi(true);
    ajouterSource(url.trim(), label.trim() === '' ? null : label.trim())
      .then((s) => {
        onAjoutee(
          s.synchronisation.statut === 'ok'
            ? t(cleAccord('source.ajoutee', s.synchronisation.creneaux_importes), {
                n: String(s.synchronisation.creneaux_importes),
              })
            : t('source.ajoutee_mais', { raison: t(STATUTS_SOURCE[s.synchronisation.statut]) }),
        );
      })
      .catch((err: unknown) => setErreur(messageDe(err)))
      .finally(() => {
        enVol.current = false;
        setEnvoi(false);
      });
  };

  return (
    <form onSubmit={soumettre} className={estTelephone ? 'm-stack' : 'form-stack'}>
      <div className={estTelephone ? 'm-banner m-banner--warning' : 'banner banner-warning'}>
        <span>{t('source.avertissement_icloud')}</span>
      </div>
      <label className="form-field">
        <span className="form-label">{t('source.champ_url')}</span>
        <input
          type="url"
          value={url}
          maxLength={2048}
          required
          disabled={envoi}
          placeholder={t('source.url_exemple')}
          onChange={(e) => setUrl(e.target.value)}
        />
      </label>
      <p className="text-xxs text-muted">{t('source.aide_google')}</p>
      <p className="text-xxs text-muted">{t('source.aide_outlook')}</p>
      <label className="form-field">
        <span className="form-label">{t('source.champ_label')}</span>
        <input
          type="text"
          value={label}
          maxLength={60}
          disabled={envoi}
          onChange={(e) => setLabel(e.target.value)}
        />
      </label>
      <p className="text-xxs text-muted">{t('source.rappel_confidentialite')}</p>
      <Erreur message={erreur} />
      <div className={estTelephone ? 'm-row' : 'flex-between gap-2'}>
        <button
          type="button"
          className={estTelephone ? 'm-btn m-grow' : 'btn btn-secondary btn-sm'}
          disabled={envoi}
          onClick={onAnnuler}
        >
          {t('commun.annuler')}
        </button>
        <button
          type="submit"
          className={estTelephone ? 'm-btn m-btn--primary m-grow' : 'btn btn-primary btn-sm'}
          disabled={envoi || url.trim() === ''}
        >
          {envoi ? t('source.ajout_en_cours') : t('source.ajouter')}
        </button>
      </div>
      {envoi && (
        <p role="status" className="text-xs text-muted">
          {t('source.ajout_patience')}
        </p>
      )}
    </form>
  );
}

function PanneauCreationAbonnement({
  groupes,
  abonnements,
  estTelephone,
  onCree,
  onFerme,
  onAdresse,
}: {
  groupes: readonly { readonly group_id: string; readonly name: string }[];
  abonnements: Abonnement[] | null;
  estTelephone: boolean;
  onCree: () => void;
  onFerme: () => void;
  onAdresse: (visible: boolean) => void;
}) {
  const [nom, setNom] = useState('');
  const [groupeId, setGroupeId] = useState('');
  const [inclurePerso, setInclurePerso] = useState(false);
  const [refuses, setRefuses] = useState(true);
  const [cree, setCree] = useState<AbonnementCree | null>(null);
  const [copie, setCopie] = useState<{ cible: 'webcal' | 'https'; ok: boolean } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const creation = useSoumission();
  const champWebcal = useRef<HTMLInputElement>(null);
  const champHttps = useRef<HTMLInputElement>(null);

  const idRevoque = cree !== null && abonnements?.some((a) => a.id === cree.id && a.revoked_at !== null) === true;
  const adresseVisible = cree !== null && !idRevoque;

  useEffect(() => {
    onAdresse(adresseVisible);
    return () => onAdresse(false);
  }, [adresseVisible, onAdresse]);

  const soumettre = (e: FormEvent): void => {
    e.preventDefault();
    setErreur(null);
    creation
      .lancer(() =>
        creerAbonnement({
          label: nom.trim() === '' ? null : nom.trim(),
          group_id: groupeId === '' ? null : groupeId,
          include_personal: inclurePerso,
          include_declined: refuses,
        }).then((a) => {
          setCree(a);
          setCopie(null);
          setNom('');
          onCree();
        }),
      )
      .catch((err: unknown) => setErreur(messageDe(err)));
  };

  const copier = (cible: 'webcal' | 'https', adresse: string, champ: RefObject<HTMLInputElement | null>): void => {
    const repli = (): void => {
      champ.current?.select();
      setCopie({ cible, ok: false });
    };
    try {
      if (typeof navigator.clipboard?.writeText !== 'function') {
        repli();
        return;
      }
      navigator.clipboard.writeText(adresse).then(() => setCopie({ cible, ok: true }), repli);
    } catch {
      repli();
    }
  };

  if (cree !== null && adresseVisible) {
    return (
      <div role="status" className="flux-cree">
        <h4>{t('flux.url_titre')}</h4>
        <p role="alert" className="message-avertissement">
          {t('flux.url_avertissement')}
        </p>
        <div className="flux-bloc">
          <a href={cree.url_webcal} className={estTelephone ? 'm-btn m-btn--primary' : 'btn btn-primary btn-sm'}>
            {t('flux.ajouter_calendrier')}
          </a>
          <p className="texte-doux">{t('flux.ajouter_calendrier_aide')}</p>
        </div>
        <div className="flux-bloc">
          <h5>{t('flux.webcal_titre')}</h5>
          <div className="barre-compacte">
            <input
              ref={champWebcal}
              type="text"
              readOnly
              className="champ-adresse"
              value={cree.url_webcal}
              aria-label={t('flux.webcal_titre')}
              onFocus={(e) => e.target.select()}
            />
            <button
              type="button"
              className={estTelephone ? 'm-btn m-btn--compact' : 'btn btn-secondary btn-xs'}
              onClick={() => copier('webcal', cree.url_webcal, champWebcal)}
            >
              <IconeCopier className="icone-sm" />
              <span>{t('flux.copier')}</span>
            </button>
          </div>
          {copie?.cible === 'webcal' &&
            (copie.ok ? (
              <p className="message-succes">{t('flux.copie')}</p>
            ) : (
              <p role="alert">{t('flux.copie_impossible')}</p>
            ))}
        </div>
        <div className="flux-bloc">
          <h5>{t('flux.url_https_titre')}</h5>
          <div className="barre-compacte">
            <input
              ref={champHttps}
              type="text"
              readOnly
              className="champ-adresse"
              value={cree.url}
              aria-label={t('flux.url_https_titre')}
              onFocus={(e) => e.target.select()}
            />
            <button
              type="button"
              className={estTelephone ? 'm-btn m-btn--compact' : 'btn btn-secondary btn-xs'}
              onClick={() => copier('https', cree.url, champHttps)}
            >
              <IconeCopier className="icone-sm" />
              <span>{t('flux.copier')}</span>
            </button>
          </div>
          {copie?.cible === 'https' &&
            (copie.ok ? (
              <p className="message-succes">{t('flux.copie')}</p>
            ) : (
              <p role="alert">{t('flux.copie_impossible')}</p>
            ))}
          <p>
            <a
              href={lienGoogleAgenda(cree.url)}
              className={estTelephone ? 'm-btn m-btn--compact' : 'btn btn-secondary btn-xs'}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('flux.google_lien')}
            </a>
          </p>
        </div>
        <button
          type="button"
          className={estTelephone ? 'm-btn m-btn--primary' : 'btn btn-primary btn-sm'}
          onClick={() => {
            setCree(null);
            onFerme();
          }}
        >
          {t('flux.fermer')}
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={soumettre} className={estTelephone ? 'm-stack' : 'form-stack'}>
      <Erreur message={erreur} />
      <label className="form-field">
        <span className="form-label">{t('flux.nom')}</span>
        <input
          type="text"
          value={nom}
          maxLength={80}
          placeholder={t('flux.nom_exemple')}
          onChange={(e) => setNom(e.target.value)}
        />
      </label>
      <label className="form-field">
        <span className="form-label">{t('flux.portee')}</span>
        <select value={groupeId} onChange={(e) => setGroupeId(e.target.value)}>
          <option value="">{t('flux.tous_groupes')}</option>
          {groupes.map((g) => (
            <option key={g.group_id} value={g.group_id}>
              {g.name}
            </option>
          ))}
        </select>
      </label>
      <label className="checkbox-line">
        <input type="checkbox" checked={inclurePerso} onChange={(e) => setInclurePerso(e.target.checked)} />
        <span>{t('flux.inclure_perso')}</span>
      </label>
      <label className="checkbox-line">
        <input type="checkbox" checked={refuses} onChange={(e) => setRefuses(e.target.checked)} />
        <span>{t('flux.refuses')}</span>
      </label>
      <div className={estTelephone ? 'm-row' : 'flex gap-2'}>
        <button
          type="button"
          className={estTelephone ? 'm-btn m-grow' : 'btn btn-secondary btn-sm'}
          disabled={creation.enCours}
          onClick={onFerme}
        >
          {t('commun.annuler')}
        </button>
        <button
          type="submit"
          className={estTelephone ? 'm-btn m-btn--primary m-grow' : 'btn btn-primary btn-sm'}
          disabled={creation.enCours}
        >
          {creation.enCours ? t('commun.creation') : t('flux.creer')}
        </button>
      </div>
    </form>
  );
}

/** Agenda global multi-groupes + créneaux personnels + sources iCal externes, adapté téléphone et PC. */
export function AgendaGlobal({ moi }: { moi: Moi }) {
  const modeInterface = useModeInterface();
  const estTelephone = modeInterface === 'telephone';
  const jourActuel = aujourdhui();

  const [ongletMobile, setOngletMobile] = useState<OngletMobile>('upcoming');
  const [vuePc, setVuePc] = useState<VuePc>('semaine');
  const [afficherPasses, setAfficherPasses] = useState(false);
  const [joursPasses, setJoursPasses] = useState(JOURS_LISTE_DEFAUT);
  const [filtre, setFiltre] = useState<FiltreCalendrier>('tous');
  const [jourSelectionne, setJourSelectionne] = useState<string>(jourActuel);
  const [selectionPc, setSelectionPc] = useState<SelectionAgenda | null>(null);

  const [creationPersoOuverte, setCreationPersoOuverte] = useState(false);
  const [choixGroupeEvtOuvert, setChoixGroupeEvtOuvert] = useState(false);
  const [ajoutSourceOuvert, setAjoutSourceOuvert] = useState(false);
  const [ajoutFluxOuvert, setAjoutFluxOuvert] = useState(false);
  const [adresseFluxVisible, setAdresseFluxVisible] = useState(false);
  const [infoIcal, setInfoIcal] = useState<string | null>(null);
  const [erreurIcal, setErreurIcal] = useState<string | null>(null);
  const [erreurAction, setErreurAction] = useState<string | null>(null);
  const [sourceOccupeeId, setSourceOccupeeId] = useState<string | null>(null);
  const [sourceASupprimer, setSourceASupprimer] = useState<SourceAgenda | null>(null);
  const [fluxARevoquerId, setFluxARevoquerId] = useState<string | null>(null);
  const [creneauASupprimer, setCreneauASupprimer] = useState<CreneauPersonnel | null>(null);

  const [detailEvt, setDetailEvt] = useState<DetailEvenement | null>(null);
  const [presencesEvt, setPresencesEvt] = useState<Presences | null>(null);
  const [erreurDetail, setErreurDetail] = useState<string | null>(null);
  const [envoiRsvpId, setEnvoiRsvpId] = useState<string | null>(null);

  const navigation = useNavigationCalendrier('semaine');
  const tableau = useTableauDeBord();
  const fenetre = useFenetreCalendrier('semaine', navigation.ancre);
  const lecturePasses = useLecture(
    () =>
      afficherPasses
        ? lireTableauDeBord({ du: ajouterJours(jourActuel, -joursPasses), au: jourActuel })
        : Promise.resolve(null),
    [afficherPasses, jourActuel, joursPasses],
  );
  const lecturePerso = useLecture(() => listerMonAgenda(), []);
  const lectureSources = useLecture(() => listerSources(), []);
  const lectureAbonnements = useLecture(() => listerAbonnements(), []);

  const soumissionCreneau = useSoumission();
  const soumissionSource = useSoumission();
  const soumissionFlux = useSoumission();

  const dialogPersoRef = useRef<HTMLDialogElement>(null);
  const dialogGroupeRef = useRef<HTMLDialogElement>(null);
  const titreChoixGroupeId = useId();
  const titreCreneauPersoId = useId();

  const fragment = useFragment();
  const demandeCreationPerso = useMemo(
    () => new URLSearchParams(separerFragment(fragment).requete).get('creer') === '1',
    [fragment],
  );

  useEffect(() => {
    if (!demandeCreationPerso) return;
    setErreurAction(null);
    setCreationPersoOuverte(true);
    remplacerFragment('#/agenda');
  }, [demandeCreationPerso]);

  useEffect(() => {
    if (estTelephone) return;
    const dialog = dialogPersoRef.current;
    if (dialog === null) return;
    if (creationPersoOuverte && !dialog.open) dialog.showModal();
    if (!creationPersoOuverte && dialog.open) dialog.close();
  }, [creationPersoOuverte, estTelephone]);

  useEffect(() => {
    if (estTelephone) return;
    const dialog = dialogGroupeRef.current;
    if (dialog === null) return;
    if (choixGroupeEvtOuvert && !dialog.open) dialog.showModal();
    if (!choixGroupeEvtOuvert && dialog.open) dialog.close();
  }, [choixGroupeEvtOuvert, estTelephone]);

  const donneesTableau = tableau.donnees;
  const donneesFenetre = fenetre.donnees;
  const groupesConnus = donneesTableau?.groupes ?? moi.groupes;
  const couleurParGroupe = useMemo(() => couleursParGroupe(groupesConnus), [groupesConnus]);

  const creneauxPersoParId = useMemo(() => {
    const map = new Map<string, CreneauPersonnel>();
    for (const c of lecturePerso.donnees ?? []) map.set(c.id, c);
    return map;
  }, [lecturePerso.donnees]);

  const elementsAVenir = useMemo(() => {
    if (donneesTableau === null) return [];
    return nonTermines(elementsCalendrier(donneesTableau, filtre), new Date(), jourActuel);
  }, [donneesTableau, filtre, jourActuel]);

  const elementsPasses = useMemo(() => {
    if (lecturePasses.donnees === null) return [];
    return termines(elementsCalendrier(lecturePasses.donnees, filtre), new Date(), jourActuel);
  }, [lecturePasses.donnees, filtre, jourActuel]);

  const elementsSemaine = useMemo(() => {
    if (donneesFenetre === null) return [];
    return elementsCalendrier(donneesFenetre, filtre);
  }, [donneesFenetre, filtre]);

  const semaine = useMemo(() => joursDeSemaine(navigation.ancre), [navigation.ancre]);

  const parJourSemaine = useMemo(() => grouperParJour(elementsSemaine), [elementsSemaine]);
  const parJourAVenir = useMemo(() => grouperParJour(elementsAVenir), [elementsAVenir]);
  const datesAVenir = useMemo(() => Array.from(parJourAVenir.keys()).sort(), [parJourAVenir]);
  const parJourPasses = useMemo(() => grouperParJour(elementsPasses), [elementsPasses]);
  const datesPasses = useMemo(() => Array.from(parJourPasses.keys()).sort((a, b) => b.localeCompare(a)), [parJourPasses]);

  const evenementsRaccourcis = useMemo(() => {
    if (donneesTableau === null) return [];
    return nonTermines(elementsCalendrier(donneesTableau, 'groupes'), new Date(), jourActuel).slice(0, 5);
  }, [donneesTableau, jourActuel]);

  const elementsCandidatsPc = vuePc === 'semaine' ? elementsSemaine : afficherPasses ? elementsPasses : elementsAVenir;
  const elementSelectionnePc = useMemo(() => {
    if (elementsCandidatsPc.length === 0) return null;
    if (selectionPc !== null) {
      const trouve = elementsCandidatsPc.find(
        (el) => el.sorte === selectionPc.sorte && el.id === selectionPc.id,
      );
      if (trouve !== undefined) return trouve;
    }
    return elementsCandidatsPc[0] ?? null;
  }, [elementsCandidatsPc, selectionPc]);

  const groupeSelectionneId =
    elementSelectionnePc?.sorte === 'groupe' ? elementSelectionnePc.group_id : null;
  const evtSelectionneId =
    elementSelectionnePc?.sorte === 'groupe' ? elementSelectionnePc.id : null;

  useEffect(() => {
    if (estTelephone || groupeSelectionneId === null || evtSelectionneId === null) {
      setDetailEvt(null);
      setPresencesEvt(null);
      setErreurDetail(null);
      return;
    }
    let abandonne = false;
    setErreurDetail(null);
    Promise.all([
      lireEvenement(groupeSelectionneId, evtSelectionneId),
      lirePresences(groupeSelectionneId, evtSelectionneId),
    ])
      .then(([d, p]) => {
        if (!abandonne) {
          setDetailEvt(d);
          setPresencesEvt(p);
        }
      })
      .catch((err: unknown) => {
        if (!abandonne) setErreurDetail(messageDe(err));
      });
    return () => {
      abandonne = true;
    };
  }, [estTelephone, groupeSelectionneId, evtSelectionneId]);

  const toutRafraichirCalendrier = async (): Promise<void> => {
    await Promise.all([
      tableau.rafraichir(),
      fenetre.recharger(),
      lecturePerso.rafraichir(),
      ...(afficherPasses ? [lecturePasses.rafraichir()] : []),
    ]);
  };

  const naviguerSemaineMobile = (delta: -1 | 0 | 1): void => {
    if (delta === 0) {
      navigation.aujourdhui();
      setJourSelectionne(jourActuel);
      return;
    }
    const nouvelleAncre = ajouterJours(navigation.ancre, delta * 7);
    if (delta < 0) navigation.precedent();
    else navigation.suivant();
    setJourSelectionne(debutSemaine(nouvelleAncre));
  };

  const naviguerVersSemaineDate = (isoJour: string): void => {
    const cibleLundi = debutSemaine(isoJour);
    const actuelLundi = debutSemaine(navigation.ancre);
    if (cibleLundi === actuelLundi) return;
    const diffJours = Math.round(
      (Date.parse(`${cibleLundi}T00:00:00Z`) - Date.parse(`${actuelLundi}T00:00:00Z`)) / 86_400_000,
    );
    const nbSemaines = Math.round(diffJours / 7);
    if (nbSemaines < 0) {
      for (let i = 0; i < Math.abs(nbSemaines); i++) navigation.precedent();
    } else {
      for (let i = 0; i < nbSemaines; i++) navigation.suivant();
    }
  };

  const ouvrirCreationEvenement = (dateOptionnelle?: string): void => {
    if (moi.groupes.length === 0) return;
    const seul = moi.groupes.length === 1 ? moi.groupes[0] : undefined;
    if (seul !== undefined) {
      const qs = dateOptionnelle !== undefined ? `?debut=${encodeURIComponent(`${dateOptionnelle}T19:00`)}` : '';
      window.location.hash = `#/groupe/${encodeURIComponent(seul.group_id)}/evenement-nouveau${qs}`;
      return;
    }
    setChoixGroupeEvtOuvert(true);
  };

  const repondreEvenement = async (
    groupId: string,
    eventId: string,
    statut: ReponsePresence,
  ): Promise<void> => {
    if (envoiRsvpId !== null) return;
    setEnvoiRsvpId(eventId);
    setErreurAction(null);
    try {
      const maj = await repondre(groupId, eventId, {
        status: statut,
        guests_count: statut === 'no' ? 0 : (detailEvt?.ma_presence?.guests_count ?? 0),
        comment: detailEvt?.ma_presence?.comment ?? null,
      });
      setDetailEvt(maj);
      setPresencesEvt(await lirePresences(groupId, eventId));
      await Promise.all([tableau.rafraichir(), fenetre.recharger()]);
    } catch (err: unknown) {
      setErreurAction(messageDe(err));
    } finally {
      setEnvoiRsvpId(null);
    }
  };

  const soumettreCreneauPerso = (champs: {
    title: string;
    description: string | null;
    location_name: string | null;
    all_day: boolean;
    starts_at: string;
    ends_at: string | null;
    time_zone: string;
  }): void => {
    setErreurAction(null);
    soumissionCreneau
      .lancer(async () => {
        const cree = await creerCreneauPersonnel(champs);
        setCreationPersoOuverte(false);
        setSelectionPc({ sorte: 'perso', id: cree.id });
        await toutRafraichirCalendrier();
      })
      .catch((err: unknown) => setErreurAction(messageDe(err)));
  };

  const confirmerSuppressionCreneau = (): void => {
    const cible = creneauASupprimer;
    setCreneauASupprimer(null);
    if (cible === null) return;
    setErreurAction(null);
    soumissionCreneau
      .lancer(async () => {
        await supprimerCreneauPersonnel(cible.id);
        if (selectionPc?.sorte === 'perso' && selectionPc.id === cible.id) {
          setSelectionPc(null);
        }
        await toutRafraichirCalendrier();
      })
      .catch((err: unknown) => setErreurAction(messageDe(err)));
  };

  const basculerSource = (source: SourceAgenda): void => {
    setErreurIcal(null);
    setInfoIcal(null);
    setSourceOccupeeId(source.id);
    modifierSource(source.id, { disabled: source.disabled_at === null })
      .then(() => {
        setInfoIcal(source.disabled_at === null ? t('source.desactivee_faite') : t('source.reactivee'));
        lectureSources.rafraichir();
      })
      .catch((err: unknown) => setErreurIcal(messageDe(err)))
      .finally(() => setSourceOccupeeId(null));
  };

  const relancerSource = (source: SourceAgenda): void => {
    setErreurIcal(null);
    setInfoIcal(null);
    setSourceOccupeeId(source.id);
    synchroniserSource(source.id)
      .then((maj) => {
        setInfoIcal(
          maj.synchronisation.statut === 'ok'
            ? t(cleAccord('source.synchronisee', maj.synchronisation.creneaux_importes), {
                n: String(maj.synchronisation.creneaux_importes),
              })
            : t('source.synchro_echec', { raison: t(STATUTS_SOURCE[maj.synchronisation.statut]) }),
        );
        lectureSources.rafraichir();
        void toutRafraichirCalendrier();
      })
      .catch((err: unknown) => setErreurIcal(messageDe(err)))
      .finally(() => setSourceOccupeeId(null));
  };

  const confirmerSuppressionSource = (): void => {
    const cible = sourceASupprimer;
    setSourceASupprimer(null);
    if (cible === null) return;
    setErreurIcal(null);
    setInfoIcal(null);
    setSourceOccupeeId(cible.id);
    soumissionSource
      .lancer(() =>
        supprimerSource(cible.id).then(() => {
          setInfoIcal(t('source.supprimee'));
          lectureSources.rafraichir();
          void toutRafraichirCalendrier();
        }),
      )
      .catch((err: unknown) => setErreurIcal(messageDe(err)))
      .finally(() => setSourceOccupeeId(null));
  };

  const confirmerRevocationFlux = (): void => {
    const cibleId = fluxARevoquerId;
    setFluxARevoquerId(null);
    if (cibleId === null) return;
    setErreurIcal(null);
    soumissionFlux
      .lancer(() =>
        revoquerAbonnement(cibleId).then(() => {
          lectureAbonnements.rafraichir();
        }),
      )
      .catch((err: unknown) => setErreurIcal(messageDe(err)));
  };

  const sources = lectureSources.donnees ?? [];
  const abonnementsActifs = (lectureAbonnements.donnees ?? []).filter((a) => a.revoked_at === null);

  const rendreLigneAgendaMobile = (el: ElementCalendrier) => {
    const { debut, fin } = heuresElement(el);
    const couleur = el.sorte === 'perso' ? 'violet' : (couleurParGroupe.get(el.group_id) ?? 'indigo');
    const detailPerso = el.sorte === 'perso' ? creneauxPersoParId.get(el.id) : undefined;
    const estImporte = detailPerso?.calendar_source_id !== null && detailPerso?.calendar_source_id !== undefined;

    if (el.sorte === 'groupe') {
      return (
        <a
          key={`${el.sorte}-${el.id}`}
          href={lienElementCalendrier(el)}
          className={`m-agenda-item couleur-${couleur}`}
          style={{ textDecoration: 'none' }}
        >
          <span className="m-agenda-lisere" style={{ background: 'var(--c, var(--primaire))' }} aria-hidden="true" />
          <span className="m-agenda-time">
            <span className="m-agenda-time-start">{debut}</span>
            {fin !== null && <span className="m-agenda-time-end">{fin}</span>}
          </span>
          <span className="m-grow m-stack-sm" style={{ gap: '0.2rem' }}>
            <span className="fw-700 m-truncate">{el.title}</span>
            <span className="text-xs m-muted m-truncate">
              {el.location_name !== null
                ? t('commun.paire_puce', { a: el.group_name, b: el.location_name })
                : el.group_name}
            </span>
            <span className="m-row">
              <span className={classeBadgePresence(el.mon_statut, true)}>{t(cleStatutCompact(el.mon_statut))}</span>
            </span>
          </span>
        </a>
      );
    }

    return (
      <div key={`${el.sorte}-${el.id}`} className="m-agenda-item couleur-violet">
        <span className="m-agenda-lisere" style={{ background: 'var(--accent-perso)' }} aria-hidden="true" />
        <a
          href={lienElementCalendrier(el)}
          className="m-row m-grow"
          style={{ textDecoration: 'none', color: 'inherit', alignItems: 'stretch', gap: 'var(--espace-3)' }}
        >
          <span className="m-agenda-time">
            <span className="m-agenda-time-start">{debut}</span>
            {fin !== null && <span className="m-agenda-time-end">{fin}</span>}
          </span>
          <span className="m-grow m-stack-sm" style={{ gap: '0.2rem' }}>
            <span className="fw-700 m-truncate">{el.title === '' ? t('agenda_perso.sans_titre') : el.title}</span>
            <span className="m-row m-wrap">
              <span className="m-badge m-badge--perso">{t('tableau.badge_perso')}</span>
              {estImporte && <span className="m-badge">{t('agenda_perso.importe')}</span>}
            </span>
          </span>
        </a>
        {detailPerso !== undefined && !estImporte && (
          <button
            type="button"
            className="m-header-icon-btn"
            aria-label={`${t('agenda_perso.supprimer')} ${el.title}`}
            onClick={() => setCreneauASupprimer(detailPerso)}
          >
            <IconePoubelle className="icone-sm" />
          </button>
        )}
      </div>
    );
  };

  const libelleSemainePc = t('agenda.semaine_du', {
    jour: libelleJour(semaine[0] ?? navigation.ancre, { day: 'numeric', month: 'long' }),
  });

  const filtresDisponibles: ReadonlyArray<{ readonly id: FiltreCalendrier; readonly cle: CleTexte }> = [
    { id: 'tous', cle: 'agenda.filtre_tout_court' },
    { id: 'groupes', cle: 'tableau.onglet_groupes' },
    { id: 'perso', cle: 'tableau.onglet_perso' },
  ];

  const dialoguesConfirmation = (
    <>
      <DialogueConfirmation
        ouvert={sourceASupprimer !== null}
        titre={t('confirm.source.supprimer.titre', { label: sourceASupprimer?.label ?? '' })}
        consequence={t('confirm.source.supprimer.consequence')}
        reversible={false}
        libelleConfirmer={t('confirm.source.supprimer.action')}
        danger
        onConfirmer={confirmerSuppressionSource}
        onAnnuler={() => setSourceASupprimer(null)}
      />
      <DialogueConfirmation
        ouvert={fluxARevoquerId !== null}
        titre={t('confirm.flux.revoquer.titre')}
        consequence={t('confirm.flux.revoquer.consequence')}
        reversible={false}
        libelleConfirmer={t('confirm.flux.revoquer.action')}
        danger
        onConfirmer={confirmerRevocationFlux}
        onAnnuler={() => setFluxARevoquerId(null)}
      />
      <DialogueConfirmation
        ouvert={creneauASupprimer !== null}
        titre={t('confirm.agenda_perso.supprimer.titre')}
        consequence={t('confirm.agenda_perso.supprimer.consequence')}
        reversible={false}
        libelleConfirmer={t('confirm.agenda_perso.supprimer.action')}
        danger
        onConfirmer={confirmerSuppressionCreneau}
        onAnnuler={() => setCreneauASupprimer(null)}
      />
    </>
  );

  if (estTelephone) {
    const barreFiltresMobile = (
      <div className="m-row-between m-wrap">
        <div className="m-row" style={{ gap: '0.35rem' }} role="group" aria-label={t('tableau.calendrier_sources')}>
          {filtresDisponibles.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`m-pill m-pill--compact${filtre === f.id ? ' m-is-active' : ''}`}
              aria-pressed={filtre === f.id}
              onClick={() => setFiltre(f.id)}
            >
              {t(f.cle)}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="m-btn m-btn--primary m-btn--compact"
          onClick={() => {
            setErreurAction(null);
            setCreationPersoOuverte(true);
          }}
        >
          <IconePlus className="icone-sm" />
          <span>{t('tableau.badge_perso')}</span>
        </button>
      </div>
    );

    const elementsDuJourMobile = parJourSemaine.get(jourSelectionne) ?? [];

    return (
      <section className="m-stack">
        <div className="m-segmented" role="tablist" aria-label={t('agenda.vues')}>
          <button
            type="button"
            role="tab"
            aria-selected={ongletMobile === 'upcoming'}
            className={`m-seg-btn${ongletMobile === 'upcoming' ? ' m-is-active' : ''}`}
            onClick={() => setOngletMobile('upcoming')}
          >
            {t('agenda.a_venir')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={ongletMobile === 'week'}
            className={`m-seg-btn${ongletMobile === 'week' ? ' m-is-active' : ''}`}
            onClick={() => setOngletMobile('week')}
          >
            {t('agenda.vue_semaine')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={ongletMobile === 'ical'}
            className={`m-seg-btn${ongletMobile === 'ical' ? ' m-is-active' : ''}`}
            onClick={() => setOngletMobile('ical')}
          >
            {t('agenda.sources_ical_court')}
          </button>
        </div>

        <Erreur message={erreurAction} />

        {ongletMobile === 'ical' ? (
          <div className="m-stack">
            <div className="m-banner m-banner--info">
              <IconeCalendrier className="icone-sm" />
              <span>{t('source.explication')}</span>
            </div>

            {infoIcal !== null && (
              <p role="status" className="message-succes">
                {infoIcal}
              </p>
            )}
            <Erreur message={erreurIcal} />

            <div className="m-section-head">
              <h2 className="m-section-title">{t('source.titre')}</h2>
              <button
                type="button"
                className="m-btn m-btn--primary m-btn--compact"
                onClick={() => setAjoutSourceOuvert(!ajoutSourceOuvert)}
              >
                <IconePlus className="icone-sm" />
                <span>{ajoutSourceOuvert ? t('commun.annuler') : t('source.nouveau')}</span>
              </button>
            </div>

            {ajoutSourceOuvert && (
              <div className="m-carte">
                <FormulaireAjoutSourceIcal
                  estTelephone
                  onAjoutee={(msg) => {
                    setInfoIcal(msg);
                    setAjoutSourceOuvert(false);
                    lectureSources.rafraichir();
                    void toutRafraichirCalendrier();
                  }}
                  onAnnuler={() => setAjoutSourceOuvert(false)}
                />
              </div>
            )}

            <ChargementPage
              etat={lectureSources.etat}
              erreur={lectureSources.erreur}
              onReessayer={lectureSources.recharger}
            >
              {sources.length === 0 ? (
                <div className="m-empty">
                  <p className="text-xs">{t('source.aucune')}</p>
                </div>
              ) : (
                <div className="m-stack-sm">
                  {sources.map((s) => {
                    const actif = s.disabled_at === null;
                    const occupe = sourceOccupeeId === s.id;
                    return (
                      <div key={s.id} className="m-carte-soft">
                        <div className="m-row-between">
                          <div className="m-row m-grow">
                            <span
                              className="m-dot"
                              style={{
                                background: actif ? 'var(--primaire)' : 'var(--texte-doux)',
                                width: '0.7rem',
                                height: '0.7rem',
                              }}
                              aria-hidden="true"
                            />
                            <div className="m-grow" style={{ minWidth: 0 }}>
                              <div className="fw-700 m-truncate">{s.label}</div>
                              <div className="text-xxs m-muted">
                                {t('commun.paire_puce', {
                                  a: t(cleAccord('source.creneaux', s.slots_imported), { n: String(s.slots_imported) }),
                                  b:
                                    s.last_success_at === null
                                      ? t('source.jamais_synchronisee')
                                      : dateCourte(s.last_success_at),
                                })}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            className={`m-switch${actif ? ' m-is-on' : ''}`}
                            role="switch"
                            aria-checked={actif}
                            aria-label={`${actif ? t('source.desactiver') : t('source.reactiver')} ${s.label}`}
                            disabled={occupe}
                            onClick={() => basculerSource(s)}
                          >
                            <span className="m-switch-thumb" />
                          </button>
                        </div>
                        <div className="m-row-between m-wrap">
                          <span className="text-xxs m-muted m-truncate">{s.url_host}</span>
                          <div className="m-row" style={{ gap: '0.35rem' }}>
                            <button
                              type="button"
                              className="m-btn m-btn--compact"
                              disabled={occupe}
                              onClick={() => relancerSource(s)}
                            >
                              {occupe ? t('source.synchro_en_cours') : t('source.synchroniser')}
                            </button>
                            <button
                              type="button"
                              className="m-btn m-btn--compact m-btn--danger"
                              disabled={occupe}
                              onClick={() => setSourceASupprimer(s)}
                            >
                              {t('source.supprimer')}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </ChargementPage>

            <div className="m-section-head" style={{ marginTop: 'var(--espace-2)' }}>
              <h2 className="m-section-title">{t('flux.titre')}</h2>
              {!adresseFluxVisible && (
                <button
                  type="button"
                  className="m-btn m-btn--compact"
                  onClick={() => setAjoutFluxOuvert(!ajoutFluxOuvert)}
                >
                  {ajoutFluxOuvert ? t('commun.annuler') : t('flux.nouveau')}
                </button>
              )}
            </div>

            {ajoutFluxOuvert && (
              <div className="m-carte">
                <PanneauCreationAbonnement
                  groupes={moi.groupes}
                  abonnements={lectureAbonnements.donnees}
                  estTelephone
                  onCree={() => {
                    setAjoutFluxOuvert(true);
                    lectureAbonnements.rafraichir();
                  }}
                  onFerme={() => setAjoutFluxOuvert(false)}
                  onAdresse={setAdresseFluxVisible}
                />
              </div>
            )}

            <ChargementPage
              etat={lectureAbonnements.etat}
              erreur={lectureAbonnements.erreur}
              onReessayer={lectureAbonnements.recharger}
            >
              {abonnementsActifs.length === 0 ? (
                <div className="m-empty">
                  <p className="text-xs">{t('flux.aucun')}</p>
                </div>
              ) : (
                <div className="m-stack-sm">
                  {abonnementsActifs.map((a) => (
                    <div key={a.id} className="m-carte-soft">
                      <div className="m-row-between">
                        <div className="m-grow" style={{ minWidth: 0 }}>
                          <div className="fw-700 m-truncate">{a.label ?? t('flux.sans_nom')}</div>
                          <div className="text-xxs m-muted">
                            {a.group_id === null
                              ? t('flux.tous')
                              : a.group_name === null
                                ? t('flux.groupe_quitte')
                                : t('flux.groupe', { groupe: a.group_name })}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="m-btn m-btn--compact m-btn--danger"
                          onClick={() => setFluxARevoquerId(a.id)}
                        >
                          {t('flux.revoquer')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </ChargementPage>
          </div>
        ) : (
          <>
            {barreFiltresMobile}

            {ongletMobile === 'upcoming' ? (
              <>
                <div className="m-pills-row" role="group" aria-label={t('agenda.vues')}>
                  <button
                    type="button"
                    className={`m-pill${!afficherPasses ? ' m-is-active' : ''}`}
                    aria-pressed={!afficherPasses}
                    onClick={() => setAfficherPasses(false)}
                  >
                    {t('agenda.a_venir')}
                  </button>
                  <button
                    type="button"
                    className={`m-pill${afficherPasses ? ' m-is-active' : ''}`}
                    aria-pressed={afficherPasses}
                    onClick={() => setAfficherPasses(true)}
                  >
                    {t('agenda.passes')}
                  </button>
                </div>

                {afficherPasses ? (
                  <ChargementPage
                    etat={lecturePasses.etat}
                    erreur={lecturePasses.erreur}
                    onReessayer={lecturePasses.recharger}
                    squelette={<SqueletteCarte />}
                  >
                    {datesPasses.length > 0 ? (
                      <div className="m-stack">
                        {datesPasses.map((jour) => (
                          <div key={jour} className="m-day-group">
                            <div className="m-day-label">{libelleEnteteJour(jour, jourActuel)}</div>
                            {(parJourPasses.get(jour) ?? []).map(rendreLigneAgendaMobile)}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="m-empty">
                        <p>{t('agenda.aucun_passe')}</p>
                      </div>
                    )}
                    <button
                      type="button"
                      className="m-btn m-btn--secondary"
                      disabled={joursPasses >= JOURS_LISTE_MAX}
                      onClick={() => setJoursPasses((j) => Math.min(JOURS_LISTE_MAX, j + JOURS_LISTE_DEFAUT))}
                    >
                      {t('agenda.jours_precedents')}
                    </button>
                  </ChargementPage>
                ) : (
                  <ChargementPage
                    etat={tableau.etat}
                    erreur={tableau.erreur}
                    onReessayer={tableau.recharger}
                    squelette={<SqueletteCarte />}
                  >
                    {datesAVenir.length > 0 ? (
                      <div className="m-stack">
                        {datesAVenir.map((jour) => (
                          <div key={jour} className="m-day-group">
                            <div className="m-day-label">{libelleEnteteJour(jour, jourActuel)}</div>
                            {(parJourAVenir.get(jour) ?? []).map(rendreLigneAgendaMobile)}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="m-empty">
                        <p>{t('tableau.calendrier_vide')}</p>
                        {moi.groupes.length > 0 && (
                          <button
                            type="button"
                            className="m-btn m-btn--primary"
                            onClick={() => ouvrirCreationEvenement()}
                          >
                            {t('agenda.nouvel_evenement')}
                          </button>
                        )}
                      </div>
                    )}
                  </ChargementPage>
                )}
              </>
            ) : (
              <>
                <div className="m-carte" style={{ padding: 'var(--espace-3)' }}>
                  <div className="m-row-between">
                    <button
                      type="button"
                      className="m-btn m-btn--compact"
                      aria-label={t('agenda.precedent')}
                      onClick={() => naviguerSemaineMobile(-1)}
                    >
                      <IconeRetour className="icone-sm" />
                    </button>
                    <button
                      type="button"
                      className="m-btn m-btn--ghost m-btn--compact"
                      style={{ textTransform: 'capitalize', color: 'var(--texte)', fontWeight: 700 }}
                      onClick={() => naviguerSemaineMobile(0)}
                    >
                      {libelleMois(navigation.ancre)}
                    </button>
                    <button
                      type="button"
                      className="m-btn m-btn--compact"
                      aria-label={t('agenda.suivant')}
                      onClick={() => naviguerSemaineMobile(1)}
                    >
                      <IconeChevronDroit className="icone-sm" />
                    </button>
                  </div>

                  <div className="m-week-strip" role="group" aria-label={t('agenda.semaine_jours')}>
                    {semaine.map((jour) => {
                      const duJour = parJourSemaine.get(jour) ?? [];
                      const isSel = jour === jourSelectionne;
                      const isToday = jour === jourActuel;
                      return (
                        <button
                          key={jour}
                          type="button"
                          className={`m-week-day${isSel ? ' m-is-selected' : ''}${isToday ? ' m-is-today' : ''}`}
                          aria-pressed={isSel}
                          aria-current={isToday ? 'date' : undefined}
                          onClick={() => setJourSelectionne(jour)}
                        >
                          <span className="m-week-day-name">{libelleJourCourt(jour).replace('.', '')}</span>
                          <span className="m-week-day-num">{Number(jour.slice(8))}</span>
                          <span className="m-week-dots" aria-hidden="true">
                            {duJour.slice(0, 3).map((dot) => {
                              const cDot =
                                dot.sorte === 'perso' ? 'violet' : (couleurParGroupe.get(dot.group_id) ?? 'indigo');
                              return (
                                <span
                                  key={`${dot.sorte}-${dot.id}`}
                                  className={`m-week-dot couleur-${cDot}`}
                                  style={{ background: isSel ? 'var(--texte-inverse)' : 'var(--c, var(--primaire))' }}
                                />
                              );
                            })}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <ChargementPage
                  etat={fenetre.etat}
                  erreur={fenetre.erreur}
                  onReessayer={fenetre.recharger}
                  squelette={<SqueletteCarte />}
                >
                  <div className="m-day-group">
                    <div className="m-row-between">
                      <div className="m-day-label">{libelleEnteteJour(jourSelectionne, jourActuel)}</div>
                      {moi.groupes.length > 0 && (
                        <button
                          type="button"
                          className="m-link-action"
                          onClick={() => ouvrirCreationEvenement(jourSelectionne)}
                        >
                          {t('groupe.action_evenement')}
                        </button>
                      )}
                    </div>
                    {elementsDuJourMobile.length > 0 ? (
                      elementsDuJourMobile.map(rendreLigneAgendaMobile)
                    ) : (
                      <div className="m-empty">
                        <p className="text-xs">{t('agenda.rien')}</p>
                        <button
                          type="button"
                          className="m-btn m-btn--compact"
                          onClick={() => {
                            setErreurAction(null);
                            setCreationPersoOuverte(true);
                          }}
                        >
                          {t('agenda_perso.nouveau')}
                        </button>
                      </div>
                    )}
                  </div>
                </ChargementPage>
              </>
            )}
          </>
        )}

        {creationPersoOuverte && (
          <div
            className="m-sheet-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titreCreneauPersoId}
            onClick={(e) => {
              if (e.target === e.currentTarget) setCreationPersoOuverte(false);
            }}
          >
            <div className="m-sheet">
              <div className="m-sheet-handle" aria-hidden="true" />
              <div className="m-row-between">
                <h2 id={titreCreneauPersoId} className="m-section-title">
                  {t('agenda_perso.nouveau')}
                </h2>
                <button
                  type="button"
                  className="m-header-back"
                  style={{ margin: 0 }}
                  aria-label={t('creation.fermer')}
                  onClick={() => setCreationPersoOuverte(false)}
                >
                  <IconeFermer />
                </button>
              </div>
              <FormulaireCreneauPerso
                fuseauDefaut={moi.time_zone}
                dateInitiale={ongletMobile === 'week' ? jourSelectionne : jourActuel}
                estTelephone
                enCours={soumissionCreneau.enCours}
                erreur={erreurAction}
                onSoumettre={soumettreCreneauPerso}
                onAnnuler={() => setCreationPersoOuverte(false)}
              />
            </div>
          </div>
        )}

        {choixGroupeEvtOuvert && (
          <div
            className="m-sheet-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titreChoixGroupeId}
            onClick={(e) => {
              if (e.target === e.currentTarget) setChoixGroupeEvtOuvert(false);
            }}
          >
            <div className="m-sheet">
              <div className="m-sheet-handle" aria-hidden="true" />
              <div className="m-row-between">
                <h2 id={titreChoixGroupeId} className="m-section-title">
                  {t('creation.groupe_pour')}
                </h2>
                <button
                  type="button"
                  className="m-header-back"
                  style={{ margin: 0 }}
                  aria-label={t('creation.fermer')}
                  onClick={() => setChoixGroupeEvtOuvert(false)}
                >
                  <IconeFermer />
                </button>
              </div>
              <div className="m-stack-sm">
                {moi.groupes.map((g) => (
                  <a
                    key={g.group_id}
                    href={`#/groupe/${encodeURIComponent(g.group_id)}/evenement-nouveau`}
                    className="m-menu-item"
                    style={{ textDecoration: 'none' }}
                    onClick={() => setChoixGroupeEvtOuvert(false)}
                  >
                    <span>{g.name}</span>
                    <IconeChevronDroit className="icone-sm" />
                  </a>
                ))}
              </div>
            </div>
          </div>
        )}

        {dialoguesConfirmation}
      </section>
    );
  }

  // Vue PC (Desktop) : .d-agenda-layout (barre outils + .d-week-board / liste + sources iCal à gauche, .d-inspector à droite)
  const detailCreneauPersoSelectionne =
    elementSelectionnePc?.sorte === 'perso' ? creneauxPersoParId.get(elementSelectionnePc.id) : undefined;

  return (
    <section className="d-col-stack">
      <Erreur message={erreurAction} />

      <div className="d-agenda-layout">
        <div className="d-col-stack">
          <div className="d-carte" style={{ padding: 'var(--espace-3) var(--espace-4)' }}>
            <div className="d-cal-toolbar">
              <div className="d-cal-nav">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-label={t('agenda.precedent')}
                  onClick={navigation.precedent}
                >
                  <IconeRetour className="icone-sm" />
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={navigation.aujourdhui}>
                  {t('agenda.aujourdhui')}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-label={t('agenda.suivant')}
                  onClick={navigation.suivant}
                >
                  <IconeChevronDroit className="icone-sm" />
                </button>
                <strong className="calendrier-periode" style={{ marginLeft: '0.4rem' }}>
                  {libelleSemainePc}
                </strong>
              </div>

              <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                <div className="pills-row" role="group" aria-label={t('tableau.calendrier_sources')}>
                  {filtresDisponibles.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={`pill${filtre === f.id ? ' is-active' : ''}`}
                      aria-pressed={filtre === f.id}
                      onClick={() => setFiltre(f.id)}
                    >
                      {t(f.cle)}
                    </button>
                  ))}
                </div>
                <div className="segmented" role="group" aria-label={t('agenda.vues')}>
                  <button
                    type="button"
                    aria-pressed={vuePc === 'semaine'}
                    className={`seg-btn${vuePc === 'semaine' ? ' is-active' : ''}`}
                    onClick={() => setVuePc('semaine')}
                  >
                    {t('agenda.vue_semaine')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={vuePc === 'liste'}
                    className={`seg-btn${vuePc === 'liste' ? ' is-active' : ''}`}
                    onClick={() => setVuePc('liste')}
                  >
                    {t('agenda.vue_liste')}
                  </button>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setErreurAction(null);
                    setCreationPersoOuverte(true);
                  }}
                >
                  <IconeCalendrierPlus className="icone-sm" />
                  <span>{t('tableau.badge_perso')}</span>
                </button>
                {moi.groupes.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => ouvrirCreationEvenement()}
                  >
                    <IconePlus className="icone-sm" />
                    <span>{t('agenda.nouvel_evenement')}</span>
                  </button>
                )}
              </div>
            </div>

            {evenementsRaccourcis.length > 0 && (
              <div className="pills-row" style={{ marginTop: '0.25rem' }}>
                {evenementsRaccourcis.map((ev) => {
                  const cGrp = ev.sorte === 'groupe' ? (couleurParGroupe.get(ev.group_id) ?? 'indigo') : 'violet';
                  const estSel =
                    elementSelectionnePc?.sorte === ev.sorte && elementSelectionnePc.id === ev.id;
                  return (
                    <button
                      key={`${ev.sorte}-${ev.id}`}
                      type="button"
                      className={`pill couleur-${cGrp}${estSel ? ' is-active' : ''}`}
                      onClick={() => {
                        setSelectionPc({ sorte: ev.sorte, id: ev.id });
                        naviguerVersSemaineDate(jourDeDebut(ev));
                      }}
                    >
                      <span
                        className="d-group-dot"
                        style={{ width: '0.45rem', height: '0.45rem' }}
                        aria-hidden="true"
                      />
                      <span>{ev.title}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {vuePc === 'semaine' ? (
            <ChargementPage
              etat={fenetre.etat}
              erreur={fenetre.erreur}
              onReessayer={fenetre.recharger}
              squelette={<SqueletteCarte />}
            >
              <div className="d-week-board" aria-busy={fenetre.enCours}>
                <div className="d-week-header">
                  <div className="d-week-gutter-head">{t('periode.heure_debut')}</div>
                  {semaine.map((jour) => {
                    const isToday = jour === jourActuel;
                    return (
                      <div key={jour} className={`d-week-day-head${isToday ? ' is-today' : ''}`}>
                        <span className="d-week-day-name">{libelleJourCourt(jour).replace('.', '')}</span>
                        <span className="d-week-day-num">{Number(jour.slice(8))}</span>
                      </div>
                    );
                  })}
                </div>
                <div className="d-week-body">
                  <div className="d-week-hours">
                    {HEURES_GRILLE.map((h) => (
                      <div key={h} className="d-week-hour-label">
                        {`${String(h).padStart(2, '0')}:00`}
                      </div>
                    ))}
                  </div>
                  {semaine.map((jour) => {
                    const isToday = jour === jourActuel;
                    const blocs = calculerBlocsPourJour(jour, elementsSemaine, couleurParGroupe);
                    return (
                      <div key={jour} className={`d-week-col${isToday ? ' is-today' : ''}`}>
                        {blocs.map((b) => {
                          const isSel =
                            elementSelectionnePc?.sorte === b.element.sorte &&
                            elementSelectionnePc.id === b.element.id;
                          const gauchePct = (b.colonne / b.colonnes) * 100;
                          const largeurPct = 100 / b.colonnes;
                          return (
                            <button
                              key={`${b.element.sorte}-${b.element.id}`}
                              type="button"
                              className={`d-cal-block couleur-${b.couleur}${isSel ? ' is-selected' : ''}`}
                              style={{
                                top: `${b.topPx}px`,
                                height: `${b.hauteurPx}px`,
                                left: `calc(${gauchePct}% + 3px)`,
                                right: 'auto',
                                width: `calc(${largeurPct}% - 6px)`,
                              }}
                              onClick={() => setSelectionPc({ sorte: b.element.sorte, id: b.element.id })}
                            >
                              <span className="d-cal-block-time">
                                {b.element.sorte === 'perso'
                                  ? t('commun.paire_puce', { a: b.heureLibelle, b: t('tableau.badge_perso') })
                                  : b.heureLibelle}
                              </span>
                              <span className="d-cal-block-title">
                                {b.element.title === '' ? t('agenda_perso.sans_titre') : b.element.title}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
            </ChargementPage>
          ) : (
            <ChargementPage
              etat={afficherPasses ? lecturePasses.etat : tableau.etat}
              erreur={afficherPasses ? lecturePasses.erreur : tableau.erreur}
              onReessayer={afficherPasses ? lecturePasses.recharger : tableau.recharger}
              squelette={<SqueletteCarte />}
            >
              <section className="d-carte">
                <div className="d-carte-head">
                  <h2 className="d-carte-title">
                    <IconeListe className="icone-sm" />
                    <span>
                      {afficherPasses
                        ? `${t('agenda.passes')} (${elementsPasses.length})`
                        : `${t('agenda.a_venir')} (${elementsAVenir.length})`}
                    </span>
                  </h2>
                  <div className="segmented" role="group" aria-label={t('agenda.vues')}>
                    <button
                      type="button"
                      aria-pressed={!afficherPasses}
                      className={`seg-btn${!afficherPasses ? ' is-active' : ''}`}
                      onClick={() => setAfficherPasses(false)}
                    >
                      {t('agenda.a_venir')}
                    </button>
                    <button
                      type="button"
                      aria-pressed={afficherPasses}
                      className={`seg-btn${afficherPasses ? ' is-active' : ''}`}
                      onClick={() => setAfficherPasses(true)}
                    >
                      {t('agenda.passes')}
                    </button>
                  </div>
                </div>
                {(afficherPasses ? elementsPasses : elementsAVenir).length === 0 ? (
                  <div className="empty-state">
                    {t(afficherPasses ? 'agenda.aucun_passe' : 'tableau.calendrier_vide')}
                  </div>
                ) : (
                  <div className="stack-sm">
                    {(afficherPasses ? elementsPasses : elementsAVenir).map((el) => {
                      const couleur =
                        el.sorte === 'perso' ? 'violet' : (couleurParGroupe.get(el.group_id) ?? 'indigo');
                      const isSel =
                        elementSelectionnePc?.sorte === el.sorte && elementSelectionnePc.id === el.id;
                      const bordureStyle = isSel
                        ? {
                            borderColor: el.sorte === 'perso' ? 'var(--accent-perso)' : 'var(--primaire-trait)',
                            boxShadow:
                              el.sorte === 'perso'
                                ? '0 0 0 2px var(--accent-perso-clair)'
                                : '0 0 0 2px var(--primaire-clair)',
                          }
                        : undefined;
                      return (
                        <div key={`${el.sorte}-${el.id}`} className={`d-event-row couleur-${couleur}`} style={bordureStyle}>
                          <div className="d-event-row-head">
                            <button
                              type="button"
                              className="link-btn"
                              style={{
                                flex: 1,
                                display: 'block',
                                textAlign: 'left',
                                color: 'inherit',
                                textDecoration: 'none',
                              }}
                              onClick={() => setSelectionPc({ sorte: el.sorte, id: el.id })}
                            >
                              {el.sorte === 'groupe' ? (
                                <span className="flex gap-2">
                                  <span className="d-group-dot" aria-hidden="true" />
                                  <span className="text-xs fw-600 text-muted">
                                    {t('commun.paire_puce', {
                                      a: el.group_name,
                                      b: formaterDateEvenement(el.starts_at, el.all_day, el.time_zone),
                                    })}
                                  </span>
                                </span>
                              ) : (
                                <span className="badge badge-perso">{t('tableau.badge_perso')}</span>
                              )}
                              <span className="fw-700" style={{ display: 'block', marginTop: '0.2rem' }}>
                                {el.title === '' ? t('agenda_perso.sans_titre') : el.title}
                              </span>
                              <span className="text-xs text-muted" style={{ display: 'block' }}>
                                {el.sorte === 'groupe'
                                  ? (el.location_name ?? '')
                                  : formaterDateEvenement(el.starts_at, el.all_day, el.time_zone)}
                              </span>
                            </button>
                            <div className="flex gap-2">
                              {el.sorte === 'groupe' && (
                                <span className={classeBadgePresence(el.mon_statut, false)}>
                                  {t(cleStatutCompact(el.mon_statut))}
                                </span>
                              )}
                              <a
                                href={lienElementCalendrier(el)}
                                className="btn btn-primary btn-xs"
                                style={{ textDecoration: 'none' }}
                              >
                                {t('tableau.ouvrir')}
                              </a>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {afficherPasses && (
                  <div style={{ marginTop: '0.75rem' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={joursPasses >= JOURS_LISTE_MAX}
                      onClick={() => setJoursPasses((j) => Math.min(JOURS_LISTE_MAX, j + JOURS_LISTE_DEFAUT))}
                    >
                      {t('agenda.jours_precedents')}
                    </button>
                  </div>
                )}
              </section>
            </ChargementPage>
          )}

          <section className="d-carte">
            <div className="d-carte-head">
              <h2 className="d-carte-title">
                <IconeCalendrier className="icone-sm" />
                <span>{t('source.titre')}</span>
              </h2>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setAjoutSourceOuvert(!ajoutSourceOuvert)}
                >
                  {ajoutSourceOuvert ? t('commun.annuler') : t('source.nouveau')}
                </button>
                {!adresseFluxVisible && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setAjoutFluxOuvert(!ajoutFluxOuvert)}
                  >
                    {ajoutFluxOuvert ? t('commun.annuler') : t('flux.nouveau')}
                  </button>
                )}
              </div>
            </div>

            {infoIcal !== null && (
              <p role="status" className="message-succes">
                {infoIcal}
              </p>
            )}
            <Erreur message={erreurIcal} />

            {ajoutSourceOuvert && (
              <div className="list-row" style={{ display: 'block' }}>
                <FormulaireAjoutSourceIcal
                  estTelephone={false}
                  onAjoutee={(msg) => {
                    setInfoIcal(msg);
                    setAjoutSourceOuvert(false);
                    lectureSources.rafraichir();
                    void toutRafraichirCalendrier();
                  }}
                  onAnnuler={() => setAjoutSourceOuvert(false)}
                />
              </div>
            )}

            {ajoutFluxOuvert && (
              <div className="list-row" style={{ display: 'block' }}>
                <PanneauCreationAbonnement
                  groupes={moi.groupes}
                  abonnements={lectureAbonnements.donnees}
                  estTelephone={false}
                  onCree={() => {
                    setAjoutFluxOuvert(true);
                    lectureAbonnements.rafraichir();
                  }}
                  onFerme={() => setAjoutFluxOuvert(false)}
                  onAdresse={setAdresseFluxVisible}
                />
              </div>
            )}

            <div className="d-two-col-equal">
              <div className="stack-sm">
                <div className="text-xs fw-700 text-muted">{t('source.titre')}</div>
                {sources.length === 0 ? (
                  <p className="text-xs text-muted">{t('source.aucune')}</p>
                ) : (
                  sources.map((s) => {
                    const actif = s.disabled_at === null;
                    const occupe = sourceOccupeeId === s.id;
                    return (
                      <div key={s.id} className="d-ical-row">
                        <div className="flex gap-2" style={{ minWidth: 0, flex: 1 }}>
                          <span
                            className="d-group-dot"
                            style={{ background: actif ? 'var(--primaire)' : 'var(--texte-doux)' }}
                            aria-hidden="true"
                          />
                          <div style={{ minWidth: 0 }}>
                            <div className="text-sm fw-600 truncate">{s.label}</div>
                            <div className="text-xxs text-muted truncate">
                              {t('commun.paire_puce', {
                                a: s.url_host,
                                b: t(cleAccord('source.creneaux', s.slots_imported), { n: String(s.slots_imported) }),
                              })}
                            </div>
                          </div>
                        </div>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            className={`toggle-switch${actif ? ' is-on' : ''}`}
                            aria-pressed={actif}
                            aria-label={`${actif ? t('source.desactiver') : t('source.reactiver')} ${s.label}`}
                            disabled={occupe}
                            onClick={() => basculerSource(s)}
                          />
                          <button
                            type="button"
                            className="btn btn-danger btn-xs"
                            aria-label={`${t('source.supprimer')} ${s.label}`}
                            disabled={occupe}
                            onClick={() => setSourceASupprimer(s)}
                          >
                            <IconePoubelle className="icone-mini" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="stack-sm">
                <div className="text-xs fw-700 text-muted">{t('flux.titre')}</div>
                {abonnementsActifs.length === 0 ? (
                  <p className="text-xs text-muted">{t('flux.aucun')}</p>
                ) : (
                  abonnementsActifs.map((a) => (
                    <div key={a.id} className="d-ical-row">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="text-sm fw-600 truncate">{a.label ?? t('flux.sans_nom')}</div>
                        <div className="text-xxs text-muted truncate">
                          {a.group_id === null
                            ? t('flux.tous')
                            : a.group_name === null
                              ? t('flux.groupe_quitte')
                              : t('flux.groupe', { groupe: a.group_name })}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => setFluxARevoquerId(a.id)}
                      >
                        {t('flux.revoquer')}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        </div>

        <aside className="d-inspector" aria-label={t('evenement.details_titre')}>
          {elementSelectionnePc === null ? (
            <div className="empty-state">{t('tableau.calendrier_vide')}</div>
          ) : elementSelectionnePc.sorte === 'groupe' ? (
            (() => {
              const couleur = couleurParGroupe.get(elementSelectionnePc.group_id) ?? 'indigo';
              const monStatut = detailEvt?.ma_presence?.status ?? elementSelectionnePc.mon_statut;
              const nbAttendus = presencesEvt?.compteurs.attendus ?? elementSelectionnePc.nb_presents ?? 0;
              return (
                <>
                  <div className={`d-hero-event couleur-${couleur}`}>
                    <div
                      className="d-hero-banner"
                      style={{
                        minHeight: '7.5rem',
                        background:
                          'linear-gradient(135deg, var(--c, var(--primaire)) 0%, var(--accent-agenda) 55%, var(--primaire-degrade) 100%)',
                      }}
                    >
                      <div className="d-hero-top">
                        <span className="badge badge-solid">{elementSelectionnePc.group_name}</span>
                      </div>
                      <div className="d-hero-title" style={{ fontSize: '1.05rem' }}>
                        {detailEvt?.title ?? elementSelectionnePc.title}
                      </div>
                    </div>
                  </div>

                  <div className="stack-sm">
                    <div className="flex gap-2 text-xs">
                      <IconeCalendrier className="icone-sm" />
                      <strong>{formaterDateEnClair(elementSelectionnePc, jourActuel)}</strong>
                    </div>
                    {(detailEvt?.location_name ?? elementSelectionnePc.location_name) !== null && (
                      <div className="flex gap-2 text-xs">
                        <IconeLieu className="icone-sm" />
                        <span>{detailEvt?.location_name ?? elementSelectionnePc.location_name}</span>
                      </div>
                    )}
                    {detailEvt?.description !== null && detailEvt?.description !== undefined && (
                      <p className="text-xs text-muted">
                        <TexteAvecLiens texte={detailEvt.description} />
                      </p>
                    )}
                    <Erreur message={erreurDetail} />
                  </div>

                  <hr className="divider" />

                  <div className="stack-sm">
                    <div className="flex-between">
                      <span className="text-xs fw-700">{t('presence.titre')}</span>
                      <span className={classeBadgePresence(monStatut, false)}>
                        {t(cleStatutCompact(monStatut))}
                      </span>
                    </div>
                    <div className="d-rsvp-seg" role="group" aria-label={t('presence.titre')}>
                      {REPONSES.map((statut) => {
                        const actif = monStatut === statut;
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
                            disabled={envoiRsvpId === elementSelectionnePc.id}
                            aria-pressed={actif}
                            className={`d-rsvp-btn${classeEtat}`}
                            onClick={() =>
                              void repondreEvenement(
                                elementSelectionnePc.group_id,
                                elementSelectionnePc.id,
                                statut,
                              )
                            }
                          >
                            {statut === 'yes' && <IconeCoche className="icone-sm" />}
                            <span>{statut === 'no' ? t('presence.no_court') : t(`presence.${statut}`)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="list-row text-xs">
                    <span>
                      {t(cleAccord('tableau.prochain_presents', nbAttendus), { n: String(nbAttendus) })}
                    </span>
                    {presencesEvt !== null && (
                      <span className="text-muted">
                        {t('presence.n_maybe', { n: String(presencesEvt.compteurs.maybe) })}
                      </span>
                    )}
                  </div>

                  <a
                    href={lienElementCalendrier(elementSelectionnePc)}
                    className="btn btn-primary btn-block"
                    style={{ textDecoration: 'none' }}
                  >
                    {t('tableau.ouvrir_espace_evenement')}
                  </a>
                </>
              );
            })()
          ) : (
            (() => {
              const estImporte =
                detailCreneauPersoSelectionne?.calendar_source_id !== null &&
                detailCreneauPersoSelectionne?.calendar_source_id !== undefined;
              return (
                <>
                  <span className="badge badge-perso" style={{ justifySelf: 'start' }}>
                    {t('tableau.badge_perso')}
                  </span>
                  <h3 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0 }}>
                    {elementSelectionnePc.title === '' ? t('agenda_perso.sans_titre') : elementSelectionnePc.title}
                  </h3>
                  <div className="stack-sm text-sm">
                    <div>
                      <strong>{t('commun.deux_points', { libelle: t('agenda_perso.quand') })}</strong>{' '}
                      <span>{libelleDateHoraire(elementSelectionnePc)}</span>
                    </div>
                    {elementSelectionnePc.location_name !== null && (
                      <div>
                        <strong>{t('commun.deux_points', { libelle: t('agenda_perso.lieu') })}</strong>{' '}
                        <span>{elementSelectionnePc.location_name}</span>
                      </div>
                    )}
                    {detailCreneauPersoSelectionne?.description !== null &&
                      detailCreneauPersoSelectionne?.description !== undefined && (
                        <p className="text-xs text-muted">
                          <TexteAvecLiens texte={detailCreneauPersoSelectionne.description} />
                        </p>
                      )}
                  </div>
                  <div className="banner banner-info">
                    <span>
                      {estImporte ? t('agenda_perso.importe_aide') : t('agenda_perso.visibilite_aide')}
                    </span>
                  </div>
                  <a
                    href={lienElementCalendrier(elementSelectionnePc)}
                    className="btn btn-primary btn-block"
                    style={{ textDecoration: 'none' }}
                  >
                    {t('apercu.ouvrir_complet')}
                  </a>
                  {detailCreneauPersoSelectionne !== undefined && !estImporte && (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={soumissionCreneau.enCours}
                      onClick={() => setCreneauASupprimer(detailCreneauPersoSelectionne)}
                    >
                      {t('agenda_perso.supprimer')}
                    </button>
                  )}
                </>
              );
            })()
          )}
        </aside>
      </div>

      <dialog
        ref={dialogPersoRef}
        className="dialogue-confirmation"
        aria-labelledby={titreCreneauPersoId}
        onCancel={(e) => {
          e.preventDefault();
          setCreationPersoOuverte(false);
        }}
        onClick={(e) => {
          if (e.target === dialogPersoRef.current) setCreationPersoOuverte(false);
        }}
      >
        {creationPersoOuverte && (
          <div className="dialogue-corps">
            <h3 id={titreCreneauPersoId}>{t('agenda_perso.nouveau')}</h3>
            <FormulaireCreneauPerso
              fuseauDefaut={moi.time_zone}
              dateInitiale={jourActuel}
              estTelephone={false}
              enCours={soumissionCreneau.enCours}
              erreur={erreurAction}
              onSoumettre={soumettreCreneauPerso}
              onAnnuler={() => setCreationPersoOuverte(false)}
            />
          </div>
        )}
      </dialog>

      <dialog
        ref={dialogGroupeRef}
        className="dialogue-confirmation"
        aria-labelledby={titreChoixGroupeId}
        onCancel={(e) => {
          e.preventDefault();
          setChoixGroupeEvtOuvert(false);
        }}
        onClick={(e) => {
          if (e.target === dialogGroupeRef.current) setChoixGroupeEvtOuvert(false);
        }}
      >
        {choixGroupeEvtOuvert && (
          <div className="dialogue-corps">
            <h3 id={titreChoixGroupeId}>{t('creation.groupe_pour')}</h3>
            <ul className="liste-elements">
              {moi.groupes.map((g) => (
                <li key={g.group_id}>
                  <a
                    className="bouton"
                    href={`#/groupe/${encodeURIComponent(g.group_id)}/evenement-nouveau`}
                    onClick={() => setChoixGroupeEvtOuvert(false)}
                  >
                    {g.name}
                  </a>
                </li>
              ))}
            </ul>
            <div className="barre-compacte">
              <button
                type="button"
                className="bouton-secondaire"
                onClick={() => setChoixGroupeEvtOuvert(false)}
              >
                {t('creation.fermer')}
              </button>
            </div>
          </div>
        )}
      </dialog>

      {dialoguesConfirmation}
    </section>
  );
}
