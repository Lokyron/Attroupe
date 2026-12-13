import { useState, type FormEvent } from 'react';
import { instantDepuisHeureLocale } from '../agenda/dates';
import { useRechargement } from '../api/rechargement';
import {
  creerSondage,
  listerSondages,
  type DetailSondage,
  type NouvelleOptionSondage,
  type ResumeSondage,
  type StatutSondage,
  type TypeSondage,
} from '../api/sondages';
import { useGroupe, useTempsReelGroupe } from '../components/FournisseurGroupe';
import { ChargementPage } from '../components/ChargementPage';
import { ChampFuseau } from '../components/ChampFuseau';
import { ChampsPeriode } from '../components/ChampsPeriode';
import { EnteteGroupe } from '../components/EnteteGroupe';
import { Erreur, messageDe } from '../components/Erreur';
import { GrilleCartes } from '../components/GrilleCartes';
import { IconePoubelle, IconeSondage } from '../components/Icones';
import { premiereErreur } from '../hooks/etatsLecture';
import { useLecture } from '../hooks/useLecture';
import { useModeInterface } from '../hooks/useModeInterface';
import { useSoumission } from '../hooks/useSoumission';
import { t, type CleTexte } from '../i18n';
import { lienSondage } from '../lib/liens';
import { cleAccord } from '../lib/pluriel';
import { ContenuSondage } from './Sondage';

interface CreneauSaisi {
  readonly cle: number;
  readonly all_day: boolean;
  readonly starts_at: string;
  readonly ends_at: string;
}

interface OptionLibreSaisie {
  readonly cle: number;
  readonly label: string;
}

const CLE_STATUT: Readonly<Record<StatutSondage, CleTexte>> = {
  open: 'sondages.statut_open',
  closed: 'sondages.statut_closed',
  converted: 'sondages.statut_converted',
  cancelled: 'sondages.statut_cancelled',
};

const CLE_TYPE: Readonly<Record<TypeSondage, CleTexte>> = {
  date: 'sondages.type_date',
  choice: 'sondages.type_choice',
};

function classeStatutSondagePc(statut: ResumeSondage['status']): string {
  if (statut === 'open') return 'badge badge-positif';
  if (statut === 'converted') return 'badge badge-primary';
  if (statut === 'cancelled') return 'badge badge-negatif';
  return 'badge';
}

function classeStatutSondageMobile(statut: ResumeSondage['status']): string {
  if (statut === 'open') return 'm-badge m-badge--positif';
  if (statut === 'converted') return 'm-badge m-badge--primary';
  if (statut === 'cancelled') return 'm-badge m-badge--negatif';
  return 'm-badge';
}

function versResumeSondage(detail: DetailSondage): ResumeSondage {
  return {
    id: detail.id,
    title: detail.title,
    description: detail.description,
    kind: detail.kind,
    allow_member_options: detail.allow_member_options,
    peut_gerer: detail.peut_gerer,
    status: detail.status,
    closes_at: detail.closes_at,
    resulting_event_id: detail.resulting_event_id,
    created_by_membership_id: detail.created_by_membership_id,
    created_at: detail.created_at,
    updated_at: detail.updated_at,
    auteur: detail.auteur,
    options_count: detail.options.length,
  };
}

/** Liste des sondages (dates ou choix libres) du groupe. Sur PC : Maître-Détail ; sur téléphone : cartes tactiles. */
export function Sondages({ groupId }: { groupId: string }) {
  const mode = useModeInterface();
  const estTelephone = mode === 'telephone';
  // Lecture initiale (trois états) ; `sondages` en est la copie locale, rafraîchie par le temps réel sans repasser par le squelette.
  const lecture = useLecture(() => listerSondages(groupId), [groupId]);
  const [source, setSource] = useState(lecture.donnees);
  const [sondages, setSondages] = useState<ResumeSondage[] | null>(lecture.donnees);
  if (source !== lecture.donnees) {
    setSource(lecture.donnees);
    setSondages(lecture.donnees);
  }
  const [sondageSelectionneId, setSondageSelectionneId] = useState<string | null>(null);
  const { enCours, lancer } = useSoumission();
  const [formulaireOuvert, setFormulaireOuvert] = useState(false);
  const { groupe, erreur: erreurGroupe } = useGroupe();
  // Saisie de l'utilisateur, tant qu'il n'en a pas fait : le fuseau du groupe (contexte).
  const [fuseauSaisi, setFuseauSaisi] = useState<string | null>(null);
  const fuseau = fuseauSaisi ?? groupe?.time_zone ?? 'Europe/Paris';
  const [typeSondage, setTypeSondage] = useState<TypeSondage>('date');
  const [titre, setTitre] = useState('');
  const [description, setDescription] = useState('');
  const [cloture, setCloture] = useState('');
  const [autoriserPropositionsMembres, setAutoriserPropositionsMembres] = useState(true);
  const [prochaineCle, setProchaineCle] = useState(3);
  const [creneaux, setCreneaux] = useState<CreneauSaisi[]>([{ cle: 1, all_day: false, starts_at: '', ends_at: '' }]);
  const [optionsLibres, setOptionsLibres] = useState<OptionLibreSaisie[]>([
    { cle: 1, label: '' },
    { cle: 2, label: '' },
  ]);
  const [erreur, setErreur] = useState<string | null>(null);

  const { recharger, planifier } = useRechargement(
    () => listerSondages(groupId),
    setSondages,
    (err) => setErreur(messageDe(err)),
  );

  useTempsReelGroupe({
    onOuvert: recharger,
    onEvenement: (e) => {
      if (e.ressource === 'sondage') planifier();
    },
  });

  const modifierCreneau = (cle: number, partiel: Partial<CreneauSaisi>): void => {
    setCreneaux((actuels) => actuels.map((c) => (c.cle === cle ? { ...c, ...partiel } : c)));
  };

  const ajouterLigneCreneau = (): void => {
    setCreneaux((actuels) => [...actuels, { cle: prochaineCle, all_day: false, starts_at: '', ends_at: '' }]);
    setProchaineCle((n) => n + 1);
  };

  const retirerLigneCreneau = (cle: number): void => {
    setCreneaux((actuels) => (actuels.length <= 1 ? actuels : actuels.filter((c) => c.cle !== cle)));
  };

  const modifierOptionLibre = (cle: number, label: string): void => {
    setOptionsLibres((actuelles) => actuelles.map((o) => (o.cle === cle ? { ...o, label } : o)));
  };

  const ajouterLigneOptionLibre = (): void => {
    setOptionsLibres((actuelles) => [...actuelles, { cle: prochaineCle, label: '' }]);
    setProchaineCle((n) => n + 1);
  };

  const retirerLigneOptionLibre = (cle: number): void => {
    setOptionsLibres((actuelles) => (actuelles.length <= 1 ? actuelles : actuelles.filter((o) => o.cle !== cle)));
  };

  const soumettre = (e: FormEvent): void => {
    e.preventDefault();
    setErreur(null);
    const fuseauNet = fuseau.trim();
    let options: NouvelleOptionSondage[];
    let closesAt: string | null = null;
    try {
      options =
        typeSondage === 'choice'
          ? optionsLibres.map((o) => ({ label: o.label.trim() }))
          : creneaux.map((c) => ({
              all_day: c.all_day,
              starts_at: c.all_day ? c.starts_at : instantDepuisHeureLocale(c.starts_at, fuseauNet),
              ends_at: c.ends_at === '' ? null : c.all_day ? c.ends_at : instantDepuisHeureLocale(c.ends_at, fuseauNet),
            }));
      if (cloture !== '') closesAt = instantDepuisHeureLocale(cloture, fuseauNet);
    } catch {
      setErreur(t('evenement_form.fuseau_invalide'));
      return;
    }
    lancer(() =>
      creerSondage(groupId, {
        title: titre.trim(),
        description: description.trim() === '' ? null : description.trim(),
        closes_at: closesAt,
        kind: typeSondage,
        allow_member_options: autoriserPropositionsMembres,
        options,
      }).then((cree) => {
        if (mode === 'pc') {
          const resume = versResumeSondage(cree);
          setTitre('');
          setDescription('');
          setCloture('');
          setCreneaux([{ cle: 1, all_day: false, starts_at: '', ends_at: '' }]);
          setOptionsLibres([
            { cle: 1, label: '' },
            { cle: 2, label: '' },
          ]);
          setProchaineCle(3);
          setFormulaireOuvert(false);
          setSondages((courants) => (courants === null ? [resume] : [resume, ...courants.filter((x) => x.id !== resume.id)]));
          setSondageSelectionneId(cree.id);
          return;
        }
        window.location.hash = lienSondage(groupId, cree.id);
      }),
    ).catch((err: unknown) => setErreur(messageDe(err)));
  };

  const surSondageChange = (detail: DetailSondage): void => {
    const resume = versResumeSondage(detail);
    setSondages((courants) => {
      if (courants === null) return null;
      const existant = courants.find((x) => x.id === resume.id);
      if (
        existant !== undefined &&
        existant.title === resume.title &&
        existant.status === resume.status &&
        existant.options_count === resume.options_count &&
        existant.resulting_event_id === resume.resulting_event_id
      ) {
        return courants;
      }
      return courants.map((x) => (x.id === resume.id ? resume : x));
    });
  };

  const listeSondages = sondages ?? [];
  const sondageSelectionne = listeSondages.find((s) => s.id === sondageSelectionneId) ?? listeSondages[0] ?? null;

  const optionsInvalides =
    typeSondage === 'choice'
      ? optionsLibres.some((o) => o.label.trim() === '')
      : creneaux.some((c) => c.starts_at === '');

  return (
    <section className={estTelephone ? 'm-stack' : 'd-col-stack'}>
      <EnteteGroupe
        ongletActif="sondages"
        titre={t('sondages.titre')}
        actions={
          <button
            type="button"
            className={
              estTelephone
                ? formulaireOuvert
                  ? 'm-btn m-btn--sm'
                  : 'm-btn m-btn--primary m-btn--sm'
                : formulaireOuvert
                  ? 'btn btn-secondary btn-sm'
                  : 'btn btn-primary btn-sm'
            }
            onClick={() => setFormulaireOuvert(!formulaireOuvert)}
          >
            {t(formulaireOuvert ? 'sondages.fermer_formulaire' : 'sondages.nouveau_bouton')}
          </button>
        }
      />

      <Erreur message={premiereErreur(erreur, erreurGroupe)} />

      {formulaireOuvert && (
        <div className={estTelephone ? 'm-carte' : 'd-carte'}>
          <div className={estTelephone ? 'm-section-head' : 'd-carte-head'}>
            <h3 className={estTelephone ? 'm-section-title' : 'd-carte-title'}>{t('sondages.nouveau')}</h3>
          </div>
          <form className="formulaire" onSubmit={soumettre}>
            <fieldset className="champ-participants">
              <legend>{t('sondages.champ_type')}</legend>
              <label className="ligne-case">
                <input
                  type="radio"
                  name="type-sondage"
                  value="date"
                  checked={typeSondage === 'date'}
                  onChange={() => setTypeSondage('date')}
                />
                <span>{t('sondages.type_date_detail')}</span>
              </label>
              <label className="ligne-case">
                <input
                  type="radio"
                  name="type-sondage"
                  value="choice"
                  checked={typeSondage === 'choice'}
                  onChange={() => setTypeSondage('choice')}
                />
                <span>{t('sondages.type_choice_detail')}</span>
              </label>
            </fieldset>

            <label>
              {t('sondages.champ_titre')}
              <input type="text" value={titre} maxLength={140} onChange={(e) => setTitre(e.target.value)} required />
            </label>
            <label>
              {t('sondages.champ_description')}
              <textarea value={description} maxLength={5000} rows={3} onChange={(e) => setDescription(e.target.value)} />
            </label>
            <div className="grille-champs-2">
              <label>
                {t('sondages.champ_fuseau')}
                <ChampFuseau value={fuseau} onChange={setFuseauSaisi} />
              </label>
              <label>
                {t('sondages.champ_cloture')}
                <input type="datetime-local" value={cloture} onChange={(e) => setCloture(e.target.value)} />
              </label>
            </div>

            <label className="ligne-case">
              <input
                type="checkbox"
                checked={autoriserPropositionsMembres}
                onChange={(e) => setAutoriserPropositionsMembres(e.target.checked)}
              />
              <span>{t('sondages.champ_autoriser_options')}</span>
            </label>

            {typeSondage === 'date' ? (
              <>
                <h4>{t('sondages.creneaux_titre')}</h4>
                <ul className="liste-creneaux-form">
                  {creneaux.map((c) => (
                    <li key={c.cle} className="bloc-creneau-form">
                      <label className="ligne-case">
                        <input
                          type="checkbox"
                          checked={c.all_day}
                          onChange={(e) => modifierCreneau(c.cle, { all_day: e.target.checked, starts_at: '', ends_at: '' })}
                        />
                        {t('sondages.creneau_journee')}
                      </label>
                      <ChampsPeriode
                        journee={c.all_day}
                        debut={c.starts_at}
                        fin={c.ends_at}
                        onDebut={(valeur) => modifierCreneau(c.cle, { starts_at: valeur })}
                        onFin={(valeur) => modifierCreneau(c.cle, { ends_at: valeur })}
                        cleLibelleDebut="sondages.creneau_debut"
                        cleLibelleFin="sondages.creneau_fin"
                      />
                      {creneaux.length > 1 && (
                        <button
                          type="button"
                          className={estTelephone ? 'm-btn m-btn--danger m-btn--sm' : 'btn btn-danger btn-sm'}
                          onClick={() => retirerLigneCreneau(c.cle)}
                        >
                          {t('sondages.retirer_creneau')}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <>
                <h4>{t('sondages.options_titre')}</h4>
                <ul className="liste-creneaux-form">
                  {optionsLibres.map((o, index) => (
                    <li key={o.cle} className="ligne-ajout-compact">
                      <input
                        type="text"
                        value={o.label}
                        maxLength={140}
                        aria-label={t('sondages.option_label', { n: String(index + 1) })}
                        placeholder={t('sondages.option_placeholder', { n: String(index + 1) })}
                        onChange={(e) => modifierOptionLibre(o.cle, e.target.value)}
                        required
                      />
                      {optionsLibres.length > 1 && (
                        <button
                          type="button"
                          className="bouton-icone-discret"
                          aria-label={t('sondages.retirer_option')}
                          onClick={() => retirerLigneOptionLibre(o.cle)}
                        >
                          <IconePoubelle className="icone-mini" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div className={estTelephone ? 'm-row m-wrap' : 'flex gap-2'} style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className={estTelephone ? 'm-btn m-btn--sm' : 'btn btn-secondary btn-sm'}
                onClick={typeSondage === 'date' ? ajouterLigneCreneau : ajouterLigneOptionLibre}
              >
                {t(typeSondage === 'date' ? 'sondages.ajouter_creneau' : 'sondages.ajouter_option')}
              </button>
              <button
                type="submit"
                className={estTelephone ? 'm-btn m-btn--primary m-btn--sm' : 'btn btn-primary btn-sm'}
                disabled={titre.trim() === '' || optionsInvalides || enCours}
              >
                {enCours ? t('commun.creation') : t('sondages.creer')}
              </button>
            </div>
          </form>
        </div>
      )}

      <ChargementPage etat={lecture.etat} erreur={lecture.erreur} onReessayer={lecture.recharger}>
        {sondages !== null && (sondages.length === 0 || sondageSelectionne === null) ? (
          <div className={estTelephone ? 'm-carte' : 'd-carte'}>
            <div className={estTelephone ? 'm-empty' : 'empty-state'}>
              <p>{t('sondages.aucun')}</p>
              {!formulaireOuvert && (
                <button
                  type="button"
                  className={estTelephone ? 'm-btn m-btn--primary m-btn--sm' : 'btn btn-primary btn-sm'}
                  onClick={() => setFormulaireOuvert(true)}
                >
                  {t('sondages.nouveau_bouton')}
                </button>
              )}
            </div>
          </div>
        ) : mode === 'pc' && sondageSelectionne !== null ? (
          <div className="d-master-detail">
            <div className="d-master-pane">
              <ul className="d-master-list" style={{ listStyle: 'none', margin: 0, padding: '2px' }}>
                {listeSondages.map((s) => {
                  const actif = s.id === sondageSelectionne.id;
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        className={`d-master-item${actif ? ' is-selected' : ''}`}
                        aria-current={actif ? 'true' : undefined}
                        onClick={() => setSondageSelectionneId(s.id)}
                      >
                        <div className="flex-between gap-2" style={{ minWidth: 0 }}>
                          <div className="flex gap-2" style={{ minWidth: 0, flex: 1 }}>
                            <span className="kpi-icone-badge module-icone-badge kpi-badge-ambre" aria-hidden="true">
                              <IconeSondage className="icone" />
                            </span>
                            <div className="stack-sm" style={{ gap: '0.1rem', minWidth: 0, flex: 1 }}>
                              <span className="fw-600 text-sm truncate">{s.title}</span>
                              <span className="text-xs text-muted">
                                {t(CLE_TYPE[s.kind])}
                                {t('commun.separateur_point')}
                                {t(cleAccord(s.kind === 'choice' ? 'sondages.nb_options' : 'sondages.nb_creneaux', s.options_count), {
                                  n: String(s.options_count),
                                })}
                              </span>
                            </div>
                          </div>
                          <span className={classeStatutSondagePc(s.status)}>{t(CLE_STATUT[s.status])}</span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="d-detail-pane">
              <ContenuSondage
                key={`${groupId}/${sondageSelectionne.id}`}
                groupId={groupId}
                sondageId={sondageSelectionne.id}
                embarque
                onSondageChange={surSondageChange}
              />
            </div>
          </div>
        ) : (
          <GrilleCartes
            elements={listeSondages}
            cle={(s) => s.id}
            rendu={(s) => (
              <a className="m-carte m-carte-tap" style={{ textDecoration: 'none' }} href={lienSondage(groupId, s.id)}>
                <div className="m-row-between">
                  <span className="kpi-icone-badge module-icone-badge kpi-badge-ambre">
                    <IconeSondage className="icone" />
                  </span>
                  <div className="m-row m-wrap">
                    <span className="m-badge">{t(CLE_TYPE[s.kind])}</span>
                    <span className={classeStatutSondageMobile(s.status)}>{t(CLE_STATUT[s.status])}</span>
                  </div>
                </div>
                <strong className="fw-700" style={{ fontSize: 'var(--taille-base)', color: 'var(--texte)' }}>
                  {s.title}
                </strong>
                <span className="text-xs m-muted">
                  {t(cleAccord(s.kind === 'choice' ? 'sondages.nb_options' : 'sondages.nb_creneaux', s.options_count), {
                    n: String(s.options_count),
                  })}
                </span>
              </a>
            )}
          />
        )}
      </ChargementPage>
    </section>
  );
}
