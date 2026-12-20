import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ChampsPeriode } from '../components/ChampsPeriode';
import { instantDepuisHeureLocale } from '../agenda/dates';
import { libelleDateHoraire } from '../agenda/format';
import { useRechargement } from '../api/rechargement';
import {
  ajouterOptionSondage,
  annulerSondage,
  convertirSondage,
  lireSondage,
  modifierSondage,
  retirerOptionSondage,
  voterOptionSondage,
  type DetailSondage,
  type OptionSondage,
  type StatutSondage,
  type TypeSondage,
  type ValeurVote,
} from '../api/sondages';
import { useGroupe, useTempsReelGroupe } from '../components/FournisseurGroupe';
import { ChargementPage } from '../components/ChargementPage';
import { DialogueConfirmation } from '../components/DialogueConfirmation';
import { EnteteGroupe } from '../components/EnteteGroupe';
import { Erreur, messageDe } from '../components/Erreur';
import { IconeEtincelles, IconePoubelle } from '../components/Icones';
import { premiereErreur } from '../hooks/etatsLecture';
import { useLecture } from '../hooks/useLecture';
import { useSoumission } from '../hooks/useSoumission';
import { t, type CleTexte } from '../i18n';
import { lienEvenement, lienSondage } from '../lib/liens';

const VOTES: readonly ValeurVote[] = ['yes', 'maybe', 'no'];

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

const CLE_VOTE: Readonly<Record<ValeurVote, CleTexte>> = {
  yes: 'sondage.vote_yes',
  maybe: 'sondage.vote_maybe',
  no: 'sondage.vote_no',
};

export interface PropsContenuSondage {
  readonly groupId: string;
  readonly sondageId: string;
  readonly embarque?: boolean | undefined;
  readonly onSondageChange?: ((sondage: DetailSondage) => void) | undefined;
  readonly onNotificationsLues?: (() => void) | undefined;
}

/** Détail d'un sondage (dates ou choix libres) : jauge visuelle des votes, boutons segmentés tactiles et conversion en événement. */
export function ContenuSondage({
  groupId,
  sondageId,
  embarque = false,
  onSondageChange,
  onNotificationsLues,
}: PropsContenuSondage) {
  // Lecture initiale (trois états) ; `sondage` en est la copie locale, rafraîchie par le temps réel sans repasser par le squelette.
  const lecture = useLecture(() => lireSondage(groupId, sondageId), [groupId, sondageId]);
  const [source, setSource] = useState(lecture.donnees);
  const [sondage, setSondage] = useState<DetailSondage | null>(lecture.donnees);
  if (source !== lecture.donnees) {
    setSource(lecture.donnees);
    setSondage(lecture.donnees);
  }
  // Une garde par famille d'écriture : un vote en vol ne bloque pas une clôture, mais deux votes ne partent jamais ensemble.
  const vote = useSoumission();
  const action = useSoumission();
  const ajoutCreneau = useSoumission();
  const champDebut = useRef<HTMLInputElement>(null);
  const champOption = useRef<HTMLInputElement>(null);
  const [conversion, setConversion] = useState<{ readonly optionId: string | null } | null>(null);
  const [optionARetirer, setOptionARetirer] = useState<string | null>(null);
  const [annulation, setAnnulation] = useState(false);
  const { groupe, erreur: erreurGroupe } = useGroupe();
  const fuseau = groupe?.time_zone ?? 'Europe/Paris';
  const [journee, setJournee] = useState(false);
  const [debut, setDebut] = useState('');
  const [fin, setFin] = useState('');
  const [nouvelleOption, setNouvelleOption] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);

  const { recharger, planifier } = useRechargement(
    () => lireSondage(groupId, sondageId),
    (lu) => {
      setSondage(lu);
      setErreur(null);
    },
    (err) => setErreur(messageDe(err)),
  );

  const surLues = useRef(onNotificationsLues);
  surLues.current = onNotificationsLues;
  useEffect(() => {
    if (lecture.etat === 'pret' && lecture.donnees !== null) surLues.current?.();
  }, [lecture.etat, lecture.donnees]);

  useTempsReelGroupe({
    onOuvert: recharger,
    onEvenement: (e) => {
      if (e.ressource === 'sondage' && (e.id === sondageId || e.parent_id === sondageId)) planifier();
    },
  });

  const surSondageChange = useRef(onSondageChange);
  surSondageChange.current = onSondageChange;
  useEffect(() => {
    if (sondage !== null) surSondageChange.current?.(sondage);
  }, [sondage]);

  /** Lance une écriture qui renvoie le sondage à jour, sous la garde `garde` (une seule en vol à la fois). */
  const agir = (garde: ReturnType<typeof useSoumission>, fabrique: () => Promise<DetailSondage>): void => {
    setErreur(null);
    garde
      .lancer(() => fabrique().then(setSondage))
      .catch((err: unknown) => setErreur(messageDe(err)));
  };

  const confirmerConversion = (): void => {
    const cible = conversion;
    setConversion(null);
    if (cible === null) return;
    setErreur(null);
    action
      .lancer(() =>
        convertirSondage(groupId, sondageId, cible.optionId === null ? {} : { option_id: cible.optionId }).then(
          ({ sondage: maj, evenementId }) => {
            setSondage(maj);
            window.location.hash = `#/groupe/${encodeURIComponent(groupId)}/evenement/${encodeURIComponent(evenementId)}`;
          },
        ),
      )
      .catch((err: unknown) => setErreur(messageDe(err)));
  };

  const confirmerRetraitOption = (): void => {
    const optionId = optionARetirer;
    setOptionARetirer(null);
    if (optionId === null) return;
    agir(action, () => retirerOptionSondage(groupId, sondageId, optionId));
  };

  const confirmerAnnulation = (): void => {
    setAnnulation(false);
    agir(action, () => annulerSondage(groupId, sondageId));
  };

  const soumettreOption = (e: FormEvent): void => {
    e.preventDefault();
    setErreur(null);
    if (sondage === null) return;
    if (sondage.kind === 'choice') {
      const libelleNet = nouvelleOption.trim();
      if (libelleNet === '') return;
      ajoutCreneau
        .lancer(() =>
          ajouterOptionSondage(groupId, sondageId, { label: libelleNet }).then((maj) => {
            setSondage(maj);
            setNouvelleOption('');
          }),
        )
        .catch((err: unknown) => setErreur(messageDe(err)));
      return;
    }
    try {
      const startsAt = journee ? debut : instantDepuisHeureLocale(debut, fuseau);
      const endsAt = fin === '' ? null : journee ? fin : instantDepuisHeureLocale(fin, fuseau);
      ajoutCreneau
        .lancer(() =>
          ajouterOptionSondage(groupId, sondageId, { all_day: journee, starts_at: startsAt, ends_at: endsAt }).then((maj) => {
            setSondage(maj);
            setDebut('');
            setFin('');
          }),
        )
        .catch((err: unknown) => setErreur(messageDe(err)));
    } catch {
      setErreur(t('evenement_form.fuseau_invalide'));
    }
  };

  const retour = `#/groupe/${encodeURIComponent(groupId)}/sondages`;
  if (sondage === null) {
    if (embarque) {
      return (
        <div className="page-groupe-pile">
          <ChargementPage etat={lecture.etat} erreur={lecture.erreur} onReessayer={lecture.recharger}>
            {null}
          </ChargementPage>
        </div>
      );
    }
    return (
      <section className="page-groupe-pile">
        <EnteteGroupe ongletActif="sondages" lienRetour={{ href: retour, libelle: t('sondage.retour') }} />
        <ChargementPage etat={lecture.etat} erreur={lecture.erreur} onReessayer={lecture.recharger}>
          {null}
        </ChargementPage>
      </section>
    );
  }
  const ouvert = sondage.status === 'open' && (sondage.closes_at === null || new Date(sondage.closes_at).getTime() > Date.now());
  const annulable = sondage.status === 'open' || sondage.status === 'closed';
  const convertible = sondage.kind === 'date' && annulable;
  // Date limite passée : le sondage est encore « ouvert » côté serveur mais on n'y vote plus.
  const delaiDepasse = sondage.status === 'open' && !ouvert;
  const aDesVoix = sondage.options.some((o) => o.compteurs.yes + o.compteurs.maybe + o.compteurs.no > 0);
  const peutAjouterOption = ouvert && (sondage.allow_member_options || sondage.peut_gerer);

  const libelleOption = (o: OptionSondage): string => {
    if (sondage.kind === 'choice' || o.starts_at === null) return o.label ?? '';
    return libelleDateHoraire({ all_day: o.all_day, starts_at: o.starts_at, ends_at: o.ends_at, time_zone: fuseau });
  };

  const statutPilule =
    sondage.status === 'open'
      ? 'pilule pilule-statut-yes'
      : sondage.status === 'converted'
        ? 'pilule pilule-role-admin'
        : sondage.status === 'cancelled'
          ? 'pilule pilule-statut-no'
          : 'pilule';

  const metaSondage = (
    <>
      <span className="pilule">{t(CLE_TYPE[sondage.kind])}</span>
      <span className={statutPilule}>{t(CLE_STATUT[sondage.status])}</span>
      <span className="pilule">{t('sondage.auteur', { nom: sondage.auteur.display_name })}</span>
      {sondage.closes_at !== null && (
        <span className="pilule">
          {t('sondage.cloture_le', {
            date: libelleDateHoraire({ all_day: false, starts_at: sondage.closes_at, ends_at: null, time_zone: fuseau }),
          })}
        </span>
      )}
    </>
  );

  const blocGestion = sondage.peut_gerer && annulable && (
    <>
      <div className="barre">
        {convertible && sondage.options.length > 0 && (
          <button
            type="button"
            className="bouton-primaire"
            disabled={!aDesVoix || action.enCours}
            onClick={() => setConversion({ optionId: null })}
          >
            {t('confirm.sondage.convertir.action')}
          </button>
        )}
        {sondage.status === 'open' && ouvert && (
          <button
            type="button"
            disabled={action.enCours}
            onClick={() => agir(action, () => modifierSondage(groupId, sondage.id, { status: 'closed' }))}
          >
            {t('sondage.cloturer')}
          </button>
        )}
        {sondage.status === 'closed' && (
          <button
            type="button"
            disabled={action.enCours}
            onClick={() => agir(action, () => modifierSondage(groupId, sondage.id, { status: 'open' }))}
          >
            {t('sondage.rouvrir')}
          </button>
        )}
        <button type="button" className="bouton-danger-discret" disabled={action.enCours} onClick={() => setAnnulation(true)}>
          {t('sondage.annuler')}
        </button>
      </div>
      {ouvert && (
        <label className="ligne-case">
          <input
            type="checkbox"
            checked={sondage.allow_member_options}
            disabled={action.enCours}
            onChange={(e) =>
              agir(action, () => modifierSondage(groupId, sondage.id, { allow_member_options: e.target.checked }))
            }
          />
          <span>{t('sondage.autoriser_options')}</span>
        </label>
      )}
    </>
  );

  const corps = (
    <>
      {!embarque && (
        <EnteteGroupe
          ongletActif="sondages"
          titre={sondage.title}
          lienRetour={{ href: retour, libelle: t('sondage.retour') }}
          meta={metaSondage}
          actions={
            sondage.resulting_event_id !== null ? (
              <a
                className="bouton bouton-primaire"
                href={lienEvenement(groupId, sondage.resulting_event_id)}
              >
                {t('sondage.voir_evenement')}
              </a>
            ) : undefined
          }
        />
      )}

      <Erreur message={premiereErreur(erreur, erreurGroupe)} />

      {embarque ? (
        <div className="carte">
          <div className="carte-entete">
            <h3>{sondage.title}</h3>
            <div className="barre-compacte">
              {sondage.resulting_event_id !== null && (
                <a className="bouton bouton-primaire" href={lienEvenement(groupId, sondage.resulting_event_id)}>
                  {t('sondage.voir_evenement')}
                </a>
              )}
              <a className="lien-entete-widget" href={lienSondage(groupId, sondage.id)}>
                {t('apercu.ouvrir_complet')}
              </a>
            </div>
          </div>
          <div className="groupe-meta">{metaSondage}</div>
          {sondage.description !== null && <p className="description">{sondage.description}</p>}
          {delaiDepasse && (
            <p className="discret" role="status">
              {t('erreur.sondage.ferme')}
            </p>
          )}
          {blocGestion}
        </div>
      ) : (
        (sondage.description !== null || delaiDepasse || (sondage.peut_gerer && annulable)) && (
          <div className="carte">
            {sondage.description !== null && <p className="description">{sondage.description}</p>}
            {delaiDepasse && (
              <p className="discret" role="status">
                {t('erreur.sondage.ferme')}
              </p>
            )}
            {blocGestion}
          </div>
        )
      )}

      <div className="liste-creneaux-sondage">
        {sondage.options.length === 0 ? (
          <div className="carte">
            <div className="etat-vide">
              <p>{t(sondage.kind === 'choice' ? 'sondage.aucune_option_choix' : 'sondage.aucune_option')}</p>
              {peutAjouterOption && (
                <button
                  type="button"
                  onClick={() => (sondage.kind === 'choice' ? champOption.current?.focus() : champDebut.current?.focus())}
                >
                  {t(sondage.kind === 'choice' ? 'sondage.ajouter_option_choix' : 'sondage.ajouter_option')}
                </button>
              )}
            </div>
          </div>
        ) : (
          sondage.options.map((o) => {
            const enTete = sondage.option_gagnante_id === o.id;
            const totalVotes = o.compteurs.yes + o.compteurs.maybe + o.compteurs.no;
            const pctYes = totalVotes === 0 ? 0 : Math.round((o.compteurs.yes / totalVotes) * 100);
            const pctMaybe = totalVotes === 0 ? 0 : Math.round((o.compteurs.maybe / totalVotes) * 100);
            const pctNo = totalVotes === 0 ? 0 : Math.max(0, 100 - pctYes - pctMaybe);
            const libelle = libelleOption(o);

            return (
              <div key={o.id} className={`carte carte-creneau${enTete ? ' carte-creneau-gagnant' : ''}`}>
                <div className="creneau-entete">
                  <div className="creneau-titre-groupe">
                    <strong className="creneau-libelle">{libelle}</strong>
                    {enTete && (
                      <span className="pilule pilule-statut-yes">
                        <IconeEtincelles className="icone-mini" />
                        <span>{t('sondage.en_tete')}</span>
                      </span>
                    )}
                  </div>
                  {sondage.peut_gerer && (convertible || ouvert) && (
                    <div className="creneau-actions-haut">
                      {convertible && (
                        <button
                          type="button"
                          className="bouton-compact"
                          disabled={action.enCours}
                          aria-label={`${t('confirm.sondage.convertir.action')} : ${libelle}`}
                          onClick={() => setConversion({ optionId: o.id })}
                        >
                          {t('confirm.sondage.convertir.action')}
                        </button>
                      )}
                      {ouvert && (
                        <button
                          type="button"
                          className="bouton-icone-discret"
                          aria-label={t(sondage.kind === 'choice' ? 'sondage.retirer_option_choix' : 'sondage.retirer_option')}
                          disabled={action.enCours}
                          onClick={() => setOptionARetirer(o.id)}
                        >
                          <IconePoubelle className="icone-mini" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="jauge-votes" aria-hidden="true">
                  {pctYes > 0 && <div className="jauge-segment jauge-yes" style={{ width: `${pctYes}%` }} />}
                  {pctMaybe > 0 && <div className="jauge-segment jauge-maybe" style={{ width: `${pctMaybe}%` }} />}
                  {pctNo > 0 && <div className="jauge-segment jauge-no" style={{ width: `${pctNo}%` }} />}
                </div>

                <div className="creneau-compteurs">
                  <span className="pilule pilule-statut-yes">{t('sondage.barre_oui', { n: String(o.compteurs.yes) })}</span>
                  <span className="pilule pilule-statut-maybe">{t('sondage.barre_peut_etre', { n: String(o.compteurs.maybe) })}</span>
                  <span className="pilule pilule-statut-no">{t('sondage.barre_non', { n: String(o.compteurs.no) })}</span>
                </div>

                <p className="discret ligne-meta">
                  {o.votes.length === 0
                    ? t('sondage.aucun_vote')
                    : o.votes
                        .map((v) =>
                          t('sondage.votants_ligne', {
                            nom: v.display_name,
                            vote: t(CLE_VOTE[v.value]),
                          }),
                        )
                        .join(', ')}
                </p>

                <div className="votes-segmentes" role="group" aria-label={t('sondage.colonne_mon_vote')}>
                  {VOTES.map((v) => (
                    <button
                      key={v}
                      type="button"
                      className={`vote-btn vote-btn-${v}`}
                      disabled={!ouvert || vote.enCours}
                      aria-pressed={o.mon_vote === v}
                      onClick={() => agir(vote, () => voterOptionSondage(groupId, sondage.id, o.id, v))}
                    >
                      {t(CLE_VOTE[v])}
                    </button>
                  ))}
                </div>
              </div>
            );
          })
        )}
      </div>

      {peutAjouterOption ? (
        <div className="carte">
          <div className="carte-entete">
            <h3>{t(sondage.kind === 'choice' ? 'sondage.ajouter_option_choix_titre' : 'sondage.ajouter_option_titre')}</h3>
          </div>
          <form className="formulaire" onSubmit={soumettreOption}>
            {sondage.kind === 'choice' ? (
              <>
                <label>
                  {t('sondage.champ_nouvelle_option')}
                  <input
                    ref={champOption}
                    type="text"
                    value={nouvelleOption}
                    maxLength={140}
                    placeholder={t('sondage.placeholder_nouvelle_option')}
                    onChange={(e) => setNouvelleOption(e.target.value)}
                    required
                  />
                </label>
                <button type="submit" disabled={nouvelleOption.trim() === '' || ajoutCreneau.enCours}>
                  {ajoutCreneau.enCours ? t('commun.envoi') : t('sondage.ajouter_option_choix')}
                </button>
              </>
            ) : (
              <>
                <label className="ligne-case">
                  <input
                    type="checkbox"
                    checked={journee}
                    onChange={(e) => {
                      setJournee(e.target.checked);
                      setDebut('');
                      setFin('');
                    }}
                  />
                  {t('sondages.creneau_journee')}
                </label>
                <ChampsPeriode
                  journee={journee}
                  debut={debut}
                  fin={fin}
                  onDebut={setDebut}
                  onFin={setFin}
                  cleLibelleDebut="sondages.creneau_debut"
                  cleLibelleFin="sondages.creneau_fin"
                  refDebut={champDebut}
                />
                <button type="submit" disabled={debut === '' || ajoutCreneau.enCours}>
                  {ajoutCreneau.enCours ? t('commun.envoi') : t('sondage.ajouter_option')}
                </button>
              </>
            )}
          </form>
        </div>
      ) : (
        ouvert && (
          <p className="discret ligne-meta" role="status">
            {t('sondage.options_verrouillees')}
          </p>
        )
      )}

      {/* Toujours montés (le focus revient à l'élément ouvrant). */}
      <DialogueConfirmation
        ouvert={optionARetirer !== null}
        titre={t(sondage.kind === 'choice' ? 'confirm.sondage.retirer_option.titre' : 'confirm.sondage.retirer_creneau.titre')}
        consequence={t(
          sondage.kind === 'choice' ? 'confirm.sondage.retirer_option.consequence' : 'confirm.sondage.retirer_creneau.consequence',
        )}
        reversible={false}
        libelleConfirmer={t(sondage.kind === 'choice' ? 'confirm.sondage.retirer_option.action' : 'confirm.sondage.retirer_creneau.action')}
        danger
        onConfirmer={confirmerRetraitOption}
        onAnnuler={() => setOptionARetirer(null)}
      />
      <DialogueConfirmation
        ouvert={conversion !== null}
        titre={t('confirm.sondage.convertir.titre')}
        consequence={t('confirm.sondage.convertir.consequence')}
        reversible={false}
        libelleConfirmer={t('confirm.sondage.convertir.action')}
        danger={false}
        onConfirmer={confirmerConversion}
        onAnnuler={() => setConversion(null)}
      />
      <DialogueConfirmation
        ouvert={annulation}
        titre={t('confirm.sondage.annuler.titre')}
        consequence={t('confirm.sondage.annuler.consequence')}
        reversible={false}
        libelleConfirmer={t('confirm.sondage.annuler.action')}
        danger
        onConfirmer={confirmerAnnulation}
        onAnnuler={() => setAnnulation(false)}
      />
    </>
  );

  return embarque ? (
    <div className="page-groupe-pile">{corps}</div>
  ) : (
    <section className="page-groupe-pile">{corps}</section>
  );
}

/** Page dédiée d'un sondage (`#/groupe/:g/sondage/:id`). */
export function Sondage({
  groupId,
  sondageId,
  onNotificationsLues,
}: {
  groupId: string;
  sondageId: string;
  onNotificationsLues?: (() => void) | undefined;
}) {
  return <ContenuSondage groupId={groupId} sondageId={sondageId} onNotificationsLues={onNotificationsLues} />;
}
