import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { t } from '../i18n';
import { etatActionsCreation } from '../lib/actions-creation';
import { premierVisible } from '../lib/retour-focus';
import {
  IconeCalendrierPlus,
  IconeGroupes,
  IconeListe,
  IconeMessage,
  IconeRecu,
  IconeSondage,
} from './Icones';

function IconeFermer({ className = 'icone' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

function IconeChevronDroit({ className = 'icone' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

interface TuileCreation {
  readonly cle: string;
  readonly libelle: string;
  readonly lien: string | null;
  readonly ariaLabel?: string | undefined;
  readonly fond: string;
  readonly couleur: string;
  readonly icone: ReactNode;
}

/**
 * Feuille de choix du bouton « Créer » (bandeau du bas sur téléphone, barre latérale sur grand écran) :
 * tiroir avec grille tactile 2×3 reprenant la maquette (Événement, Dépense, Liste, Sondage, Fil de discussion,
 * Créneau perso) ainsi que « Nouveau groupe » en pied de panneau.
 * Bâtie sur `<dialog>` + `showModal()` comme `DialogueConfirmation` : piège à focus, Échap et `aria-modal` sont natifs.
 * Le focus arrive sur le premier élément actif et revient au déclencheur à la fermeture (voir `boutonsOuvrants`). Le clic sur le fond ferme.
 *
 * Cinq des six créations de la grille exigent un groupe : la cible est déterminée par `etatActionsCreation` (même règle
 * que les raccourcis du tableau de bord). Un seul groupe : il est visé d'office. Plusieurs : la feuille laisse choisir,
 * préselectionné sur le groupe de la page courante. Aucun : seuls « Créneau perso » et « Nouveau groupe » restent actifs.
 */
export function FeuilleCreation({
  ouvert,
  groupes,
  groupeInitial,
  boutonsOuvrants,
  onFermer,
  onOuvrirCreationEvenement,
}: {
  ouvert: boolean;
  groupes: ReadonlyArray<{ readonly group_id: string; readonly name: string }>;
  /** Groupe de la page courante (`''` hors d'un groupe) : présélection quand le compte en a plusieurs. */
  groupeInitial: string;
  /**
   * Déclencheurs de la feuille, celui qui l'a ouverte EN PREMIER : le focus revient au premier encore visible (Safari ne
   * focalise pas un bouton au clic, `activeElement` serait faux ; et un redimensionnement peut masquer le déclencheur d'origine).
   */
  boutonsOuvrants: ReadonlyArray<RefObject<HTMLElement | null>>;
  onFermer: () => void;
  onOuvrirCreationEvenement: (groupeCibleId?: string) => void;
}) {
  const dialogue = useRef<HTMLDialogElement>(null);
  const idTitre = useId();
  const idAide = useId();
  const [choix, setChoix] = useState(groupeInitial);

  useEffect(() => {
    const el = dialogue.current;
    if (el === null) return;
    if (ouvert && !el.open) {
      setChoix(groupes.some((g) => g.group_id === groupeInitial) ? groupeInitial : (groupes[0]?.group_id ?? ''));
      el.showModal();
      const premierActif =
        el.querySelector<HTMLElement>('select') ??
        el.querySelector<HTMLElement>('a[href]') ??
        el.querySelector<HTMLElement>('button:not([aria-disabled="true"])');
      premierActif?.focus();
    } else if (!ouvert && el.open) {
      el.close();
      const cible = premierVisible(
        boutonsOuvrants.flatMap((r) => (r.current === null ? [] : [r.current])),
        (b) => b.getClientRects().length > 0,
      );
      // Aucun déclencheur visible : le contenu principal, plutôt qu'un focus perdu sur `<body>`.
      (cible ?? document.getElementById('contenu-principal'))?.focus();
    }
  }, [ouvert, groupes, groupeInitial, boutonsOuvrants]);

  // Démontée alors qu'elle est ouverte (navigation) : on referme proprement.
  useEffect(() => {
    const el = dialogue.current;
    return () => {
      if (el?.open === true) el.close();
    };
  }, []);

  const etats = etatActionsCreation(groupes, choix);
  const [evenement, depense, liste] = etats;
  const cibleGroupe = evenement?.groupe ?? null;
  const raison = etats[0]?.raison ?? null;
  const aide = raison === 'aucun_groupe' ? t('creation.aucun_groupe') : raison === 'choisir_groupe' ? t('creation.choisir_groupe') : null;
  const baseGroupe = cibleGroupe !== null ? `#/groupe/${encodeURIComponent(cibleGroupe.group_id)}` : null;

  const tuiles: readonly TuileCreation[] = [
    {
      cle: 'depense',
      libelle: 'Dépense',
      lien: depense?.lien ?? null,
      ariaLabel:
        depense?.groupe != null
          ? t('creation.entree_groupe', { libelle: 'Dépense', groupe: depense.groupe.name })
          : undefined,
      fond: 'var(--accent-positif-clair)',
      couleur: 'var(--accent-positif-texte)',
      icone: <IconeRecu />,
    },
    {
      cle: 'liste',
      libelle: 'Liste',
      lien: liste?.lien ?? null,
      ariaLabel:
        liste?.groupe != null
          ? t('creation.entree_groupe', { libelle: 'Liste', groupe: liste.groupe.name })
          : undefined,
      fond: 'var(--primaire-clair)',
      couleur: 'var(--primaire-texte)',
      icone: <IconeListe />,
    },
    {
      cle: 'sondage',
      libelle: 'Sondage',
      lien: baseGroupe !== null ? `${baseGroupe}/sondages` : null,
      ariaLabel:
        cibleGroupe !== null
          ? t('creation.entree_groupe', { libelle: 'Sondage', groupe: cibleGroupe.name })
          : undefined,
      fond: 'var(--accent-cyan-clair)',
      couleur: 'var(--accent-cyan-texte)',
      icone: <IconeSondage />,
    },
    {
      cle: 'fil',
      libelle: 'Fil de discussion',
      lien: baseGroupe !== null ? `${baseGroupe}/fils` : null,
      ariaLabel:
        cibleGroupe !== null
          ? t('creation.entree_groupe', { libelle: 'Fil de discussion', groupe: cibleGroupe.name })
          : undefined,
      fond: 'var(--accent-photos-clair)',
      couleur: 'var(--accent-photos-texte)',
      icone: <IconeMessage />,
    },
  ];

  return (
    <dialog
      ref={dialogue}
      className="feuille-creation"
      aria-modal="true"
      aria-labelledby={idTitre}
      onCancel={(e) => {
        e.preventDefault();
        onFermer();
      }}
      onClose={() => {
        // Filet de sécurité : un navigateur peut fermer le dialogue sans `cancel` ; le parent garde sinon `ouvert` à vrai.
        if (ouvert) onFermer();
      }}
      onClick={(e) => {
        // Le fond (`::backdrop`) est la cible du clic sur le dialogue lui-même ; le contenu est dans `.feuille-creation-corps`.
        if (e.target === e.currentTarget) onFermer();
      }}
    >
      <div className="feuille-creation-corps">
        <div className="m-sheet-handle" aria-hidden="true" />
        <div className="m-row-between">
          <h2 id={idTitre} className="m-section-title">
            {t('creation.titre')}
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

        {groupes.length > 1 && (
          <label className="feuille-creation-groupe">
            <span>{t('creation.groupe_pour')}</span>
            <select value={choix} onChange={(e) => setChoix(e.target.value)}>
              <option value="">{t('creation.choisir_option')}</option>
              {groupes.map((g) => (
                <option key={g.group_id} value={g.group_id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="m-create-grid">
          <button
            type="button"
            className="m-create-tile"
            aria-label={
              cibleGroupe !== null
                ? t('creation.entree_groupe', { libelle: 'Événement', groupe: cibleGroupe.name })
                : undefined
            }
            onClick={() => {
              onFermer();
              onOuvrirCreationEvenement(cibleGroupe?.group_id ?? (groupeInitial !== '' ? groupeInitial : undefined));
            }}
          >
            <span
              className="m-hub-icon"
              style={{ background: 'var(--accent-agenda-clair)', color: 'var(--accent-agenda-texte)' }}
              aria-hidden="true"
            >
              <IconeCalendrierPlus />
            </span>
            <span className="fw-700 text-xs">{t('creation.evenement')}</span>
          </button>
          {tuiles.map((tuile) =>
            tuile.lien !== null ? (
              <a
                key={tuile.cle}
                href={tuile.lien}
                className="m-create-tile"
                style={{ textDecoration: 'none' }}
                aria-label={tuile.ariaLabel}
                onClick={onFermer}
              >
                <span className="m-hub-icon" style={{ background: tuile.fond, color: tuile.couleur }} aria-hidden="true">
                  {tuile.icone}
                </span>
                <span className="fw-700 text-xs">{tuile.libelle}</span>
              </a>
            ) : (
              <button
                key={tuile.cle}
                type="button"
                className="m-create-tile"
                style={{ opacity: 0.55, cursor: 'not-allowed' }}
                aria-disabled="true"
                aria-describedby={idAide}
              >
                <span className="m-hub-icon" style={{ background: tuile.fond, color: tuile.couleur }} aria-hidden="true">
                  {tuile.icone}
                </span>
                <span className="fw-700 text-xs">{tuile.libelle}</span>
              </button>
            ),
          )}
        </div>

        <a href="#/nouveau" className="m-menu-item" style={{ textDecoration: 'none' }} onClick={onFermer}>
          <span className="m-row">
            <IconeGroupes />
            <span>{t('creation.groupe')}</span>
          </span>
          <IconeChevronDroit />
        </a>

        {aide !== null && (
          <p id={idAide} className="discret">
            {aide}
          </p>
        )}
      </div>
    </dialog>
  );
}
