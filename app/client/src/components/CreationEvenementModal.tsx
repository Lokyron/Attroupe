import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { verifierConflitsAgenda, type ConflitHoraire } from '../api/agenda';
import { creerCreneauPersonnel } from '../api/agenda-personnel';
import { creerEvenement } from '../api/evenements';
import { aujourdhui, instantDepuisHeureLocale } from '../agenda/dates';
import { libelleJour, libellePlageCourte } from '../agenda/format';
import { useSoumission } from '../hooks/useSoumission';
import { t } from '../i18n';
import { cleAccord } from '../lib/pluriel';
import { CalendrierMensuelSelecteur } from './CalendrierMensuelSelecteur';
import { ChampFuseau } from './ChampFuseau';
import { Erreur, messageDe } from './Erreur';

export interface ResultatCreationEvenement {
  readonly sorte: 'personal' | 'group';
  readonly id: string;
  readonly groupId?: string;
}

export interface CreationEvenementModalProps {
  readonly ouvert: boolean;
  readonly groupes: ReadonlyArray<{ readonly group_id: string; readonly name: string }>;
  readonly groupeInitial?: string | undefined;
  readonly dateInitiale?: string | undefined;
  readonly heureInitiale?: string | undefined;
  readonly finInitiale?: string | undefined;
  readonly journeeInitiale?: boolean | undefined;
  readonly fuseauDefaut: string;
  readonly estTelephone: boolean;
  readonly onFermer: () => void;
  readonly onCree: (resultat: ResultatCreationEvenement) => void;
}

function IconeFermer({ className = 'icone' }: { readonly className?: string }) {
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

const vide = (valeur: string): string | null => (valeur.trim() === '' ? null : valeur.trim());

/**
 * Feuille du bas (téléphone) ou modale (PC) unifiée pour créer un événement personnel ou de groupe,
 * avec sélecteur de date mensuel et détection non bloquante des conflits d'horaire.
 */
export function CreationEvenementModal({
  ouvert,
  groupes,
  groupeInitial,
  dateInitiale,
  heureInitiale,
  finInitiale,
  journeeInitiale,
  fuseauDefaut,
  estTelephone,
  onFermer,
  onCree,
}: CreationEvenementModalProps) {
  const dialogueRef = useRef<HTMLDialogElement>(null);
  const titreInputRef = useRef<HTMLInputElement>(null);
  const ouvrantRef = useRef<Element | null>(null);
  const idTitre = useId();

  const [portee, setPortee] = useState<'personal' | 'group'>('personal');
  const [groupeId, setGroupeId] = useState<string>('');
  const [titre, setTitre] = useState('');
  const [journee, setJournee] = useState(false);
  const [dateDebut, setDateDebut] = useState(() => aujourdhui());
  const [heureDebut, setHeureDebut] = useState('19:00');
  const [dateFin, setDateFin] = useState('');
  const [heureFin, setHeureFin] = useState('');
  const [lieu, setLieu] = useState('');
  const [fuseau, setFuseau] = useState(fuseauDefaut);
  const [description, setDescription] = useState('');
  const [adresse, setAdresse] = useState('');
  const [arrivee, setArrivee] = useState('');
  const [capacite, setCapacite] = useState('');

  const [conflits, setConflits] = useState<ConflitHoraire[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const { enCours, lancer } = useSoumission();

  // Réinitialisation à l'ouverture avec les valeurs initiales fournies.
  useEffect(() => {
    if (!ouvert) return;
    const groupeValide =
      groupeInitial !== undefined && groupeInitial !== '' && groupes.some((g) => g.group_id === groupeInitial);
    setPortee(groupeValide ? 'group' : 'personal');
    setGroupeId(groupeValide ? groupeInitial : (groupes[0]?.group_id ?? ''));
    setTitre('');
    setJournee(journeeInitiale ?? false);
    setDateDebut(dateInitiale !== undefined && dateInitiale !== '' ? dateInitiale : aujourdhui());
    setHeureDebut(heureInitiale !== undefined && heureInitiale !== '' ? heureInitiale : '19:00');
    setDateFin(finInitiale !== undefined && finInitiale.length >= 10 ? finInitiale.slice(0, 10) : '');
    setHeureFin(finInitiale !== undefined && finInitiale.length >= 16 ? finInitiale.slice(11, 16) : '');
    setLieu('');
    setFuseau(fuseauDefaut);
    setDescription('');
    setAdresse('');
    setArrivee('');
    setCapacite('');
    setConflits([]);
    setErreur(null);
  }, [ouvert, groupeInitial, dateInitiale, heureInitiale, finInitiale, journeeInitiale, fuseauDefaut, groupes]);

  // Gestion de l'ouverture/fermeture du <dialog> sur PC et du focus sur les deux plateformes.
  useEffect(() => {
    if (estTelephone) {
      if (ouvert) {
        ouvrantRef.current = document.activeElement;
        const tId = window.setTimeout(() => titreInputRef.current?.focus(), 0);
        return () => window.clearTimeout(tId);
      }
      if (ouvrantRef.current instanceof HTMLElement && ouvrantRef.current.isConnected) {
        ouvrantRef.current.focus();
      }
      ouvrantRef.current = null;
      return undefined;
    }

    const el = dialogueRef.current;
    if (el === null) return undefined;
    if (ouvert && !el.open) {
      ouvrantRef.current = document.activeElement;
      el.showModal();
      titreInputRef.current?.focus();
    } else if (!ouvert && el.open) {
      el.close();
      if (ouvrantRef.current instanceof HTMLElement && ouvrantRef.current.isConnected) {
        ouvrantRef.current.focus();
      }
      ouvrantRef.current = null;
    }
    return undefined;
  }, [ouvert, estTelephone]);

  // Fermeture par Échap sur téléphone (la feuille utilise une div .m-sheet-backdrop).
  useEffect(() => {
    if (!ouvert || !estTelephone) return;
    const surTouche = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onFermer();
    };
    window.addEventListener('keydown', surTouche);
    return () => window.removeEventListener('keydown', surTouche);
  }, [ouvert, estTelephone, onFermer]);

  // Calcul de l'intervalle pour la détection de conflits et la soumission.
  const intervalle = useMemo((): { starts_at: string; ends_at: string | null } | null => {
    const fuseauNet = fuseau.trim();
    if (dateDebut === '' || fuseauNet === '') return null;
    try {
      if (journee) {
        const fin = dateFin !== '' ? dateFin : null;
        if (fin !== null && fin < dateDebut) return null;
        return { starts_at: dateDebut, ends_at: fin };
      }
      if (heureDebut === '') return null;
      const startsAt = instantDepuisHeureLocale(`${dateDebut}T${heureDebut}`, fuseauNet);
      let endsAt: string | null = null;
      if (heureFin !== '') {
        const dFin = dateFin !== '' ? dateFin : dateDebut;
        endsAt = instantDepuisHeureLocale(`${dFin}T${heureFin}`, fuseauNet);
      } else if (dateFin !== '' && dateFin > dateDebut) {
        endsAt = instantDepuisHeureLocale(`${dateFin}T${heureDebut}`, fuseauNet);
      }
      if (endsAt !== null && endsAt < startsAt) return null;
      return { starts_at: startsAt, ends_at: endsAt };
    } catch {
      return null;
    }
  }, [dateDebut, heureDebut, dateFin, heureFin, journee, fuseau]);

  // Vérification des conflits d'horaire avec un debounce de 300 ms.
  useEffect(() => {
    if (!ouvert || intervalle === null) {
      setConflits([]);
      return;
    }
    let annule = false;
    const timer = window.setTimeout(() => {
      verifierConflitsAgenda({
        starts_at: intervalle.starts_at,
        ...(intervalle.ends_at !== null ? { ends_at: intervalle.ends_at } : {}),
        all_day: journee,
      })
        .then((liste) => {
          if (!annule) setConflits(liste);
        })
        .catch(() => {
          if (!annule) setConflits([]);
        });
    }, 300);

    return () => {
      annule = true;
      window.clearTimeout(timer);
    };
  }, [ouvert, intervalle, journee]);

  const soumettre = (e: FormEvent): void => {
    e.preventDefault();
    setErreur(null);

    const titreNet = titre.trim();
    if (titreNet === '') return;

    const fuseauNet = fuseau.trim();
    let startsAt: string;
    let endsAt: string | null = null;
    try {
      if (journee) {
        startsAt = dateDebut;
        if (dateFin !== '') endsAt = dateFin;
      } else {
        startsAt = instantDepuisHeureLocale(`${dateDebut}T${heureDebut}`, fuseauNet);
        if (heureFin !== '') {
          const dFin = dateFin !== '' ? dateFin : dateDebut;
          endsAt = instantDepuisHeureLocale(`${dFin}T${heureFin}`, fuseauNet);
        } else if (dateFin !== '' && dateFin > dateDebut) {
          endsAt = instantDepuisHeureLocale(`${dateFin}T${heureDebut}`, fuseauNet);
        }
      }
    } catch {
      setErreur(t('evenement_form.fuseau_invalide'));
      return;
    }

    if (endsAt !== null && endsAt < startsAt) {
      setErreur(t('evenement_form.fin_avant_debut'));
      return;
    }

    if (portee === 'group') {
      if (groupeId === '') return;
      const cap = capacite.trim() === '' ? null : Number(capacite);
      lancer(async () => {
        const cree = await creerEvenement(groupeId, {
          title: titreNet,
          description: vide(description),
          location_name: vide(lieu),
          location_address: vide(adresse),
          all_day: journee,
          starts_at: startsAt,
          ends_at: endsAt,
          time_zone: fuseauNet,
          arrival_note: vide(arrivee),
          capacity: cap,
        });
        onCree({ sorte: 'group', id: cree.id, groupId: groupeId });
      }).catch((err: unknown) => setErreur(messageDe(err)));
      return;
    }

    lancer(async () => {
      const cree = await creerCreneauPersonnel({
        title: titreNet,
        description: vide(description),
        location_name: vide(lieu),
        all_day: journee,
        starts_at: startsAt,
        ends_at: endsAt,
        time_zone: fuseauNet,
      });
      onCree({ sorte: 'personal', id: cree.id });
    }).catch((err: unknown) => setErreur(messageDe(err)));
  };

  const formContenu = (
    <form onSubmit={soumettre} className={estTelephone ? 'm-stack' : 'form-stack'}>
      {groupes.length > 0 && (
        <div
          className={estTelephone ? 'm-segmented' : 'creation-portee'}
          role="group"
          aria-label={t('creation_evenement.portee_label')}
        >
          <button
            type="button"
            className={`${estTelephone ? 'm-seg-btn' : 'creation-portee-btn'}${portee === 'personal' ? (estTelephone ? ' m-is-active' : ' is-active') : ''}`}
            aria-pressed={portee === 'personal'}
            onClick={() => setPortee('personal')}
          >
            {t('creation_evenement.portee_personnel')}
          </button>
          <button
            type="button"
            className={`${estTelephone ? 'm-seg-btn' : 'creation-portee-btn'}${portee === 'group' ? (estTelephone ? ' m-is-active' : ' is-active') : ''}`}
            aria-pressed={portee === 'group'}
            onClick={() => setPortee('group')}
          >
            {t('creation_evenement.portee_groupe')}
          </button>
        </div>
      )}

      {portee === 'group' && groupes.length > 0 && (
        <label className="form-field">
          <span className="form-label">{t('creation_evenement.groupe_label')}</span>
          <select value={groupeId} onChange={(e) => setGroupeId(e.target.value)} required>
            {groupes.map((g) => (
              <option key={g.group_id} value={g.group_id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="form-field">
        <span className="form-label">{t('evenement_form.titre')}</span>
        <input
          ref={titreInputRef}
          type="text"
          value={titre}
          maxLength={140}
          onChange={(e) => setTitre(e.target.value)}
          required
        />
      </label>

      <div className="creation-date-bloc">
        <div className="creation-date-entete">
          <span className="form-label">
            {dateFin !== '' && dateFin > dateDebut ? t('creation_evenement.date_debut') : t('creation_evenement.date_label')}
          </span>
          <span className="creation-date-valeur">
            {dateFin !== '' && dateFin > dateDebut
              ? t('agenda.du_au', { du: libelleJour(dateDebut), au: libelleJour(dateFin) })
              : libelleJour(dateDebut)}
          </span>
        </div>
        <CalendrierMensuelSelecteur
          valeur={dateDebut}
          dateFin={dateFin}
          onChange={(nouvelleDate) => {
            setDateDebut(nouvelleDate);
            if (dateFin !== '' && dateFin < nouvelleDate) setDateFin(nouvelleDate);
          }}
          ariaLabel={t('creation_evenement.date_label')}
        />
      </div>

      <label className="checkbox-line">
        <input
          type="checkbox"
          checked={journee}
          onChange={(e) => setJournee(e.target.checked)}
        />
        <span>{t('evenement_form.journee_entiere')}</span>
      </label>

      {!journee ? (
        <>
          <div className="grille-champs-2">
            <label className="form-field">
              <span className="form-label">{t('creation_evenement.heure_debut')}</span>
              <input
                type="time"
                value={heureDebut}
                onChange={(e) => setHeureDebut(e.target.value)}
                required
              />
            </label>
            <label className="form-field">
              <span className="form-label">{t('creation_evenement.heure_fin')}</span>
              <input
                type="time"
                value={heureFin}
                onChange={(e) => setHeureFin(e.target.value)}
              />
            </label>
          </div>
          <label className="form-field">
            <span className="form-label">{t('creation_evenement.date_fin')}</span>
            <input
              type="date"
              value={dateFin}
              min={dateDebut}
              onChange={(e) => setDateFin(e.target.value)}
            />
          </label>
        </>
      ) : (
        <label className="form-field">
          <span className="form-label">{t('creation_evenement.date_fin')}</span>
          <input
            type="date"
            value={dateFin}
            min={dateDebut}
            onChange={(e) => setDateFin(e.target.value)}
          />
        </label>
      )}

      {conflits.length > 0 && (
        <div className="creation-conflits-alerte" role="status">
          <p className="creation-conflits-titre">
            {t(cleAccord('creation_evenement.conflits_titre', conflits.length), { n: String(conflits.length) })}
          </p>
          <ul className="creation-conflits-liste">
            {conflits.map((c) => {
              const horaire = libellePlageCourte(c);
              const source = c.kind === 'group' && c.group_name !== null ? c.group_name : t('tableau.badge_perso');
              return (
                <li key={`${c.kind}-${c.id}`}>
                  {t('creation_evenement.conflit_ligne', { titre: c.title, horaire, source })}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <label className="form-field">
        <span className="form-label">{t('evenement_form.lieu')}</span>
        <input
          type="text"
          value={lieu}
          maxLength={140}
          onChange={(e) => setLieu(e.target.value)}
        />
      </label>

      <details className="creation-details">
        <summary className="creation-details-resume">{t('creation_evenement.details_optionnels')}</summary>
        <div className={estTelephone ? 'm-stack' : 'form-stack'} style={{ marginTop: 'var(--espace-3)' }}>
          <label className="form-field">
            <span className="form-label">{t('evenement_form.description')}</span>
            <textarea
              value={description}
              maxLength={5000}
              rows={3}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <label className="form-field">
            <span className="form-label">{t('evenement_form.fuseau')}</span>
            <ChampFuseau value={fuseau} onChange={setFuseau} />
          </label>
          {portee === 'group' && (
            <>
              <label className="form-field">
                <span className="form-label">{t('evenement_form.adresse')}</span>
                <input
                  type="text"
                  value={adresse}
                  maxLength={300}
                  onChange={(e) => setAdresse(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span className="form-label">{t('evenement_form.arrivee')}</span>
                <input
                  type="text"
                  value={arrivee}
                  maxLength={500}
                  onChange={(e) => setArrivee(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span className="form-label">{t('evenement_form.capacite')}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={capacite}
                  onChange={(e) => setCapacite(e.target.value)}
                />
              </label>
            </>
          )}
        </div>
      </details>

      <Erreur message={erreur} />

      <div className={estTelephone ? 'm-row-between' : 'dialogue-actions'}>
        <button
          type="button"
          className={estTelephone ? 'm-btn m-btn--secondary' : 'btn btn-secondary'}
          onClick={onFermer}
          disabled={enCours}
        >
          {t('commun.annuler')}
        </button>
        <button
          type="submit"
          className={
            conflits.length > 0
              ? estTelephone
                ? 'm-btn creation-btn-conflit'
                : 'btn creation-btn-conflit'
              : estTelephone
                ? 'm-btn m-btn--primary'
                : 'btn btn-primary'
          }
          disabled={enCours}
        >
          {enCours
            ? t('creation_evenement.creation_en_cours')
            : conflits.length > 0
              ? t('creation_evenement.creer_malgre_conflit')
              : t('creation_evenement.creer')}
        </button>
      </div>
    </form>
  );

  if (estTelephone) {
    if (!ouvert) return null;
    return (
      <div
        className="m-sheet-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitre}
        onClick={(e) => {
          if (e.target === e.currentTarget) onFermer();
        }}
      >
        <div className="m-sheet m-sheet--creation">
          <div className="m-sheet-handle" aria-hidden="true" />
          <div className="m-row-between">
            <h2 id={idTitre} className="m-section-title">
              {t('creation_evenement.titre')}
            </h2>
            <button
              type="button"
              className="m-header-back"
              style={{ margin: 0 }}
              aria-label={t('creation.fermer')}
              onClick={onFermer}
            >
              <IconeFermer />
            </button>
          </div>
          {formContenu}
        </div>
      </div>
    );
  }

  return (
    <dialog
      ref={dialogueRef}
      className="dialogue-confirmation dialogue-creation-evenement"
      aria-labelledby={idTitre}
      onCancel={(e) => {
        e.preventDefault();
        onFermer();
      }}
      onClose={() => {
        if (ouvert) onFermer();
      }}
      onClick={(e) => {
        if (e.target === dialogueRef.current) onFermer();
      }}
    >
      {ouvert && (
        <div className="dialogue-corps">
          <div className="flex-between" style={{ marginBottom: 'var(--espace-3)' }}>
            <h2 id={idTitre} style={{ margin: 0 }}>
              {t('creation_evenement.titre')}
            </h2>
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              aria-label={t('creation.fermer')}
              onClick={onFermer}
            >
              <IconeFermer />
            </button>
          </div>
          {formContenu}
        </div>
      )}
    </dialog>
  );
}
