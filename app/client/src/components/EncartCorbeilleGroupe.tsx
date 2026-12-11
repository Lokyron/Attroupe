import { useMemo, useState } from 'react';
import {
  listerCorbeilleGroupe,
  restaurerElementCorbeille,
  supprimerElementDefinitivement,
  viderCorbeilleGroupe,
  type CorbeilleGroupe,
  type TypeElementCorbeille,
} from '../api/corbeille';
import type { Membre, Role } from '../api/groupes';
import { useLecture } from '../hooks/useLecture';
import { useSoumission } from '../hooks/useSoumission';
import { t, type CleTexte } from '../i18n';
import { exposantIntl, formaterMontantExposant } from '../lib/montants';
import { cleAccord } from '../lib/pluriel';
import { ChargementPage, SqueletteListe } from './ChargementPage';
import { DialogueConfirmation } from './DialogueConfirmation';
import { Erreur, messageDe } from './Erreur';
import { IconePoubelle } from './Icones';

const DUREE_RETENTION_JOURS = 30;

const LIBELLES_TYPES: Readonly<Record<TypeElementCorbeille, CleTexte>> = {
  evenement: 'corbeille.type_evenement',
  liste: 'corbeille.type_liste',
  article: 'corbeille.type_article',
  tache: 'corbeille.type_tache',
  depense: 'corbeille.type_depense',
  remboursement: 'corbeille.type_remboursement',
  sondage: 'corbeille.type_sondage',
  album: 'corbeille.type_album',
};

interface ElementCorbeilleVue {
  readonly type: TypeElementCorbeille;
  readonly id: string;
  readonly titre: string;
  readonly detail: string | null;
  readonly deleted_at: string;
  readonly jours_restants: number;
}

type ConfirmationCorbeille =
  | { readonly genre: 'supprimer_element'; readonly element: ElementCorbeilleVue }
  | { readonly genre: 'vider' };

function formaterDateHeure(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function formaterMontantSur(minor: number, code: string): string {
  try {
    return formaterMontantExposant(minor, code, exposantIntl(code));
  } catch {
    return `${(minor / 100).toFixed(2)} ${code}`;
  }
}

function aplatirCorbeille(corbeille: CorbeilleGroupe, membres: readonly Membre[]): ElementCorbeilleVue[] {
  const noms = new Map(membres.map((m) => [m.id, m.display_name]));
  const resultat: ElementCorbeilleVue[] = [];

  for (const e of corbeille.evenements) {
    resultat.push({
      type: 'evenement',
      id: e.id,
      titre: e.title,
      detail: null,
      deleted_at: e.deleted_at,
      jours_restants: e.jours_restants,
    });
  }
  for (const l of corbeille.listes) {
    resultat.push({
      type: 'liste',
      id: l.id,
      titre: l.title,
      detail: null,
      deleted_at: l.deleted_at,
      jours_restants: l.jours_restants,
    });
  }
  for (const a of corbeille.articles) {
    resultat.push({
      type: 'article',
      id: a.id,
      titre: a.quantity !== null ? `${a.label} (${a.quantity})` : a.label,
      detail: null,
      deleted_at: a.deleted_at,
      jours_restants: a.jours_restants,
    });
  }
  for (const tache of corbeille.taches) {
    resultat.push({
      type: 'tache',
      id: tache.id,
      titre: tache.title,
      detail: null,
      deleted_at: tache.deleted_at,
      jours_restants: tache.jours_restants,
    });
  }
  for (const d of corbeille.depenses) {
    resultat.push({
      type: 'depense',
      id: d.id,
      titre: d.label,
      detail: formaterMontantSur(d.amount_minor, d.currency_code),
      deleted_at: d.deleted_at,
      jours_restants: d.jours_restants,
    });
  }
  for (const r of corbeille.remboursements) {
    const de = noms.get(r.from_membership_id);
    const vers = noms.get(r.to_membership_id);
    resultat.push({
      type: 'remboursement',
      id: r.id,
      titre:
        de !== undefined && vers !== undefined
          ? t('corbeille.titre_remboursement_noms', { de, vers })
          : t('corbeille.titre_remboursement'),
      detail: formaterMontantSur(r.amount_minor, r.currency_code),
      deleted_at: r.deleted_at,
      jours_restants: r.jours_restants,
    });
  }
  for (const s of corbeille.sondages) {
    resultat.push({
      type: 'sondage',
      id: s.id,
      titre: s.title,
      detail: null,
      deleted_at: s.deleted_at,
      jours_restants: s.jours_restants,
    });
  }
  for (const alb of corbeille.albums) {
    resultat.push({
      type: 'album',
      id: alb.id,
      titre: alb.title,
      detail: null,
      deleted_at: alb.deleted_at,
      jours_restants: alb.jours_restants,
    });
  }

  resultat.sort((a, b) => {
    if (a.deleted_at !== b.deleted_at) return b.deleted_at.localeCompare(a.deleted_at);
    return b.id.localeCompare(a.id);
  });
  return resultat;
}

/** Corbeille du groupe : consultation et restauration pour tous les membres actifs, purge définitive pour les administrateurs. */
export function EncartCorbeilleGroupe({
  groupId,
  monRole,
  archive = false,
  membres = [],
  onAction,
}: {
  groupId: string;
  monRole: Role;
  archive?: boolean;
  membres?: readonly Membre[];
  onAction?: () => void;
}) {
  const { donnees, etat, erreur: erreurLecture, recharger, rafraichir } = useLecture(
    () => listerCorbeilleGroupe(groupId),
    [groupId],
  );
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [cibleRestauration, setCibleRestauration] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<ConfirmationCorbeille | null>(null);
  const soumission = useSoumission();

  const elements = useMemo(
    () => (donnees === null ? [] : aplatirCorbeille(donnees, membres)),
    [donnees, membres],
  );
  const admin = monRole === 'admin';

  const restaurer = (item: ElementCorbeilleVue): void => {
    const cleCible = `${item.type}:${item.id}`;
    soumission
      .lancer(async () => {
        setErreur(null);
        setInfo(null);
        setCibleRestauration(cleCible);
        try {
          await restaurerElementCorbeille(groupId, item.type, item.id);
          setInfo(t('corbeille.restaure', { titre: item.titre }));
          rafraichir();
          onAction?.();
        } finally {
          setCibleRestauration(null);
        }
      })
      .catch((err: unknown) => setErreur(messageDe(err)));
  };

  const confirmerAction = (): void => {
    const courante = confirmation;
    setConfirmation(null);
    if (courante === null) return;
    setErreur(null);
    setInfo(null);
    if (courante.genre === 'supprimer_element') {
      const { element } = courante;
      soumission
        .lancer(async () => {
          await supprimerElementDefinitivement(groupId, element.type, element.id);
          setInfo(t('corbeille.supprime_definitivement', { titre: element.titre }));
          rafraichir();
          onAction?.();
        })
        .catch((err: unknown) => setErreur(messageDe(err)));
    } else {
      soumission
        .lancer(async () => {
          await viderCorbeilleGroupe(groupId);
          setInfo(t('corbeille.videe'));
          rafraichir();
          onAction?.();
        })
        .catch((err: unknown) => setErreur(messageDe(err)));
    }
  };

  return (
    <section className="carte" aria-labelledby={`titre-corbeille-${groupId}`}>
      <div className="carte-entete">
        <h3 id={`titre-corbeille-${groupId}`} className="widget-titre">
          <IconePoubelle className="widget-titre-icone icone-rose" />
          <span>{t('corbeille.titre')}</span>
        </h3>
        <div className="barre-compacte">
          {etat === 'pret' && (
            <span className="pilule">
              {t(cleAccord('corbeille.compteur', elements.length), { n: String(elements.length) })}
            </span>
          )}
          {admin && !archive && elements.length > 0 && (
            <button
              type="button"
              className="bouton-compact bouton-danger-discret"
              disabled={soumission.enCours}
              onClick={() => setConfirmation({ genre: 'vider' })}
            >
              {t('corbeille.vider')}
            </button>
          )}
        </div>
      </div>

      <p className="texte-doux">{t('corbeille.aide')}</p>

      {archive && (
        <p role="status" className="message-avertissement">
          {t('corbeille.archive_avertissement')}
        </p>
      )}

      <Erreur message={erreur} />
      {etat === 'pret' && <Erreur message={erreurLecture} onReessayer={rafraichir} />}
      {info !== null && (
        <p role="status" className="message-succes">
          {info}
        </p>
      )}

      <ChargementPage etat={etat} erreur={erreurLecture} onReessayer={recharger} squelette={<SqueletteListe lignes={2} />}>
        {elements.length === 0 ? (
          <p className="discret">{t('corbeille.vide')}</p>
        ) : (
          <ul className="liste-elements">
            {elements.map((item) => {
              const cle = `${item.type}:${item.id}`;
              const enRestauration = soumission.enCours && cibleRestauration === cle;
              const classeDelai = item.jours_restants <= 3 ? 'pilule pilule-statut-no' : 'pilule pilule-neutre';
              return (
                <li key={cle} className="ligne ligne-pile">
                  <div className="ligne-principale">
                    <div className="ligne-badges">
                      <span className="pilule">{t(LIBELLES_TYPES[item.type])}</span>
                      <span className={classeDelai}>
                        {t(cleAccord('corbeille.jours_restants', item.jours_restants), {
                          n: String(item.jours_restants),
                          total: String(DUREE_RETENTION_JOURS),
                        })}
                      </span>
                    </div>
                    <span className="ligne-titre">{item.titre}</span>
                    {item.detail !== null && <span className="ligne-meta">{item.detail}</span>}
                    <time className="ligne-meta" dateTime={item.deleted_at}>
                      {t('corbeille.supprime_le', { date: formaterDateHeure(item.deleted_at) })}
                    </time>
                  </div>
                  {!archive && (
                    <div className="barre-compacte">
                      <button
                        type="button"
                        className="bouton-compact"
                        aria-label={`${t('corbeille.restaurer')} ${item.titre}`}
                        disabled={soumission.enCours}
                        onClick={() => restaurer(item)}
                      >
                        {enRestauration ? t('corbeille.restauration_en_cours') : t('corbeille.restaurer')}
                      </button>
                      {admin && (
                        <button
                          type="button"
                          className="bouton-compact bouton-danger-discret"
                          aria-label={`${t('corbeille.supprimer_definitivement')} ${item.titre}`}
                          disabled={soumission.enCours}
                          onClick={() => setConfirmation({ genre: 'supprimer_element', element: item })}
                        >
                          {t('corbeille.supprimer_definitivement')}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </ChargementPage>

      <DialogueConfirmation
        ouvert={confirmation !== null}
        titre={
          confirmation?.genre === 'supprimer_element'
            ? t('confirm.corbeille.supprimer_element.titre', { titre: confirmation.element.titre })
            : t('confirm.corbeille.vider.titre')
        }
        consequence={
          confirmation?.genre === 'supprimer_element'
            ? t('confirm.corbeille.supprimer_element.consequence')
            : t(cleAccord('confirm.corbeille.vider.consequence', elements.length), { n: String(elements.length) })
        }
        reversible={false}
        libelleConfirmer={
          confirmation?.genre === 'supprimer_element'
            ? t('confirm.corbeille.supprimer_element.action')
            : t('confirm.corbeille.vider.action')
        }
        danger
        onConfirmer={confirmerAction}
        onAnnuler={() => setConfirmation(null)}
      />
    </section>
  );
}
