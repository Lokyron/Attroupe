import { useEffect, useId, useRef, useState } from 'react';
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
import { Erreur, messageDe } from './Erreur';
import { IconeCalendrier, IconeLieu } from './Icones';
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
      readonly titre: string;
      readonly horaire: string;
      readonly lieu: string | null;
      readonly lienComplet: string;
    };

const REPONSES: readonly ReponsePresence[] = ['yes', 'maybe', 'no'];

/**
 * Aperçu rapide d'un événement en superposition (`<dialog>`), pour consulter les détails
 * et répondre en 1 clic sans quitter le calendrier (vues mois, semaine ou liste).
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
  const idTitre = useId();
  const [detail, setDetail] = useState<DetailEvenement | null>(null);
  const [presences, setPresences] = useState<Presences | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoiRsvp, setEnvoiRsvp] = useState(false);

  useEffect(() => {
    const el = dialogue.current;
    if (el === null) return;
    if (cible !== null && !el.open) {
      el.showModal();
    } else if (cible === null && el.open) {
      el.close();
    }
  }, [cible]);

  useEffect(() => {
    setDetail(null);
    setPresences(null);
    setErreur(null);
    if (cible === null || cible.sorte !== 'groupe') return;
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

  const envoyerReponse = async (statut: ReponsePresence): Promise<void> => {
    if (cible === null || cible.sorte !== 'groupe' || envoiRsvp) return;
    setEnvoiRsvp(true);
    setErreur(null);
    try {
      const maj = await repondre(cible.groupId, cible.eventId, {
        status: statut,
        guests_count: detail?.ma_presence?.guests_count ?? 0,
        comment: detail?.ma_presence?.comment ?? null,
      });
      setDetail(maj);
      setPresences(await lirePresences(cible.groupId, cible.eventId));
      onRsvpChange?.();
    } catch (err: unknown) {
      setErreur(messageDe(err));
    } finally {
      setEnvoiRsvp(false);
    }
  };

  const titre = detail?.title ?? cible?.titre ?? '';
  const lieu = detail?.location_name ?? cible?.lieu ?? null;
  const adresse = detail?.location_address ?? null;
  const description = detail?.description ?? null;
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
                <span className="pilule pilule-perso">{t('tableau.badge_perso')}</span>
              )}
              {annule && <span className="pilule pilule-statut-no">{t('agenda.annule')}</span>}
            </div>
            <button type="button" className="bouton-icone-discret" aria-label={t('apercu.fermer')} onClick={onFermer}>
              {t('liste.croix')}
            </button>
          </div>

          <h2 id={idTitre} className="apercu-evenement-titre">
            {titre}
          </h2>

          <div className="apercu-evenement-infos">
            <p className="apercu-evenement-ligne">
              <IconeCalendrier className="icone-mini" />
              <span>{cible.horaire}</span>
            </p>
            {lieu !== null && (
              <p className="apercu-evenement-ligne">
                <IconeLieu className="icone-mini" />
                <span>{lieu}{adresse !== null ? ` — ${adresse}` : ''}</span>
              </p>
            )}
          </div>

          {description !== null && (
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
            </div>
          )}

          <div className="apercu-evenement-actions">
            <a href={cible.lienComplet} className="bouton-secondaire" onClick={onFermer}>
              {t('apercu.ouvrir_complet')}
            </a>
            <button type="button" className="bouton-primaire" onClick={onFermer}>
              {t('apercu.fermer')}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
