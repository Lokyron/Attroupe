import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ajouterOrganisateur,
  annulerEvenement,
  lireEvenement,
  lirePresences,
  mettreEvenementALaCorbeille,
  repondre,
  retirerOrganisateur,
  type DetailEvenement,
  type Presences,
  type ReponsePresence,
} from '../api/evenements';
import { listerMembres, type Membre } from '../api/groupes';
import { listerAlbums, type Album } from '../api/immich';
import { libelleDateHoraire } from '../agenda/format';
import { BoiteExcuseAbsence } from '../components/BoiteExcuseAbsence';
import { ChargementPage, SqueletteCarte } from '../components/ChargementPage';
import { DialogueConfirmation } from '../components/DialogueConfirmation';
import { EnteteGroupe } from '../components/EnteteGroupe';
import { Erreur, messageDe } from '../components/Erreur';
import { FilDiscussion } from '../components/FilDiscussion';
import { useGroupe } from '../components/FournisseurGroupe';
import { FormulaireEvenement } from '../components/FormulaireEvenement';
import { IconeCalendrier, IconeCamera, IconeCoche, IconeGroupes, IconeLieu, IconeListe, IconeMessage, IconeRecu, IconeRetour, IconeSondage } from '../components/Icones';
import { TachesEvenement } from '../components/TachesEvenement';
import { TexteAvecLiens } from '../components/TexteAvecLiens';
import { useFragment } from '../hooks/useFragment';
import { useLecture } from '../hooks/useLecture';
import { useModeInterface } from '../hooks/useModeInterface';
import { useSoumission } from '../hooks/useSoumission';
import { SectionDepenses } from './Depenses';
import { creerAlbum } from '../api/immich';
import { separerFragment } from '../lib/fragment-route';
import { initialesDe } from '../lib/initiales';
import { lienAlbum, lienCarte } from '../lib/liens';
import { cleAccord } from '../lib/pluriel';
import { t } from '../i18n';

function IconeChevronDroit({ className = 'icone' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

const REPONSES: readonly ReponsePresence[] = ['yes', 'maybe', 'no'];
const FORMAT_CHAMP_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;

/** Création d'un événement : le formulaire, puis le détail du nouvel événement. */
export function NouvelEvenement({ groupId }: { groupId: string }) {
  const { groupe, etat, erreur, rechargerGroupe } = useGroupe();
  const fragment = useFragment();
  const preRemplissage = useMemo(() => {
    const params = new URLSearchParams(separerFragment(fragment).requete);
    const journee = params.get('journee') === '1';
    const debutBrut = params.get('debut');
    const finBrut = params.get('fin');
    const debut = debutBrut !== null && FORMAT_CHAMP_DATE.test(debutBrut) ? debutBrut : undefined;
    const fin = finBrut !== null && FORMAT_CHAMP_DATE.test(finBrut) ? finBrut : undefined;
    if (debut === undefined && fin === undefined && !journee) return undefined;
    return { journee, ...(debut !== undefined ? { debut } : {}), ...(fin !== undefined ? { fin } : {}) };
  }, [fragment]);
  const agenda = `#/groupe/${encodeURIComponent(groupId)}/agenda`;
  return (
    <section className="page-groupe-pile">
      <EnteteGroupe
        ongletActif="agenda"
        titre={t('evenement_form.titre_creation')}
        lienRetour={{ href: agenda, libelle: t('evenement.retour_agenda') }}
      />
      <ChargementPage etat={etat} erreur={erreur} onReessayer={rechargerGroupe} squelette={<SqueletteCarte />}>
        {groupe !== null && (
      <div className="carte">
        <FormulaireEvenement
          key={`${preRemplissage?.journee ? '1' : '0'}-${preRemplissage?.debut ?? ''}-${preRemplissage?.fin ?? ''}`}
          groupId={groupId}
          fuseauParDefaut={groupe.time_zone}
          preRemplissage={preRemplissage}
          onEnregistre={(e) => {
            window.location.hash = `#/groupe/${encodeURIComponent(groupId)}/evenement/${encodeURIComponent(e.id)}`;
          }}
          onAnnule={() => {
            window.location.hash = agenda;
          }}
        />
      </div>
        )}
      </ChargementPage>
    </section>
  );
}

interface DonneesEvenement {
  evenement: DetailEvenement;
  presences: Presences;
  membres: Membre[];
}

/** Détail d'un événement : lecture initiale à trois états (squelette, erreur avec reprise, contenu) ; le contenu vit dans `CorpsEvenement`. */
export function Evenement({
  groupId,
  evenementId,
  onNotificationsLues,
}: {
  groupId: string;
  evenementId: string;
  onNotificationsLues?: (() => void) | undefined;
}) {
  const { donnees, etat, erreur, recharger } = useLecture<DonneesEvenement>(
    () =>
      Promise.all([lireEvenement(groupId, evenementId), lirePresences(groupId, evenementId), listerMembres(groupId)]).then(
        ([evenement, presences, membres]) => ({ evenement, presences, membres }),
      ),
    [groupId, evenementId],
  );
  const surLues = useRef(onNotificationsLues);
  surLues.current = onNotificationsLues;
  useEffect(() => {
    if (etat === 'pret' && donnees !== null) surLues.current?.();
  }, [etat, donnees]);
  if (etat !== 'pret' || donnees === null) {
    return (
      <section className="page-groupe-pile">
        <EnteteGroupe
          ongletActif="agenda"
          lienRetour={{ href: `#/groupe/${encodeURIComponent(groupId)}/agenda`, libelle: t('evenement.retour_agenda') }}
        />
        <ChargementPage etat={etat} erreur={erreur} onReessayer={recharger} squelette={<SqueletteCarte />}>
          {null}
        </ChargementPage>
      </section>
    );
  }
  return <CorpsEvenement groupId={groupId} initial={donnees} onNotificationsLues={onNotificationsLues} />;
}

/** Contenu d'un événement : 2 colonnes sur PC (détails, RSVP d'un côté ; discussion et organisateurs de l'autre), pile verticale dédiée sous RSVP sur téléphone. */
function CorpsEvenement({
  groupId,
  initial,
  onNotificationsLues,
}: {
  groupId: string;
  initial: DonneesEvenement;
  onNotificationsLues?: (() => void) | undefined;
}) {
  const modeInterface = useModeInterface();
  const estTelephone = modeInterface === 'telephone';
  const { groupe } = useGroupe();
  const [evenement, setEvenement] = useState<DetailEvenement>(initial.evenement);
  const [presences, setPresences] = useState<Presences>(initial.presences);
  const membres = initial.membres;
  const [edition, setEdition] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [choix, setChoix] = useState<ReponsePresence | null>(initial.evenement.ma_presence?.status ?? null);
  // `invites` reste une chaîne : effacer le champ ne doit pas le forcer à 0 sous les doigts de l'utilisateur.
  const [invites, setInvites] = useState(String(initial.evenement.ma_presence?.guests_count ?? 0));
  const [commentaire, setCommentaire] = useState(initial.evenement.ma_presence?.comment ?? '');
  const [aAjouter, setAAjouter] = useState('');
  const [annulationOuverte, setAnnulationOuverte] = useState(false);
  const [corbeilleOuverte, setCorbeilleOuverte] = useState(false);
  const [aRetirer, setARetirer] = useState<{ id: string; nom: string } | null>(null);
  const [reponseEnregistree, setReponseEnregistree] = useState(false);
  // UNE SEULE garde pour les boutons de statut ET le bouton « Enregistrer » du bloc dépliable :
  // deux instances laissaient partir deux requêtes concurrentes, et c'est la dernière réponse
  // arrivée qui gagnait à l'écran, pas la dernière demandée.
  const reponse = useSoumission();
  const action = useSoumission();
  const evenementId = evenement.id;
  // L'album déjà lié à cet événement (le serveur en refuse un second : 409 `album.evenement_deja_lie`).
  // `undefined` = pas connu (lecture en cours OU en échec : ni lien ni bouton, sinon un clic sur « Créer » finirait en 409) ;
  // `null` = aucun, le bouton de création est proposé.
  const photosActives = groupe?.fonctionnalites.photos === true;
  const { donnees: albumsGroupe, etat: etatAlbums, erreur: erreurAlbums } = useLecture<Album[]>(
    () => (photosActives ? listerAlbums(groupId) : Promise.resolve([])),
    [groupId, photosActives],
  );
  const albumLie: Album | null | undefined =
    etatAlbums !== 'pret' ? undefined : (albumsGroupe?.find((a) => a.event_id === evenementId) ?? null);

  const adopter = useCallback((e: DetailEvenement): void => {
    setEvenement(e);
    setChoix(e.ma_presence?.status ?? null);
    setInvites(String(e.ma_presence?.guests_count ?? 0));
    setCommentaire(e.ma_presence?.comment ?? '');
  }, []);

  /** Applique une écriture sur l'événement (annulation, organisateurs) puis relit les présences ; l'erreur remonte à l'appelant. */
  const agir = (ecriture: () => Promise<DetailEvenement>): Promise<void> => {
    setErreur(null);
    return ecriture().then(async (e) => {
      adopter(e);
      setPresences(await lirePresences(groupId, evenementId));
    });
  };

  /**
   * Enregistre la réponse. Le nouveau statut s'affiche tout de suite (optimiste) et revient en arrière si le serveur refuse.
   * L'état n'est touché qu'une fois la garde de double soumission franchie : un clic ignoré ne doit rien changer.
   */
  const enregistrerReponse = (soumission: ReturnType<typeof useSoumission>, statut: ReponsePresence, nombreInvites: string, texteCommentaire: string): void => {
    const avant = { choix, invites, commentaire };
    const guests = statut === 'no' ? 0 : Math.max(0, Math.min(20, Number(nombreInvites) || 0));
    soumission
      .lancer(async () => {
        setErreur(null);
        setReponseEnregistree(false);
        setChoix(statut);
        setInvites(String(guests));
        // Seul l'ÉCHEC DE L'ENVOI justifie un retour arrière. La relecture de la liste des présences
        // est en dehors du `try` pour cette raison : si elle échouait alors que `repondre` a réussi,
        // remettre l'ancien choix afficherait « Je ne viens pas » là où le serveur a « Je viens ».
        let e;
        try {
          e = await repondre(groupId, evenementId, {
            status: statut,
            guests_count: guests,
            comment: texteCommentaire.trim() === '' ? null : texteCommentaire.trim(),
          });
        } catch (err: unknown) {
          setChoix(avant.choix);
          setInvites(avant.invites);
          setCommentaire(avant.commentaire);
          throw err;
        }
        adopter(e);
        setReponseEnregistree(true);
        setPresences(await lirePresences(groupId, evenementId));
      })
      .catch((err: unknown) => setErreur(messageDe(err)));
  };

  const [ongletEvenement, setOngletEvenement] = useState<'infos' | 'taches' | 'depenses'>('infos');
  const [accordeonPresencesOuvert, setAccordeonPresencesOuvert] = useState(false);
  const annule = evenement.status === 'cancelled';
  const agenda = `#/groupe/${encodeURIComponent(groupId)}/agenda`;
  const baseGroupe = `#/groupe/${encodeURIComponent(groupId)}`;
  const dejaOrganisateurs = new Set(evenement.organisateurs.map((o) => o.membership_id));
  const candidats = membres.filter((m) => m.status === 'active' && !dejaOrganisateurs.has(m.id));

  if (edition) {
    return (
      <section className="page-groupe-pile">
        <EnteteGroupe
          ongletActif="agenda"
          titre={t('evenement_form.titre_modification')}
          lienRetour={{ href: agenda, libelle: t('evenement.retour_agenda') }}
        />
        <div className="carte">
          <FormulaireEvenement
            groupId={groupId}
            fuseauParDefaut={evenement.time_zone}
            initial={evenement}
            onEnregistre={(e) => {
              adopter(e);
              setEdition(false);
            }}
            onAnnule={() => setEdition(false)}
          />
        </div>
      </section>
    );
  }

  const boutonAlbum =
    groupe?.fonctionnalites.photos === true && albumLie !== undefined ? (
      albumLie !== null ? (
        <a
          className={estTelephone ? 'm-btn m-btn--block' : 'd-glass-chip'}
          style={{ textDecoration: 'none' }}
          href={lienAlbum(groupId, albumLie.id)}
        >
          <IconeCamera className="icone-sm" />
          <span>{t('evenement.voir_album')}</span>
        </a>
      ) : (
        <button
          type="button"
          className={estTelephone ? 'm-btn m-btn--block' : 'd-glass-chip'}
          disabled={action.enCours}
          onClick={() =>
            action
              .lancer(() =>
                creerAlbum(groupId, evenement.title, evenement.id).then((cree) => {
                  window.location.hash = lienAlbum(groupId, cree.id);
                }),
              )
              .catch((err: unknown) => setErreur(messageDe(err)))
          }
        >
          <IconeCamera className="icone-sm" />
          <span>{t('evenement.creer_album')}</span>
        </button>
      )
    ) : null;

  const carteOrganisateurs = (
    <div className={estTelephone ? 'm-carte' : 'd-carte'}>
      <div className={estTelephone ? 'm-section-head' : 'd-carte-head'}>
        <h3 className={estTelephone ? 'm-section-title' : 'd-carte-title'}>{t('organisateurs.titre')}</h3>
      </div>
      <p className={estTelephone ? 'text-xs m-muted' : 'discret'}>{t('organisateurs.auteur', { nom: evenement.auteur.display_name })}</p>
      {evenement.organisateurs.length === 0 ? (
        <p className={estTelephone ? 'text-xs m-muted' : 'discret'}>{t('organisateurs.aucun')}</p>
      ) : (
        <ul className="liste-elements">
          {evenement.organisateurs.map((o) => (
            <li key={o.membership_id} className="ligne ligne-compacte">
              <span>{o.display_name}</span>
              {evenement.peut_modifier && (
                <button
                  type="button"
                  className={estTelephone ? 'm-btn m-btn--danger m-btn--compact' : 'btn btn-danger btn-xs'}
                  onClick={() => setARetirer({ id: o.membership_id, nom: o.display_name })}
                >
                  {t('organisateurs.retirer')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {evenement.peut_modifier && candidats.length > 0 && (
        <div className="barre liste-compacte-haut">
          <select aria-label={t('organisateurs.choisir')} value={aAjouter} onChange={(e) => setAAjouter(e.target.value)}>
            <option value="">{t('organisateurs.choisir')}</option>
            {candidats.map((m) => (
              <option key={m.id} value={m.id}>
                {m.display_name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={estTelephone ? 'm-btn m-btn--primary m-btn--compact' : 'btn btn-primary btn-sm'}
            disabled={aAjouter === '' || action.enCours}
            onClick={() => {
              action
                .lancer(() => agir(() => ajouterOrganisateur(groupId, evenement.id, aAjouter)).then(() => setAAjouter('')))
                .catch((err: unknown) => setErreur(messageDe(err)));
            }}
          >
            {t('organisateurs.ajouter')}
          </button>
        </div>
      )}
    </div>
  );

  const reponsesOui = presences.reponses.filter((r) => r.status === 'yes');
  const nbInvitesNumerique = Math.max(0, Math.min(20, Number(invites) || 0));

  return (
    <section className={estTelephone ? 'm-stack' : 'd-col-stack'}>
      {estTelephone ? (
        <>
          <div
            className="m-event-cover"
            style={{
              background:
                'linear-gradient(135deg, var(--primaire) 0%, var(--accent-agenda) 55%, var(--primaire-degrade) 100%)',
            }}
          >
            <div className="m-event-cover-inner">
              <div className="m-row-between m-wrap">
                <span className="m-next-chip">
                  <span className="m-dot" style={{ background: 'var(--primaire-degrade)' }} aria-hidden="true" />
                  <span>{groupe?.name ?? t('nav.groupe')}</span>
                </span>
                <span className="m-row" style={{ gap: '0.35rem' }}>
                  <span className="m-next-chip">
                    {t(cleAccord('presence.n_attendus', presences.compteurs.attendus), {
                      n: String(presences.compteurs.attendus),
                    })}
                  </span>
                  {annule && (
                    <span role="status" className="m-badge m-badge--negatif">
                      {t('agenda.annule')}
                    </span>
                  )}
                </span>
              </div>
              <h2 style={{ color: 'var(--texte-sur-photo)', fontSize: 'var(--taille-xl)', lineHeight: 1.2 }}>
                {evenement.title}
              </h2>
              <div className="m-next-meta">
                <span className="m-next-meta-line">
                  <IconeCalendrier />
                  <time dateTime={evenement.starts_at}>{libelleDateHoraire(evenement)}</time>
                </span>
                {!evenement.all_day && (
                  <span className="m-next-meta-line">{t('agenda.heure_de', { fuseau: evenement.time_zone })}</span>
                )}
                {evenement.location_name !== null && (
                  <span className="m-next-meta-line">
                    <IconeLieu />
                    <span>{evenement.location_name}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <Erreur message={erreur} />
          <Erreur message={erreurAlbums} />

          {annule ? (
            <div className="m-banner m-banner--warning">
              <span>{t('presence.evenement_annule')}</span>
            </div>
          ) : (
            <div className="m-stack-sm">
              <div className="m-rsvp-bar" role="group" aria-label={t('presence.titre')}>
                {REPONSES.map((r) => {
                  const actif = choix === r;
                  const classeEtat =
                    r === 'yes' && actif
                      ? ' m-is-going'
                      : r === 'maybe' && actif
                        ? ' m-is-maybe'
                        : r === 'no' && actif
                          ? ' m-is-declined'
                          : '';
                  return (
                    <button
                      key={r}
                      type="button"
                      className={`m-rsvp-btn${classeEtat}`}
                      aria-pressed={actif}
                      disabled={reponse.enCours}
                      onClick={() => enregistrerReponse(reponse, r, invites, commentaire)}
                    >
                      {r === 'yes' && <IconeCoche className="icone-sm" />}
                      <span>{r === 'no' ? t('presence.no_court') : t(`presence.${r}` as const)}</span>
                    </button>
                  );
                })}
              </div>
              <p role="status" className="text-xs m-muted">
                {reponse.enCours
                  ? t('commun.enregistrement')
                  : reponseEnregistree && choix !== null
                    ? `${t('presence.titre')} : ${t(`presence.${choix}` as const)}`
                    : ''}
              </p>
              {choix === 'no' && (
                <BoiteExcuseAbsence
                  key={evenement.ma_presence?.comment ?? ''}
                  valeurInitiale={commentaire}
                  enCours={reponse.enCours}
                  enregistree={reponseEnregistree}
                  onEnregistrer={(raison) => {
                    setCommentaire(raison);
                    enregistrerReponse(reponse, 'no', '0', raison);
                  }}
                />
              )}
            </div>
          )}

          <div className="m-accordion">
            <button
              type="button"
              className="m-accordion-trigger"
              aria-expanded={accordeonPresencesOuvert}
              onClick={() => setAccordeonPresencesOuvert(!accordeonPresencesOuvert)}
            >
              <span className="m-row">
                <span className="m-avatar-stack">
                  {reponsesOui.slice(0, 4).map((r) => (
                    <span key={r.membership_id} className="m-avatar m-avatar--xs" aria-hidden="true">
                      {initialesDe(r.display_name)}
                    </span>
                  ))}
                </span>
                <span>
                  {t('presence.resume_accordeon', {
                    attendus: String(presences.compteurs.attendus),
                    indecis: String(presences.compteurs.maybe),
                  })}
                  {nbInvitesNumerique > 0 ? ` · +${nbInvitesNumerique}` : ''}
                </span>
              </span>
              <span
                style={{
                  transform: accordeonPresencesOuvert ? 'rotate(90deg)' : 'rotate(0deg)',
                  display: 'inline-flex',
                  transition: 'transform 0.15s ease',
                }}
              >
                <IconeChevronDroit className="icone-sm" />
              </span>
            </button>
            {accordeonPresencesOuvert && (
              <div className="m-accordion-body">
                {!annule && choix !== 'no' && (
                  <div className="m-stack-sm">
                    <div className="m-row-between">
                      <span className="text-xs fw-600">{t('presence.invites')}</span>
                      <div className="m-stepper">
                        <button
                          type="button"
                          className="m-stepper-btn"
                          aria-label={t('presence.retirer_invite')}
                          disabled={nbInvitesNumerique <= 0 || reponse.enCours}
                          onClick={() => setInvites(String(Math.max(0, nbInvitesNumerique - 1)))}
                        >
                          {t('commun.moins')}
                        </button>
                        <span className="m-stepper-val">{t('presence.invites_compte', { n: String(nbInvitesNumerique) })}</span>
                        <button
                          type="button"
                          className="m-stepper-btn"
                          aria-label={t('presence.ajouter_invite')}
                          disabled={nbInvitesNumerique >= 20 || reponse.enCours}
                          onClick={() => setInvites(String(Math.min(20, nbInvitesNumerique + 1)))}
                        >
                          {t('commun.plus')}
                        </button>
                      </div>
                    </div>
                    <form
                      className="m-stack-sm"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (choix !== null) enregistrerReponse(reponse, choix, invites, commentaire);
                      }}
                    >
                      <input
                        type="text"
                        aria-label={t('presence.commentaire')}
                        placeholder={t('presence.commentaire')}
                        value={commentaire}
                        maxLength={500}
                        onChange={(e) => setCommentaire(e.target.value)}
                      />
                      <button
                        type="submit"
                        className="m-btn m-btn--primary m-btn--compact"
                        disabled={choix === null || reponse.enCours}
                      >
                        {reponse.enCours ? t('commun.enregistrement') : t('presence.enregistrer')}
                      </button>
                    </form>
                  </div>
                )}

                <div className="m-row m-wrap">
                  <span className="m-badge m-badge--positif">{t('presence.n_yes', { n: String(presences.compteurs.yes) })}</span>
                  <span className="m-badge m-badge--photos">{t('presence.n_maybe', { n: String(presences.compteurs.maybe) })}</span>
                  <span className="m-badge m-badge--negatif">{t('presence.n_no', { n: String(presences.compteurs.no) })}</span>
                </div>

                {presences.reponses.length > 0 && (
                  <div className="m-stack-sm">
                    {presences.reponses.map((r) => (
                      <div key={r.membership_id} className="m-row" style={{ alignItems: 'flex-start' }}>
                        <span className="m-avatar m-avatar--sm" aria-hidden="true">
                          {initialesDe(r.display_name)}
                        </span>
                        <div className="m-grow">
                          <div className="m-row-between">
                            <span className="text-xs fw-700">
                              {r.display_name}
                              {r.guests_count > 0
                                ? ` ${t(cleAccord('presence.plus_invites', r.guests_count), { n: String(r.guests_count) })}`
                                : ''}
                            </span>
                            <span
                              className={`m-badge ${
                                r.status === 'yes'
                                  ? 'm-badge--positif'
                                  : r.status === 'maybe'
                                    ? 'm-badge--photos'
                                    : 'm-badge--negatif'
                              }`}
                            >
                              {t(`presence.${r.status}` as const)}
                            </span>
                          </div>
                          {r.comment !== null && (
                            <p className="text-xs m-muted" style={{ marginTop: '0.15rem' }}>
                              {r.status === 'no' ? t('presence.excuse_citation', { raison: r.comment }) : `« ${r.comment} »`}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {presences.sans_reponse.length > 0 && (
                  <p className="text-xs m-muted">
                    {`${t('presence.sans_reponse', { n: String(presences.compteurs.sans_reponse) })} : ${presences.sans_reponse.map((m) => m.display_name).join(', ')}`}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="m-event-sticky-tabs">
            <div className="m-segmented" role="tablist" aria-label={evenement.title}>
              <button
                type="button"
                role="tab"
                aria-selected={ongletEvenement === 'infos'}
                className={`m-seg-btn${ongletEvenement === 'infos' ? ' m-is-active' : ''}`}
                onClick={() => setOngletEvenement('infos')}
              >
                {t('evenement.onglet_infos_fil')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={ongletEvenement === 'taches'}
                className={`m-seg-btn${ongletEvenement === 'taches' ? ' m-is-active' : ''}`}
                onClick={() => setOngletEvenement('taches')}
              >
                {t('evenement.onglet_taches_court')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={ongletEvenement === 'depenses'}
                className={`m-seg-btn${ongletEvenement === 'depenses' ? ' m-is-active' : ''}`}
                onClick={() => setOngletEvenement('depenses')}
              >
                {t('evenement.onglet_depenses')}
              </button>
            </div>
          </div>

          {ongletEvenement === 'infos' && (
            <div className="m-stack">
              <div className="m-carte">
                <div className="m-section-head">
                  <h3 className="m-section-title">
                    <IconeLieu className="icone-sm" />
                    <span>{t('evenement.details_titre')}</span>
                  </h3>
                  {evenement.source_date_poll_id !== null && (
                    <a
                      className="m-link-action"
                      style={{ minHeight: '36px', textDecoration: 'none' }}
                      href={`#/groupe/${encodeURIComponent(groupId)}/sondage/${encodeURIComponent(evenement.source_date_poll_id)}`}
                    >
                      {t('evenement.sondage_origine')}
                    </a>
                  )}
                </div>
                {evenement.description !== null && (
                  <p style={{ fontSize: 'var(--taille-s)', lineHeight: 1.5 }}>
                    <TexteAvecLiens texte={evenement.description} />
                  </p>
                )}
                <div className="m-row m-wrap">
                  {evenement.location_name !== null && (
                    <span className="m-badge">
                      <IconeLieu />
                      <span>{evenement.location_name}</span>
                    </span>
                  )}
                  {evenement.capacity !== null && (
                    <span className="m-badge">
                      {t(cleAccord('evenement.capacite', evenement.capacity), { n: String(evenement.capacity) })}
                    </span>
                  )}
                </div>
                {evenement.location_address !== null && (
                  <p className="text-xs m-muted">
                    <a href={lienCarte(evenement.location_address)} target="_blank" rel="noopener noreferrer">
                      {evenement.location_address}
                      <span className="sr-only">
                        {' '}
                        {t('evenement.adresse_carte')} {t('commun.nouvel_onglet')}
                      </span>
                    </a>
                  </p>
                )}
                {evenement.arrival_note !== null && (
                  <p className="text-xs m-muted">{t('evenement.arrivee', { note: evenement.arrival_note })}</p>
                )}
                {boutonAlbum}
                {evenement.peut_modifier && (
                  <div className="m-row m-wrap" style={{ borderTop: '1px solid var(--bordure)', paddingTop: 'var(--espace-2)' }}>
                    <button type="button" className="m-btn m-btn--compact" onClick={() => setEdition(true)}>
                      {t('evenement.modifier')}
                    </button>
                    {!annule && (
                      <button
                        type="button"
                        className="m-btn m-btn--danger m-btn--compact"
                        onClick={() => setAnnulationOuverte(true)}
                      >
                        {t('evenement.annuler')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="m-btn m-btn--danger m-btn--compact"
                      disabled={action.enCours}
                      onClick={() => setCorbeilleOuverte(true)}
                    >
                      {t('evenement.mettre_corbeille')}
                    </button>
                  </div>
                )}
              </div>

              {evenement.thread_id !== null && (
                <div className="m-carte">
                  <div className="m-section-head">
                    <h3 className="m-section-title">
                      <IconeMessage className="icone-sm" />
                      <span>{t('evenement.discussion')}</span>
                    </h3>
                    <a
                      href={`#/groupe/${encodeURIComponent(groupId)}/fil/${encodeURIComponent(evenement.thread_id)}`}
                      className="m-link-action"
                      style={{ minHeight: '36px', textDecoration: 'none' }}
                    >
                      {t('evenement.plein_ecran')}
                    </a>
                  </div>
                  <div className="m-inline-chat">
                    <FilDiscussion key={`${groupId}/${evenement.thread_id}`} groupId={groupId} filId={evenement.thread_id} onLecture={onNotificationsLues} />
                  </div>
                </div>
              )}

              {carteOrganisateurs}
            </div>
          )}

          {ongletEvenement === 'taches' && (
            <div className="m-carte">
              <TachesEvenement groupId={groupId} evenementId={evenement.id} titreEvenement={evenement.title} membres={membres} />
            </div>
          )}

          {ongletEvenement === 'depenses' && (
            <SectionDepenses
              groupId={groupId}
              evenementId={evenement.id}
              peutCloturer={evenement.peut_modifier}
              membresFournis={membres}
            />
          )}
        </>
      ) : (
        <>
          <nav className="d-group-tabs-bar" aria-label={groupe?.name ?? t('nav.groupe')}>
            <a href={agenda} className="d-group-tab" style={{ textDecoration: 'none' }}>
              <IconeRetour className="icone-sm" />
              <span>{t('evenement.retour_agenda')}</span>
            </a>
            <a href={baseGroupe} className="d-group-tab" style={{ textDecoration: 'none' }}>
              <IconeGroupes className="icone-sm" />
              <span>{t('groupe_nav.apercu')}</span>
            </a>
            <a href={agenda} className="d-group-tab is-active" style={{ textDecoration: 'none' }} aria-current="page">
              <IconeCalendrier className="icone-sm" />
              <span>{t('groupe_nav.agenda')}</span>
            </a>
            <a href={`${baseGroupe}/listes`} className="d-group-tab" style={{ textDecoration: 'none' }}>
              <IconeListe className="icone-sm" />
              <span>{t('groupe_nav.listes')}</span>
            </a>
            <a href={`${baseGroupe}/sondages`} className="d-group-tab" style={{ textDecoration: 'none' }}>
              <IconeSondage className="icone-sm" />
              <span>{t('groupe_nav.sondages')}</span>
            </a>
            <a href={`${baseGroupe}/depenses`} className="d-group-tab" style={{ textDecoration: 'none' }}>
              <IconeRecu className="icone-sm" />
              <span>{t('groupe_nav.depenses')}</span>
            </a>
            <a href={`${baseGroupe}/fils`} className="d-group-tab" style={{ textDecoration: 'none' }}>
              <IconeMessage className="icone-sm" />
              <span>{t('groupe_nav.fils')}</span>
            </a>
            {groupe?.fonctionnalites.photos === true && (
              <a href={`${baseGroupe}/albums`} className="d-group-tab" style={{ textDecoration: 'none' }}>
                <IconeCamera className="icone-sm" />
                <span>{t('groupe_nav.photos')}</span>
              </a>
            )}
          </nav>

          <Erreur message={erreur} />
          <Erreur message={erreurAlbums} />

          <div className="d-event-layout">
            <div className="d-col-stack">
              <section className="d-hero-event">
                <div
                  className="d-hero-banner"
                  style={{
                    background:
                      'linear-gradient(135deg, var(--primaire) 0%, var(--accent-agenda) 55%, var(--primaire-degrade) 100%)',
                  }}
                >
                  <div className="d-hero-top">
                    <span className="d-glass-chip">
                      <span className="d-group-dot" aria-hidden="true" />
                      <span>{groupe?.name ?? t('nav.groupe')}</span>
                    </span>
                    <div className="flex gap-2">
                      {annule && (
                        <span role="status" className="badge badge-negatif">
                          {t('agenda.annule')}
                        </span>
                      )}
                      {boutonAlbum}
                    </div>
                  </div>
                  <div>
                    <h2 className="d-hero-title">{evenement.title}</h2>
                    <div className="d-hero-meta">
                      <span>
                        <IconeCalendrier className="icone-sm" />{' '}
                        <time dateTime={evenement.starts_at}>{libelleDateHoraire(evenement)}</time>
                        {!evenement.all_day && ` (${t('agenda.heure_de', { fuseau: evenement.time_zone })})`}
                      </span>
                      {evenement.location_name !== null && (
                        <span>
                          <IconeLieu className="icone-sm" /> {evenement.location_name}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="d-hero-body">
                  {evenement.description !== null && (
                    <p className="text-sm">
                      <TexteAvecLiens texte={evenement.description} />
                    </p>
                  )}
                  <div className="evenement-details-liste">
                    {evenement.location_address !== null && (
                      <p className="text-xs text-muted">
                        <a href={lienCarte(evenement.location_address)} target="_blank" rel="noopener noreferrer">
                          {evenement.location_address}
                          <span className="sr-only">
                            {' '}
                            {t('evenement.adresse_carte')} {t('commun.nouvel_onglet')}
                          </span>
                        </a>
                      </p>
                    )}
                    {evenement.arrival_note !== null && (
                      <p className="text-xs">{t('evenement.arrivee', { note: evenement.arrival_note })}</p>
                    )}
                    {evenement.capacity !== null && (
                      <p className="text-xs">
                        {t(cleAccord('evenement.capacite', evenement.capacity), { n: String(evenement.capacity) })}
                      </p>
                    )}
                    {evenement.source_date_poll_id !== null && (
                      <p className="text-xs">
                        <a
                          href={`#/groupe/${encodeURIComponent(groupId)}/sondage/${encodeURIComponent(evenement.source_date_poll_id)}`}
                        >
                          {t('evenement.sondage_origine')}
                        </a>
                      </p>
                    )}
                  </div>
                  {evenement.peut_modifier && (
                    <div className="flex gap-2" style={{ flexWrap: 'wrap', paddingTop: '0.25rem' }}>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEdition(true)}>
                        {t('evenement.modifier')}
                      </button>
                      {!annule && (
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => setAnnulationOuverte(true)}>
                          {t('evenement.annuler')}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={action.enCours}
                        onClick={() => setCorbeilleOuverte(true)}
                      >
                        {t('evenement.mettre_corbeille')}
                      </button>
                    </div>
                  )}
                </div>
              </section>

              <section className="d-carte">
                <div className="d-carte-head">
                  <h3 className="d-carte-title">
                    <IconeCoche className="icone-sm" />
                    <span>{t('presence.titre')}</span>
                  </h3>
                  <span className="badge badge-primary">
                    {t(cleAccord('presence.n_attendus', presences.compteurs.attendus), {
                      n: String(presences.compteurs.attendus),
                    })}
                  </span>
                </div>

                {annule ? (
                  <p className="discret">{t('presence.evenement_annule')}</p>
                ) : (
                  <div className="form-stack">
                    <div className="d-rsvp-seg" role="group" aria-label={t('presence.titre')}>
                      {REPONSES.map((r) => {
                        const actif = choix === r;
                        const classeEtat =
                          r === 'yes' && actif
                            ? ' is-going'
                            : r === 'maybe' && actif
                              ? ' is-maybe'
                              : r === 'no' && actif
                                ? ' is-declined'
                                : '';
                        return (
                          <button
                            key={r}
                            type="button"
                            className={`d-rsvp-btn${classeEtat}`}
                            aria-pressed={actif}
                            disabled={reponse.enCours}
                            onClick={() => enregistrerReponse(reponse, r, invites, commentaire)}
                          >
                            {r === 'yes' && <IconeCoche className="icone-sm" />}
                            <span>{t(`presence.${r}` as const)}</span>
                          </button>
                        );
                      })}
                    </div>
                    <p role="status" className="text-xs text-muted">
                      {reponse.enCours
                        ? t('commun.enregistrement')
                        : reponseEnregistree && choix !== null
                          ? `${t('presence.titre')} : ${t(`presence.${choix}` as const)}`
                          : ''}
                    </p>
                    {choix === 'no' ? (
                      <BoiteExcuseAbsence
                        key={evenement.ma_presence?.comment ?? ''}
                        valeurInitiale={commentaire}
                        enCours={reponse.enCours}
                        enregistree={reponseEnregistree}
                        onEnregistrer={(raison) => {
                          setCommentaire(raison);
                          enregistrerReponse(reponse, 'no', '0', raison);
                        }}
                      />
                    ) : (
                      <form
                        className="form-stack"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (choix !== null) enregistrerReponse(reponse, choix, invites, commentaire);
                        }}
                      >
                        <div className="form-row">
                          <label className="form-field">
                            <span className="form-label">{t('presence.invites')}</span>
                            <input
                              type="number"
                              inputMode="numeric"
                              min={0}
                              max={20}
                              value={invites}
                              aria-describedby="aide-invites"
                              onChange={(e) => setInvites(e.target.value)}
                            />
                            <small id="aide-invites" className="form-help">
                              {t('presence.invites_max')}
                            </small>
                          </label>
                          <label className="form-field">
                            <span className="form-label">{t('presence.commentaire')}</span>
                            <input
                              type="text"
                              value={commentaire}
                              maxLength={500}
                              onChange={(e) => setCommentaire(e.target.value)}
                            />
                          </label>
                        </div>
                        <div className="flex-between">
                          <span className="text-xxs text-muted">{t('presence.invites_max')}</span>
                          <button
                            type="submit"
                            className="btn btn-secondary btn-sm"
                            disabled={choix === null || reponse.enCours}
                          >
                            {reponse.enCours ? t('commun.enregistrement') : t('presence.enregistrer')}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                <div className="d-rsvp-summary-grid">
                  <div className="d-rsvp-stat">
                    <strong style={{ color: 'var(--accent-positif-texte)' }}>{presences.compteurs.yes}</strong>
                    <span>{t('presence.yes')}</span>
                  </div>
                  <div className="d-rsvp-stat">
                    <strong style={{ color: 'var(--accent-photos-texte)' }}>{presences.compteurs.maybe}</strong>
                    <span>{t('presence.maybe')}</span>
                  </div>
                  <div className="d-rsvp-stat">
                    <strong style={{ color: 'var(--accent-negatif-texte)' }}>{presences.compteurs.no}</strong>
                    <span>{t('presence.no_court')}</span>
                  </div>
                  <div className="d-rsvp-stat">
                    <strong>{presences.compteurs.sans_reponse}</strong>
                    <span>{t('presence.sans_reponse', { n: String(presences.compteurs.sans_reponse) })}</span>
                  </div>
                </div>

                {(presences.reponses.length > 0 || presences.sans_reponse.length > 0) && (
                  <div className="d-rsvp-member-list">
                    {presences.reponses.map((r) => (
                      <div key={r.membership_id} className="d-rsvp-member">
                        <div className="d-rsvp-member-info">
                          <span className="avatar avatar-sm" aria-hidden="true">
                            {initialesDe(r.display_name)}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <strong className="text-sm">
                              {r.display_name}
                              {r.guests_count > 0
                                ? ` ${t(cleAccord('presence.plus_invites', r.guests_count), { n: String(r.guests_count) })}`
                                : ''}
                            </strong>
                            {r.comment !== null && (
                              <div className="text-xs text-muted" style={{ marginTop: '0.15rem' }}>
                                {r.status === 'no' ? t('presence.excuse_citation', { raison: r.comment }) : `« ${r.comment} »`}
                              </div>
                            )}
                          </div>
                        </div>
                        <span
                          className={`badge ${
                            r.status === 'yes'
                              ? 'badge-positif'
                              : r.status === 'maybe'
                                ? 'badge-photos'
                                : 'badge-negatif'
                          }`}
                        >
                          {t(`presence.${r.status}` as const)}
                        </span>
                      </div>
                    ))}
                    {presences.sans_reponse.map((m) => (
                      <div key={m.membership_id} className="d-rsvp-member" style={{ opacity: 0.78 }}>
                        <div className="d-rsvp-member-info">
                          <span className="avatar avatar-sm" aria-hidden="true">
                            {initialesDe(m.display_name)}
                          </span>
                          <div>
                            <strong className="text-sm">{m.display_name}</strong>
                          </div>
                        </div>
                        <span className="badge">{t('tableau.statut_aucun')}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {carteOrganisateurs}
            </div>

            <div className="d-event-right-sticky">
              <div className="segmented" role="tablist" aria-label={evenement.title}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={ongletEvenement === 'infos'}
                  className={`seg-btn${ongletEvenement === 'infos' ? ' is-active' : ''}`}
                  onClick={() => setOngletEvenement('infos')}
                >
                  <IconeMessage className="icone-sm" />
                  <span>{t('evenement.onglet_discussion')}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={ongletEvenement === 'taches'}
                  className={`seg-btn${ongletEvenement === 'taches' ? ' is-active' : ''}`}
                  onClick={() => setOngletEvenement('taches')}
                >
                  <IconeCoche className="icone-sm" />
                  <span>{t('evenement.onglet_taches_court')}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={ongletEvenement === 'depenses'}
                  className={`seg-btn${ongletEvenement === 'depenses' ? ' is-active' : ''}`}
                  onClick={() => setOngletEvenement('depenses')}
                >
                  <IconeRecu className="icone-sm" />
                  <span>{t('evenement.onglet_depenses')}</span>
                </button>
              </div>

              {ongletEvenement === 'infos' &&
                (evenement.thread_id !== null ? (
                  <div className="d-chat-carte">
                    <div className="d-chat-header">
                      <div className="flex gap-2">
                        <IconeMessage className="icone-sm" />
                        <strong className="text-sm">{t('evenement.discussion')}</strong>
                      </div>
                      <a
                        href={`#/groupe/${encodeURIComponent(groupId)}/fil/${encodeURIComponent(evenement.thread_id)}`}
                        className="link-btn"
                        style={{ textDecoration: 'none' }}
                      >
                        <span>{t('evenement.plein_ecran')}</span>
                        <IconeChevronDroit className="icone-sm" />
                      </a>
                    </div>
                    <div className="d-chat-messages">
                      <FilDiscussion key={`${groupId}/${evenement.thread_id}`} groupId={groupId} filId={evenement.thread_id} onLecture={onNotificationsLues} />
                    </div>
                  </div>
                ) : (
                  <div className="d-carte">
                    <div className="empty-state">{t('fil.aucun_message')}</div>
                  </div>
                ))}

              {ongletEvenement === 'taches' && (
                <div className="d-carte">
                  <TachesEvenement groupId={groupId} evenementId={evenement.id} titreEvenement={evenement.title} membres={membres} />
                </div>
              )}

              {ongletEvenement === 'depenses' && (
                <SectionDepenses
                  groupId={groupId}
                  evenementId={evenement.id}
                  peutCloturer={evenement.peut_modifier}
                  membresFournis={membres}
                />
              )}
            </div>
          </div>
        </>
      )}

      <DialogueConfirmation
        ouvert={annulationOuverte}
        titre={t('confirm.evenement.annuler.titre')}
        consequence={t('confirm.evenement.annuler.consequence')}
        reversible={false}
        libelleConfirmer={t('confirm.evenement.annuler.action')}
        // Sans ce libellé, le bouton de refus s'appelle « Annuler » dans un dialogue qui demande
        // d'annuler un événement : cliquer « Annuler » signifierait alors « ne pas annuler ».
        libelleAnnuler={t('confirm.evenement.annuler.garder')}
        danger
        onConfirmer={() => {
          setAnnulationOuverte(false);
          action.lancer(() => agir(() => annulerEvenement(groupId, evenement.id))).catch((err: unknown) => setErreur(messageDe(err)));
        }}
        onAnnuler={() => setAnnulationOuverte(false)}
      />
      <DialogueConfirmation
        ouvert={corbeilleOuverte}
        titre={t('confirm.evenement.corbeille.titre', { titre: evenement.title })}
        consequence={t('confirm.evenement.corbeille.consequence')}
        reversible
        libelleConfirmer={t('confirm.evenement.corbeille.action')}
        danger
        onConfirmer={() => {
          setCorbeilleOuverte(false);
          setErreur(null);
          action
            .lancer(() =>
              mettreEvenementALaCorbeille(groupId, evenement.id).then(() => {
                window.location.hash = agenda;
              }),
            )
            .catch((err: unknown) => setErreur(messageDe(err)));
        }}
        onAnnuler={() => setCorbeilleOuverte(false)}
      />
      <DialogueConfirmation
        ouvert={aRetirer !== null}
        titre={t('confirm.organisateurs.retirer.titre', { nom: aRetirer?.nom ?? '' })}
        consequence={t('confirm.organisateurs.retirer.consequence')}
        reversible
        libelleConfirmer={t('confirm.organisateurs.retirer.action')}
        danger={false}
        onConfirmer={() => {
          const cible = aRetirer;
          setARetirer(null);
          if (cible === null) return;
          action.lancer(() => agir(() => retirerOrganisateur(groupId, evenement.id, cible.id))).catch((err: unknown) => setErreur(messageDe(err)));
        }}
        onAnnuler={() => setARetirer(null)}
      />
    </section>
  );
}
