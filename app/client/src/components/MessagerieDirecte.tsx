import { useCallback, useEffect, useRef, useState } from 'react';
import {
  basculerReactionMessageDirect,
  listerMessagesDirects,
  marquerConversationLue,
  modifierMessageDirect,
  posterMessageDirect,
  supprimerMessageDirect,
  type MessageDirect,
} from '../api/conversations';
import type { PieceJointeEnvoi } from '../api/fils';
import { useRechargement } from '../api/rechargement';
import { messageDe } from './Erreur';
import { fusionnerMessages, VueMessagerie } from './VueMessagerie';

/** Longueur maximale d'un message direct, alignée sur le schéma du serveur. */
const LONGUEUR_MAX_DIRECT = 4000;
const INTERVALLE_RAFRAICHISSEMENT_MS = 8000;

/**
 * Messagerie privée 1-à-1 réutilisable.
 * À monter avec `key={conversationId}` pour réinitialiser l'état lors d'un changement de conversation.
 */
export function MessagerieDirecte({
  conversationId,
  autreUtilisateurId,
  pleinEcran = false,
  onLecture,
}: {
  conversationId: string;
  autreUtilisateurId: string;
  pleinEcran?: boolean | undefined;
  onLecture?: (() => void) | undefined;
}) {
  const [messages, setMessages] = useState<MessageDirect[]>([]);
  const [suivant, setSuivant] = useState<string | null>(null);
  const [lastReadMessageId, setLastReadMessageId] = useState<string | null>(null);
  const [lastReadAt, setLastReadAt] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [pret, setPret] = useState(false);

  const courants = useRef<readonly MessageDirect[]>(messages);
  courants.current = messages;
  const onLectureRef = useRef(onLecture);
  onLectureRef.current = onLecture;

  const { recharger } = useRechargement(
    () => listerMessagesDirects(conversationId),
    (page) => {
      const { messages: fusionnes, ancienConserve } = fusionnerMessages(courants.current, page.messages, page.suivant);
      setMessages(fusionnes);
      if (!ancienConserve) setSuivant(page.suivant);
      setLastReadMessageId(page.last_read_message_id);
      setLastReadAt(page.last_read_at);
      setPret(true);
    },
    (err) => setErreur(messageDe(err)),
  );

  useEffect(() => {
    recharger();
  }, [recharger]);

  // Rafraîchissement léger tant que la conversation directe est ouverte et l'onglet visible.
  useEffect(() => {
    const surFocus = (): void => {
      if (document.visibilityState === 'visible') recharger();
    };
    const minuterie = setInterval(() => {
      if (document.visibilityState === 'visible') recharger();
    }, INTERVALLE_RAFRAICHISSEMENT_MS);
    window.addEventListener('focus', surFocus);
    document.addEventListener('visibilitychange', surFocus);
    return () => {
      clearInterval(minuterie);
      window.removeEventListener('focus', surFocus);
      document.removeEventListener('visibilitychange', surFocus);
    };
  }, [recharger]);

  const chargerPrecedents = useCallback((): void => {
    if (suivant === null) return;
    setErreur(null);
    listerMessagesDirects(conversationId, suivant)
      .then((page) => {
        setMessages((deja) => [...page.messages, ...deja]);
        setSuivant(page.suivant);
      })
      .catch((err: unknown) => setErreur(messageDe(err)));
  }, [conversationId, suivant]);

  const envoyer = useCallback(
    async (
      body: string,
      replyToMessageId?: string,
      attachments?: readonly PieceJointeEnvoi[],
    ): Promise<void> => {
      const m = await posterMessageDirect(conversationId, body, replyToMessageId, attachments);
      setMessages((deja) => (deja.some((c) => c.id === m.id) ? deja : [...deja, m]));
    },
    [conversationId],
  );

  const modifier = useCallback(
    async (messageId: string, body: string): Promise<void> => {
      const modifie = await modifierMessageDirect(conversationId, messageId, body);
      setMessages((deja) => deja.map((m) => (m.id === modifie.id ? modifie : m)));
    },
    [conversationId],
  );

  const supprimer = useCallback(
    async (messageId: string): Promise<void> => {
      await supprimerMessageDirect(conversationId, messageId);
      setMessages((deja) => deja.filter((m) => m.id !== messageId));
    },
    [conversationId],
  );

  const reagir = useCallback(
    async (messageId: string, emoji: string): Promise<void> => {
      const { reactions } = await basculerReactionMessageDirect(conversationId, messageId, emoji);
      setMessages((deja) => deja.map((m) => (m.id === messageId ? { ...m, reactions } : m)));
    },
    [conversationId],
  );

  const marquerLu = useCallback(
    (dernierMessageId?: string): void => {
      marquerConversationLue('direct', conversationId, dernierMessageId)
        .then(() => onLectureRef.current?.())
        .catch((err: unknown) => console.error(err));
    },
    [conversationId],
  );

  // Dans une conversation 1-à-1, tout message qui n'est pas de l'autre utilisateur est le mien.
  const estMien = useCallback(
    (m: MessageDirect): boolean => m.author_user_id !== autreUtilisateurId,
    [autreUtilisateurId],
  );

  const peutModifier = useCallback(
    (m: MessageDirect): boolean =>
      m.author_user_id !== autreUtilisateurId && Date.now() - Date.parse(m.created_at) <= 15 * 60 * 1000,
    [autreUtilisateurId],
  );

  return (
    <VueMessagerie
      messages={messages}
      suivant={suivant}
      pret={pret}
      erreur={erreur}
      lastReadMessageId={lastReadMessageId}
      lastReadAt={lastReadAt}
      longueurMax={LONGUEUR_MAX_DIRECT}
      pleinEcran={pleinEcran}
      estMien={estMien}
      peutModifier={peutModifier}
      peutSupprimer={estMien}
      onChargerPrecedents={chargerPrecedents}
      onEnvoyer={envoyer}
      onModifier={modifier}
      onSupprimer={supprimer}
      onReagir={reagir}
      onMarquerLu={marquerLu}
      onEffacerErreur={() => setErreur(null)}
      onDefinirErreur={setErreur}
    />
  );
}
