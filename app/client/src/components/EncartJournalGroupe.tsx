import { useCallback, useEffect, useRef, useState } from 'react';
import type { Role } from '../api/groupes';
import { listerJournalGroupe, type EntreeJournal } from '../api/journal';
import type { EtatLecture } from '../hooks/etatsLecture';
import { t, type CleTexte } from '../i18n';
import { ChargementPage, SqueletteListe } from './ChargementPage';
import { Erreur, messageDe } from './Erreur';
import { IconeHorloge } from './Icones';

const TAILLE_PAGE = 25;

const LIBELLES_ACTIONS: Readonly<Record<string, CleTexte>> = {
  'group.updated': 'journal.action_group_updated',
  'group.deleted': 'journal.action_group_deleted',
  'group.restored': 'journal.action_group_restored',
  'member.invited': 'journal.action_member_invited',
  'member.joined': 'journal.action_member_joined',
  'member.role_changed': 'journal.action_member_role_changed',
  'member.removed': 'journal.action_member_removed',
  'member.left': 'journal.action_member_left',
  'event.created': 'journal.action_event_created',
  'event.updated': 'journal.action_event_updated',
  'event.cancelled': 'journal.action_event_cancelled',
  'event.deleted': 'journal.action_event_deleted',
  'event.restored': 'journal.action_event_restored',
  'list.created': 'journal.action_list_created',
  'list.deleted': 'journal.action_list_deleted',
  'list.restored': 'journal.action_list_restored',
  'item.added': 'journal.action_item_added',
  'item.deleted': 'journal.action_item_deleted',
  'item.restored': 'journal.action_item_restored',
  'task.created': 'journal.action_task_created',
  'task.deleted': 'journal.action_task_deleted',
  'task.restored': 'journal.action_task_restored',
  'expense.created': 'journal.action_expense_created',
  'expense.updated': 'journal.action_expense_updated',
  'expense.deleted': 'journal.action_expense_deleted',
  'expense.restored': 'journal.action_expense_restored',
  'settlement.created': 'journal.action_settlement_created',
  'settlement.confirmed': 'journal.action_settlement_confirmed',
  'settlement.deleted': 'journal.action_settlement_deleted',
  'settlement.restored': 'journal.action_settlement_restored',
  'closure.created': 'journal.action_closure_created',
  'closure.deleted': 'journal.action_closure_deleted',
  'poll.created': 'journal.action_poll_created',
  'poll.converted': 'journal.action_poll_converted',
  'poll.deleted': 'journal.action_poll_deleted',
  'poll.restored': 'journal.action_poll_restored',
  'album.created': 'journal.action_album_created',
  'album.deleted': 'journal.action_album_deleted',
  'album.restored': 'journal.action_album_restored',
  'trash.purged': 'journal.action_trash_purged',
  'trash.emptied': 'journal.action_trash_emptied',
};

function libelleAction(action: string): string {
  const cle = LIBELLES_ACTIONS[action];
  return cle !== undefined ? t(cle) : action;
}

function classeBadgeAction(action: string): string {
  if (
    action.endsWith('.deleted') ||
    action.endsWith('.removed') ||
    action.endsWith('.cancelled') ||
    action === 'trash.purged' ||
    action === 'trash.emptied'
  ) {
    return 'pilule pilule-negatif';
  }
  if (
    action.endsWith('.restored') ||
    action.endsWith('.created') ||
    action.endsWith('.joined') ||
    action.endsWith('.confirmed') ||
    action.endsWith('.converted') ||
    action === 'item.added'
  ) {
    return 'pilule pilule-positif';
  }
  return 'pilule pilule-neutre';
}

function formaterDateHeure(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

/** Journal d'activité du groupe : réservé aux administrateurs, paginé par curseur `before`. */
export function EncartJournalGroupe({
  groupId,
  monRole,
  revision = 0,
}: {
  groupId: string;
  monRole: Role;
  revision?: number;
}) {
  const [entrees, setEntrees] = useState<EntreeJournal[]>([]);
  const [etat, setEtat] = useState<EtatLecture>('chargement');
  const [aSuite, setASuite] = useState(false);
  const [chargementSuite, setChargementSuite] = useState(false);
  const [erreurLecture, setErreurLecture] = useState<string | null>(null);
  const [erreurSuite, setErreurSuite] = useState<string | null>(null);
  const generation = useRef(0);
  const groupeCharge = useRef<string | null>(null);

  const chargerPremierePage = useCallback(
    (enPlace: boolean): void => {
      if (monRole !== 'admin') return;
      generation.current += 1;
      const numero = generation.current;
      setErreurSuite(null);
      if (!enPlace) {
        setEtat('chargement');
        setErreurLecture(null);
        setEntrees([]);
        setASuite(false);
        setChargementSuite(false);
      }
      listerJournalGroupe(groupId, { limit: TAILLE_PAGE + 1 })
        .then((recues) => {
          if (numero !== generation.current) return;
          const suite = recues.length > TAILLE_PAGE;
          setEntrees(suite ? recues.slice(0, TAILLE_PAGE) : recues);
          setASuite(suite);
          setEtat('pret');
          setErreurLecture(null);
          groupeCharge.current = groupId;
        })
        .catch((err: unknown) => {
          if (numero !== generation.current) return;
          if (!enPlace) {
            setEtat('erreur');
            setErreurLecture(messageDe(err));
          } else {
            setErreurSuite(messageDe(err));
          }
        });
    },
    [groupId, monRole],
  );

  useEffect(() => {
    if (monRole !== 'admin') return undefined;
    const memeGroupe = groupeCharge.current === groupId && revision > 0;
    chargerPremierePage(memeGroupe);
    return () => {
      generation.current += 1;
    };
  }, [groupId, monRole, revision, chargerPremierePage]);

  if (monRole !== 'admin') return null;

  const chargerPlus = (): void => {
    const dernier = entrees[entrees.length - 1];
    if (dernier === undefined || chargementSuite) return;
    const numero = generation.current;
    setErreurSuite(null);
    setChargementSuite(true);
    const curseur = `${dernier.created_at}|${dernier.id}`;
    listerJournalGroupe(groupId, { limit: TAILLE_PAGE + 1, before: curseur })
      .then((recues) => {
        if (numero !== generation.current) return;
        const suite = recues.length > TAILLE_PAGE;
        const page = suite ? recues.slice(0, TAILLE_PAGE) : recues;
        setEntrees((courantes) => {
          const connues = new Set(courantes.map((e) => e.id));
          return [...courantes, ...page.filter((e) => !connues.has(e.id))];
        });
        setASuite(suite);
        setChargementSuite(false);
      })
      .catch((err: unknown) => {
        if (numero !== generation.current) return;
        setChargementSuite(false);
        setErreurSuite(messageDe(err));
      });
  };

  return (
    <section className="carte" aria-labelledby={`titre-journal-${groupId}`}>
      <div className="carte-entete">
        <h3 id={`titre-journal-${groupId}`} className="widget-titre">
          <IconeHorloge className="widget-titre-icone icone-indigo" />
          <span>{t('journal.titre')}</span>
        </h3>
      </div>

      <p className="texte-doux">{t('journal.aide')}</p>
      <Erreur message={erreurSuite} />

      <ChargementPage
        etat={etat}
        erreur={erreurLecture}
        onReessayer={() => chargerPremierePage(false)}
        squelette={<SqueletteListe lignes={3} />}
      >
        {entrees.length === 0 ? (
          <p className="discret">{t('journal.vide')}</p>
        ) : (
          <>
            <ul className="liste-elements">
              {entrees.map((e) => {
                const acteur =
                  e.actor_display_name !== null && e.actor_display_name.trim() !== ''
                    ? e.actor_display_name
                    : t('journal.acteur_systeme');
                return (
                  <li key={e.id} className="ligne ligne-pile">
                    <div className="ligne-principale">
                      <div className="ligne-badges">
                        <span className={classeBadgeAction(e.action)}>{libelleAction(e.action)}</span>
                        <span className="pilule">{acteur}</span>
                      </div>
                      <span className="ligne-titre">{e.summary}</span>
                      <time className="ligne-meta" dateTime={e.created_at}>
                        {formaterDateHeure(e.created_at)}
                      </time>
                    </div>
                  </li>
                );
              })}
            </ul>
            {aSuite && (
              <p className="barre-compacte liste-compacte-haut">
                <button
                  type="button"
                  className="bouton-compact"
                  disabled={chargementSuite}
                  onClick={chargerPlus}
                >
                  {chargementSuite ? t('commun.chargement') : t('journal.charger_plus')}
                </button>
              </p>
            )}
          </>
        )}
      </ChargementPage>
    </section>
  );
}
