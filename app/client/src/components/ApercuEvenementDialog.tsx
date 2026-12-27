import { useEffect, useId, useRef, useState } from 'react';
import { lireCreneauPersonnel, type CreneauPersonnel } from '../api/agenda-personnel';
import {
  lireEvenement,
  lirePresences,
  repondre,
  type DetailEvenement,
  type Presences,
  type ReponsePresence,
} from '../api/evenements';
import { t } from '../i18n';
import { cleAccord } from '../lib/pluriel';
import { BoiteExcuseAbsence } from './BoiteExcuseAbsence';
import { Erreur, messageDe } from './Erreur';
import { FormulaireEvenement } from './FormulaireEvenement';
import { IconeCalendrier, IconeLieu, IconeUtilisateur } from './Icones';
import { TexteAvecLiens } from './TexteAvecLiens';

export type ApercuCible =
  | {
      readonly sorte: 'groupe';
      readonly groupId: string;
      readonly eventId: string;
      readonly titre: string;
      readonly nomGroupe?: string | undefined;
      readonly horaire: string;
      readonly lieu: string | null;
      readonly lienComplet: string;
    }
  | {
      readonly sorte: 'perso';
      readonly creneauId?: string | undefined;
      readonly creneau?: CreneauPersonnel | undefined;
      readonly titre: string;
      readonly horaire: string;
      readonly lieu: string | null;
      readonly description?: string | null | undefined;
      readonly fuseau?: string | undefined;
      readonly sourceImportee?: boolean | undefined;
      readonly nomMembre?: string | undefined;
      readonly lienComplet: string | null;
    };

const REPONSES: readonly ReponsePresence[] = ['yes', 'maybe', 'no'];

/**
 * Aperçu rapide d'un événement en superposition (`<dialog>`), utilisable depuis n'importe quel endroit
 * (accueil, agenda semaine/mois/liste) : consultation complète, réponse en 1 clic, modification sur place
 * et accès à la page complète. Gère le bouton Retour du navigateur pour rester à l'endroit d'origine.
 */
export function ApercuEvenementDialog({
  cible,
  onFermer,
  onRsvpChange,
}: {
  cible: ApercuCible | null;
  onFermer: () => void;
  onRsvpChange?: (() => void) | undefined;
}) {
  const dialogue = useRef<HTMLDialogElement>(null);
  const entreeHistoriquePosee = useRef(false);
  const fermeParPopstate = useRef(false);
  const idTitre = useId();
  const [detail, setDetail] = useState<DetailEvenement | null>(null);
  const [creneauPerso, setCreneauPerso] = useState<CreneauPersonnel | null>(null);
  const [presences, setPresences] = useState<Presences | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoiRsvp, setEnvoiRsvp] = useState(false);
  const [excuseOuverte, setExcuseOuverte] = useState(false);
  const [excuseEnregistree, setExcuseEnregistree] = useState(false);
  const [edition, setEdition] = useState(false);

  useEffect(() => {
    const el = dialogue.current;
    if (el === null) return;
    if (cible !== null && !el.open) {
      fermeParPopstate.current = false;
      el.showModal();
      window.history.pushState({ apercuEvenement: true }, '');
      entreeHistoriquePosee.current = true;
    } else if (cible === null && el.open) {
      el.close();
      if (entreeHistoriquePosee.current && !fermeParPopstate.current) {
        const etat = window.history.state as { apercuEvenement?: boolean } | null;
        if (etat?.apercuEvenement === true) {
          window.history.back();
        }
      }
      entreeHistoriquePosee.current = false;
      fermeParPopstate.current = false;
    }
  }, [cible]);

  useEffect(() => {
    if (cible === null) return;
    const surPopstate = (): void => {
      if (entreeHistoriquePosee.current) {
        fermeParPopstate.current = true;
        entreeHistoriquePosee.current = false;
        onFermer();
      }
    };
    window.addEventListener('popstate', surPopstate);
    return () => window.removeEventListener('popstate', surPopstate);
  }, [cible, onFermer]);

  useEffect(() => {
    setDetail(null);
    setCreneauPerso(null);
    setPresences(null);
    setErreur(null);
    setExcuseOuverte(false);
    setExcuseEnregistree(false);
    setEdition(false);
    if (cible === null) return;
    if (cible.sorte === 'perso') {
      if (cible.creneau !== undefined) {
        setCreneauPerso(cible.creneau);
        return;
      }
      if (cible.creneauId === undefined) return;
      let abandonne = false;
      lireCreneauPersonnel(cible.creneauId)
        .then((c) => {
          if (!abandonne) setCreneauPerso(c);
        })
        .catch((err: unknown) => {
          if (!abandonne) setErreur(messageDe(err));
        });
      return () => {
        abandonne = true;
      };
    }
    let abandonne = false;
    Promise.all([lireEvenement(cible.groupId, cible.eventId), lirePresences(cible.groupId, cible.eventId)])
      .then(([d, p]) => {
        if (!abandonne) {
          setDetail(d);
          setPresences(p);
        }
      })
      .catch((err: unknown) => {
        if (!abandonne) setErreur(messageDe(err));
      });
    return () => {
      abandonne = true;
    };
  }, [cible]);

  const envoyerReponse = async (statut: ReponsePresence, raison?: string): Promise<void> => {
    if (cible === null || cible.sorte !== 'groupe' || envoiRsvp) return;
    setEnvoiRsvp(true);
    setErreur(null);
    setExcuseEnregistree(false);
    try {
      const commentaire =
        raison !== undefined
          ? raison === ''
            ? null
            : raison
          : (detail?.ma_presence?.comment ?? null);
      const maj = await repondre(cible.groupId, cible.eventId, {
        status: statut,
        guests_count: statut === 'no' ? 0 : (detail?.ma_presence?.guests_count ?? 0),
        comment: commentaire,
      });
      setDetail(maj);
      setPresences(await lirePresences(cible.groupId, cible.eventId));
      if (raison !== undefined) {
        setExcuseEnregistree(true);
      } else {
        setExcuseOuverte(statut === 'no');
      }
      onRsvpChange?.();
    } catch (err: unknown) {
      setErreur(messageDe(err));
    } finally {
      setEnvoiRsvp(false);
    }
  };

  const ouvrirPageComplete = (): void => {
    if (cible === null || cible.lienComplet === null) return;
    // Navigation directe vers la page complète : on ne déclenche pas `history.back()`, sinon cela annulerait le changement de hash.
    entreeHistoriquePosee.current = false;
    const lien = cible.lienComplet;
    onFermer();
    window.location.hash = lien;
  };

  const titre =
    detail?.title ??
    (creneauPerso !== null ? (creneauPerso.title === '' ? t('agenda_perso.sans_titre') : creneauPerso.title) : (cible?.titre ?? ''));
  const lieu = detail?.location_name ?? creneauPerso?.location_name ?? cible?.lieu ?? null;
  const adresse = detail?.location_address ?? null;
  const arrivee = detail?.arrival_note ?? null;
  const capacite = detail?.capacity ?? null;
  const description = detail?.description ?? creneauPerso?.description ?? (cible?.sorte === 'perso' ? (cible.description ?? null) : null);
  const fuseauPerso =
    creneauPerso !== null ? (creneauPerso.all_day ? undefined : creneauPerso.time_zone) : cible?.sorte === 'perso' ? cible.fuseau : undefined;
  const sourceImportee =
    creneauPerso !== null
      ? creneauPerso.calendar_source_id !== null
      : cible?.sorte === 'perso'
        ? cible.sourceImportee
        : undefined;
  const annule = detail?.status === 'cancelled';
  const monStatut = detail?.ma_presence?.status ?? null;

  return (
    <dialog
      ref={dialogue}
      className="apercu-evenement-dialog"
      aria-modal="true"
      aria-labelledby={idTitre}
      onCancel={(e) => {
        e.preventDefault();
        onFermer();
      }}
      onClose={() => {
        if (cible !== null) onFermer();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onFermer();
      }}
    >
      {cible !== null && (
        <div className="apercu-evenement-corps">
          <div className="apercu-evenement-haut">
            <div className="ligne-badges">
              {cible.sorte === 'groupe' ? (
                cible.nomGroupe !== undefined && <span className="pilule pilule-agenda">{cible.nomGroupe}</span>
              ) : (
                <span className="pilule pilule-perso">{cible.nomMembre ?? t('tableau.badge_perso')}</span>
              )}
              {annule && <span className="pilule pilule-statut-no">{t('agenda.annule')}</span>}
            </div>
            <div className="barre-compacte">
              {cible.sorte === 'groupe' && detail?.peut_modifier === true && !edition && (
                <button type="button" className="bouton-compact" onClick={() => setEdition(true)}>
                  {t('evenement.modifier')}
                </button>
              )}
              <button type="button" className="bouton-icone-discret" aria-label={t('apercu.fermer')} onClick={onFermer}>
                {t('liste.croix')}
              </button>
            </div>
          </div>

          {edition && cible.sorte === 'groupe' && detail !== null ? (
            <>
              <h2 id={idTitre} className="apercu-evenement-titre">
                {t('evenement_form.titre_modification')}
              </h2>
              <FormulaireEvenement
                groupId={cible.groupId}
                fuseauParDefaut={detail.time_zone}
                initial={detail}
                onEnregistre={(maj) => {
                  setDetail(maj);
                  setEdition(false);
                  onRsvpChange?.();
                }}
                onAnnule={() => setEdition(false)}
              />
            </>
          ) : (
            <>
              <h2 id={idTitre} className="apercu-evenement-titre">
                {titre}
              </h2>

              <div className="apercu-evenement-infos">
                {detail !== null && (
                  <p className="apercu-evenement-ligne">
                    <IconeUtilisateur className="icone-mini" />
                    <span>{t('evenement.organise_par', { nom: detail.auteur.display_name })}</span>
                  </p>
                )}
                <p className="apercu-evenement-ligne">
                  <IconeCalendrier className="icone-mini" />
                  <span>{cible.horaire}</span>
                  {fuseauPerso !== undefined && <span className="discret ligne-meta">{t('agenda.heure_de', { fuseau: fuseauPerso })}</span>}
                </p>
                {lieu !== null && (
                  <p className="apercu-evenement-ligne">
                    <IconeLieu className="icone-mini" />
                    <span>
                      {lieu}
                      {adresse !== null ? ` — ${adresse}` : ''}
                    </span>
                  </p>
                )}
                {arrivee !== null && <p className="discret ligne-meta">{t('evenement.arrivee', { note: arrivee })}</p>}
                {capacite !== null && (
                  <p className="discret ligne-meta">{t(cleAccord('evenement.capacite', capacite), { n: String(capacite) })}</p>
                )}
                {sourceImportee !== undefined && (
                  <p className="discret ligne-meta">
                    <strong>{t('agenda_perso.source')}</strong>
                    {t('commun.separateur_tiret')}
                    {sourceImportee ? t('agenda_perso.source_importee') : t('agenda_perso.source_manuelle')}
                  </p>
                )}
              </div>

              {description !== null && description !== '' && (
                <p className="description apercu-evenement-desc">
                  <TexteAvecLiens texte={description} />
                </p>
              )}

              <Erreur message={erreur} />

              {cible.sorte === 'groupe' && !annule && (
                <div className="apercu-evenement-rsvp">
                  <div className="prochain-rsvp-rapide" role="group" aria-label={t('presence.titre')}>
                    {REPONSES.map((r) => (
                      <button
                        key={r}
                        type="button"
                        disabled={envoiRsvp}
                        className={`bouton-rsvp-rapide rsvp-${r}${monStatut === r ? ' actif' : ''}`}
                        onClick={() => void envoyerReponse(r)}
                      >
                        {t(`presence.${r}`)}
                      </button>
                    ))}
                  </div>
                  {presences !== null && (
                    <p className="discret ligne-meta">
                      {t(cleAccord('presence.n_attendus', presences.compteurs.attendus), {
                        n: String(presences.compteurs.attendus),
                      })}
                      {` · ${t('presence.n_yes', { n: String(presences.compteurs.yes) })} · ${t('presence.n_maybe', { n: String(presences.compteurs.maybe) })} · ${t('presence.n_no', { n: String(presences.compteurs.no) })}`}
                    </p>
                  )}
                  {excuseOuverte && monStatut === 'no' && (
                    <BoiteExcuseAbsence
                      valeurInitiale={detail?.ma_presence?.comment ?? ''}
                      enCours={envoiRsvp}
                      enregistree={excuseEnregistree}
                      onEnregistrer={(raison) => envoyerReponse('no', raison)}
                      onFermer={() => setExcuseOuverte(false)}
                    />
                  )}
                </div>
              )}

              <div className="apercu-evenement-actions">
                {cible.lienComplet !== null && (
                  <a
                    href={cible.lienComplet}
                    className="bouton-secondaire"
                    onClick={(e) => {
                      e.preventDefault();
                      ouvrirPageComplete();
                    }}
                  >
                    {t('apercu.ouvrir_complet')}
                  </a>
                )}
                <button type="button" className="bouton-primaire" onClick={onFermer}>
                  {t('apercu.fermer')}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </dialog>
  );
}
