import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  listerContactsMessagerie,
  listerConversations,
  ouvrirConversationDirecte,
  type ContactMessagerie,
  type ConversationGlobaleVue,
} from '../api/conversations';
import { ChargementPage, SqueletteListe } from '../components/ChargementPage';
import { Erreur, messageDe } from '../components/Erreur';
import { FilDiscussion } from '../components/FilDiscussion';
import { FournisseurGroupe } from '../components/FournisseurGroupe';
import { IconeCalendrier, IconeGroupes, IconeMessage, IconePlus } from '../components/Icones';
import { MessagerieDirecte } from '../components/MessagerieDirecte';
import { useLecture } from '../hooks/useLecture';
import { useModeInterface } from '../hooks/useModeInterface';
import { useSoumission } from '../hooks/useSoumission';
import { t } from '../i18n';
import { initialesDe } from '../lib/initiales';

export type SelectionConversation =
  | { readonly type: 'thread'; readonly groupId: string; readonly filId: string }
  | { readonly type: 'direct'; readonly conversationId: string };

type FiltreConversations = 'toutes' | 'evenements' | 'groupes' | 'prives';

const FILTRES: ReadonlyArray<{ readonly id: FiltreConversations; readonly cle: 'conversations.filtre_toutes' | 'conversations.filtre_evenements' | 'conversations.filtre_groupes' | 'conversations.filtre_prives' }> = [
  { id: 'toutes', cle: 'conversations.filtre_toutes' },
  { id: 'evenements', cle: 'conversations.filtre_evenements' },
  { id: 'groupes', cle: 'conversations.filtre_groupes' },
  { id: 'prives', cle: 'conversations.filtre_prives' },
];

function formaterDateEvenement(iso: string, timeZone: string | null): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'short',
    ...(timeZone !== null ? { timeZone } : {}),
  }).format(date);
}

function formaterDateRelative(iso: string | null): string {
  if (iso === null) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const maintenant = new Date();
  const memeJour =
    date.getFullYear() === maintenant.getFullYear() &&
    date.getMonth() === maintenant.getMonth() &&
    date.getDate() === maintenant.getDate();
  if (memeJour) {
    return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(date);
  }
  const diffJours = Math.floor((maintenant.getTime() - date.getTime()) / 86_400_000);
  if (diffJours >= 0 && diffJours < 7) {
    return new Intl.DateTimeFormat('fr-FR', { weekday: 'short' }).format(date);
  }
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(date);
}

export function titreConversation(c: ConversationGlobaleVue): string {
  if (c.type === 'direct') {
    return t('conversations.titre_prive', {
      nom: c.other_user.display_name,
      pseudo: c.other_user.username,
    });
  }
  if (c.kind === 'event') {
    const titre = c.event_title ?? c.title ?? t('fils.fil_evenement');
    if (c.event_starts_at !== null) {
      return t('conversations.titre_evenement', {
        titre,
        date: formaterDateEvenement(c.event_starts_at, c.event_time_zone),
        groupe: c.group_name,
      });
    }
    return t('conversations.titre_evenement_sans_date', {
      titre,
      groupe: c.group_name,
    });
  }
  return t('conversations.titre_fil', {
    titre: c.title ?? t('fil.titre_defaut'),
    groupe: c.group_name,
  });
}

function lienConversation(c: ConversationGlobaleVue): string {
  if (c.type === 'direct') {
    return `#/conversations/direct/${encodeURIComponent(c.conversation_id)}`;
  }
  return `#/conversations/fil/${encodeURIComponent(c.group_id)}/${encodeURIComponent(c.thread_id)}`;
}

function correspondSelection(c: ConversationGlobaleVue, selection: SelectionConversation | undefined): boolean {
  if (selection === undefined) return false;
  if (selection.type === 'direct') {
    return c.type === 'direct' && c.conversation_id === selection.conversationId;
  }
  return c.type === 'thread' && c.group_id === selection.groupId && c.thread_id === selection.filId;
}

function DialogueNouveauMessage({
  ouvert,
  onFermer,
  onChoisir,
}: {
  ouvert: boolean;
  onFermer: () => void;
  onChoisir: (conversationId: string) => void;
}) {
  const dialogueRef = useRef<HTMLDialogElement>(null);
  const rechercheRef = useRef<HTMLInputElement>(null);
  const idTitre = useId();
  const [contacts, setContacts] = useState<ContactMessagerie[]>([]);
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [requete, setRequete] = useState('');
  const creation = useSoumission();

  useEffect(() => {
    const el = dialogueRef.current;
    if (el === null) return;
    if (ouvert && !el.open) {
      setRequete('');
      setErreur(null);
      setChargement(true);
      el.showModal();
      if (window.innerWidth < 1024) {
        el.focus();
      }
      listerContactsMessagerie()
        .then((liste) => {
          setContacts(liste);
          setChargement(false);
          if (window.innerWidth >= 1024) {
            requestAnimationFrame(() => rechercheRef.current?.focus());
          }
        })
        .catch((err: unknown) => {
          setErreur(messageDe(err));
          setChargement(false);
        });
    } else if (!ouvert && el.open) {
      el.close();
    }
  }, [ouvert]);

  useEffect(() => {
    const el = dialogueRef.current;
    return () => {
      if (el?.open === true) el.close();
    };
  }, []);

  const filtres = useMemo(() => {
    const q = requete.trim().toLowerCase();
    if (q === '') return contacts;
    return contacts.filter(
      (c) =>
        c.display_name.toLowerCase().includes(q) ||
        c.username.toLowerCase().includes(q) ||
        c.groupes.some((g) => g.name.toLowerCase().includes(q)),
    );
  }, [contacts, requete]);

  const demarrer = (contact: ContactMessagerie): void => {
    setErreur(null);
    creation
      .lancer(() =>
        ouvrirConversationDirecte(contact.id).then((conv) => {
          onChoisir(conv.conversation_id);
        }),
      )
      .catch((err: unknown) => setErreur(messageDe(err)));
  };

  return (
    <dialog
      ref={dialogueRef}
      tabIndex={-1}
      aria-labelledby={idTitre}
      className="dialogue-confirmation"
      onCancel={(e) => {
        e.preventDefault();
        onFermer();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onFermer();
      }}
    >
      <div className="dialogue-corps">
        <div className="flex-between gap-2">
          <h2 id={idTitre} className="dialogue-titre">
            {t('conversations.nouveau_titre')}
          </h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onFermer}>
            {t('creation.fermer')}
          </button>
        </div>
        <input
          ref={rechercheRef}
          type="search"
          value={requete}
          placeholder={t('conversations.recherche_contact')}
          aria-label={t('conversations.recherche_contact')}
          onChange={(e) => setRequete(e.target.value)}
        />
        <Erreur message={erreur} />
        {chargement ? (
          <p className="discret">{t('commun.chargement')}</p>
        ) : filtres.length === 0 ? (
          <p className="discret">{t('conversations.aucun_contact')}</p>
        ) : (
          <ul className="chat-contacts-liste">
            {filtres.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="chat-contact-item"
                  disabled={creation.enCours}
                  onClick={() => demarrer(c)}
                >
                  {c.avatar_url !== null ? (
                    <img src={c.avatar_url} alt={''} className="avatar avatar-sm" style={{ objectFit: 'cover' }} aria-hidden="true" />
                  ) : (
                    <span className="avatar avatar-sm" aria-hidden="true">
                      {initialesDe(c.display_name)}
                    </span>
                  )}
                  <span className="chat-contact-meta">
                    <span className="fw-600">{c.display_name}</span>
                    <span className="text-xs discret">
                      {t('nav.pseudo', { pseudo: c.username })}
                      {c.groupes.length > 0 ? ` · ${c.groupes.map((g) => g.name).join(', ')}` : ''}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </dialog>
  );
}

/**
 * Messagerie globale unifiée (fils d'événements, fils libres de groupe et messages privés 1-à-1).
 * Sur téléphone : liste puis vue plein écran. Sur PC : maître-détail (liste à gauche, chat à droite).
 */
export function Conversations({
  selection,
  onLecture,
}: {
  selection?: SelectionConversation | undefined;
  onLecture?: (() => void) | undefined;
}) {
  const modeInterface = useModeInterface();
  const estTelephone = modeInterface === 'telephone';
  const [filtre, setFiltre] = useState<FiltreConversations>('toutes');
  const [nouveauOuvert, setNouveauOuvert] = useState(false);

  const { donnees, etat, erreur, recharger, rafraichir } = useLecture<ConversationGlobaleVue[]>(
    () => listerConversations(),
    [],
  );

  const conversations = donnees ?? [];

  const conversationsFiltrees = useMemo(() => {
    switch (filtre) {
      case 'toutes':
        return conversations;
      case 'evenements':
        return conversations.filter((c) => c.type === 'thread' && c.kind === 'event');
      case 'groupes':
        return conversations.filter((c) => c.type === 'thread' && c.kind === 'free');
      case 'prives':
        return conversations.filter((c) => c.type === 'direct');
    }
  }, [conversations, filtre]);

  const conversationActive = useMemo(() => {
    if (selection !== undefined) {
      return conversations.find((c) => correspondSelection(c, selection)) ?? null;
    }
    if (!estTelephone) {
      return conversationsFiltrees[0] ?? conversations[0] ?? null;
    }
    return null;
  }, [conversations, conversationsFiltrees, selection, estTelephone]);

  const gererLecture = useCallback((): void => {
    rafraichir();
    onLecture?.();
  }, [rafraichir, onLecture]);

  const selectionEffectif: SelectionConversation | null = useMemo(() => {
    if (selection !== undefined) return selection;
    if (conversationActive !== null) {
      return conversationActive.type === 'direct'
        ? { type: 'direct', conversationId: conversationActive.conversation_id }
        : { type: 'thread', groupId: conversationActive.group_id, filId: conversationActive.thread_id };
    }
    return null;
  }, [selection, conversationActive]);

  const ouvrirConversation = (c: ConversationGlobaleVue): void => {
    window.location.hash = lienConversation(c);
  };

  const ouvrirNouveauDirect = (conversationId: string): void => {
    setNouveauOuvert(false);
    rafraichir();
    window.location.hash = `#/conversations/direct/${encodeURIComponent(conversationId)}`;
  };

  const rendreIconeConversation = (c: ConversationGlobaleVue) => {
    if (c.type === 'direct') {
      if (c.other_user.avatar_url !== null) {
        return (
          <img
            src={c.other_user.avatar_url}
            alt={''}
            className="avatar avatar-sm"
            style={{ objectFit: 'cover' }}
            aria-hidden="true"
          />
        );
      }
      return (
        <span className="avatar avatar-sm" aria-hidden="true">
          {initialesDe(c.other_user.display_name)}
        </span>
      );
    }
    return (
      <span className="depense-icone-rond" aria-hidden="true">
        {c.kind === 'event' ? <IconeCalendrier className="icone-sm" /> : <IconeGroupes className="icone-sm" />}
      </span>
    );
  };

  const rendreZoneChat = () => {
    if (selectionEffectif === null) {
      return (
        <div className={estTelephone ? 'm-carte' : 'd-carte'}>
          <div className={estTelephone ? 'm-empty' : 'empty-state'}>
            <p>{t('conversations.selectionner')}</p>
          </div>
        </div>
      );
    }

    const titreActif =
      conversationActive !== null
        ? titreConversation(conversationActive)
        : selectionEffectif.type === 'direct'
          ? t('conversations.badge_prive')
          : t('fil.titre_defaut');

    return (
      <div className={estTelephone ? 'chat-vue-mobile' : 'd-carte d-chat-carte'}>
        <div className="chat-entete">
          <div className="chat-entete-titre">
            <IconeMessage className="icone-sm" />
            <h2 className="chat-entete-nom">{titreActif}</h2>
          </div>
          {estTelephone && (
            <a href="#/conversations" className="m-btn m-btn--compact" style={{ textDecoration: 'none' }}>
              {t('conversations.retour_liste')}
            </a>
          )}
        </div>
        {selectionEffectif.type === 'thread' ? (
          <FournisseurGroupe
            key={selectionEffectif.groupId}
            groupId={selectionEffectif.groupId}
            nomInitial={conversationActive?.type === 'thread' ? conversationActive.group_name : undefined}
          >
            <FilDiscussion
              key={`${selectionEffectif.groupId}/${selectionEffectif.filId}`}
              groupId={selectionEffectif.groupId}
              filId={selectionEffectif.filId}
              pleinEcran
              onLecture={gererLecture}
            />
          </FournisseurGroupe>
        ) : (
          <MessagerieDirecte
            key={selectionEffectif.conversationId}
            conversationId={selectionEffectif.conversationId}
            autreUtilisateurId={conversationActive?.type === 'direct' ? conversationActive.other_user.id : ''}
            pleinEcran
            onLecture={gererLecture}
          />
        )}
      </div>
    );
  };

  if (estTelephone && selection !== undefined) {
    return (
      <>
        {rendreZoneChat()}
        <DialogueNouveauMessage
          ouvert={nouveauOuvert}
          onFermer={() => setNouveauOuvert(false)}
          onChoisir={ouvrirNouveauDirect}
        />
      </>
    );
  }

  const rendreListeConversations = () => (
    <>
      <div className={estTelephone ? 'm-segmented' : 'chat-filtres'} role="group" aria-label={t('conversations.filtre_label')}>
        {FILTRES.map((f) => {
          const actif = filtre === f.id;
          return (
            <button
              key={f.id}
              type="button"
              className={estTelephone ? `m-seg-btn${actif ? ' m-is-active' : ''}` : `chat-filtre-btn${actif ? ' is-active' : ''}`}
              aria-pressed={actif}
              onClick={() => setFiltre(f.id)}
            >
              {t(f.cle)}
            </button>
          );
        })}
      </div>

      <ChargementPage etat={etat} erreur={erreur} onReessayer={recharger} squelette={<SqueletteListe />}>
        {conversationsFiltrees.length === 0 ? (
          <div className={estTelephone ? 'm-empty' : 'empty-state'}>
            <p>{conversations.length === 0 ? t('conversations.aucune') : t('conversations.aucune_filtre')}</p>
          </div>
        ) : (
          <ul className={estTelephone ? 'm-stack-sm' : 'd-master-list'} style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {conversationsFiltrees.map((c) => {
              const titre = titreConversation(c);
              const actif = !estTelephone && selectionEffectif !== null && correspondSelection(c, selectionEffectif);
              const dateAffichee = formaterDateRelative(c.last_message_at ?? c.created_at);
              const apercu =
                c.last_message_preview !== null
                  ? c.last_message_author_name !== null
                    ? t('conversations.apercu_auteur', {
                        auteur: c.last_message_author_name,
                        texte: c.last_message_preview,
                      })
                    : c.last_message_preview
                  : t('conversations.aucun_message_apercu');

              return (
                <li key={`${c.type}:${c.id}`}>
                  <button
                    type="button"
                    className={`${estTelephone ? 'm-carte chat-liste-item' : 'd-master-item'}${actif ? ' is-selected' : ''}${c.unread_count > 0 ? ' chat-liste-item--non-lu' : ''}`}
                    aria-current={actif ? 'true' : undefined}
                    onClick={() => ouvrirConversation(c)}
                  >
                    <div className="chat-liste-ligne">
                      {rendreIconeConversation(c)}
                      <div className="chat-liste-contenu">
                        <div className="chat-liste-haut">
                          <span className="chat-liste-titre">{titre}</span>
                          {dateAffichee !== '' && <span className="chat-liste-date">{dateAffichee}</span>}
                        </div>
                        <div className="chat-liste-bas">
                          <span className="chat-liste-apercu">{apercu}</span>
                          {c.unread_count > 0 && (
                            <span className="count-badge" aria-label={t('conversations.non_lus_aria', { n: String(c.unread_count) })}>
                              {c.unread_count > 99 ? '99+' : c.unread_count}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </ChargementPage>
    </>
  );

  if (estTelephone) {
    return (
      <section className="m-stack">
        <div className="m-row-between m-wrap">
          <div>
            <h2 className="fw-700" style={{ fontSize: 'var(--taille-xl)' }}>
              {t('conversations.titre')}
            </h2>
            <p className="text-xs m-muted">{t('conversations.sous_titre')}</p>
          </div>
          <button type="button" className="m-btn m-btn--primary m-btn--compact" onClick={() => setNouveauOuvert(true)}>
            <IconePlus className="icone-sm" />
            <span>{t('conversations.nouveau_message')}</span>
          </button>
        </div>

        {rendreListeConversations()}

        <DialogueNouveauMessage
          ouvert={nouveauOuvert}
          onFermer={() => setNouveauOuvert(false)}
          onChoisir={ouvrirNouveauDirect}
        />
      </section>
    );
  }

  return (
    <section className="d-col-stack">
      <div className="d-master-detail d-chat-layout">
        <div className="d-master-pane d-chat-master">
          <div className="d-carte-head">
            <h2 className="d-carte-title">
              <IconeMessage className="icone-sm" />
              <span>{t('conversations.titre')}</span>
            </h2>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setNouveauOuvert(true)}>
              <IconePlus className="icone-sm" />
              <span>{t('conversations.nouveau_message')}</span>
            </button>
          </div>
          {rendreListeConversations()}
        </div>

        <div className="d-detail-pane d-chat-detail">{rendreZoneChat()}</div>
      </div>

      <DialogueNouveauMessage
        ouvert={nouveauOuvert}
        onFermer={() => setNouveauOuvert(false)}
        onChoisir={ouvrirNouveauDirect}
      />
    </section>
  );
}
