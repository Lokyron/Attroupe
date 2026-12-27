import { useCallback, useEffect, useRef, useState } from 'react';
import { marquerConversationLue } from '../api/conversations';
import {
  basculerReactionMessage,
  listerMessages,
  modifierMessage,
  posterMessage,
  supprimerMessage,
  type Message,
  type PieceJointeEnvoi,
} from '../api/fils';
import { useRechargement } from '../api/rechargement';
import { premiereErreur } from '../hooks/etatsLecture';
import { messageDe } from './Erreur';
import { useGroupe, useTempsReelGroupe } from './FournisseurGroupe';
import { fusionnerMessages, VueMessagerie } from './VueMessagerie';

/** Longueur maximale d'un message, alignée sur le schéma du serveur. */
const LONGUEUR_MAX = 8000;

/**
 * Fil de discussion réutilisable (fil libre ou fil d'événement), abonné au flux temps réel du groupe.
 * À monter avec une `key` propre au couple groupe / fil : l'état n'est pas réinitialisé si les propriétés changent.
 */
export function FilDiscussion({
  groupId,
  filId,
  pleinEcran = false,
  onLecture,
}: {
  groupId: string;
  filId: string;
  pleinEcran?: boolean | undefined;
  onLecture?: (() => void) | undefined;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [suivant, setSuivant] = useState<string | null>(null);
  const [lastReadMessageId, setLastReadMessageId] = useState<string | null>(null);
  const [lastReadAt, setLastReadAt] = useState<string | null>(null);
  const { groupe, erreur: erreurGroupe } = useGroupe();
  const monMembreId = groupe?.mon_appartenance_id ?? null;
  const admin = groupe?.mon_role === 'admin';
  const [erreur, setErreur] = useState<string | null>(null);
  const [pret, setPret] = useState(false);

  const courants = useRef<readonly Message[]>(messages);
  courants.current = messages;
  const onLectureRef = useRef(onLecture);
  onLectureRef.current = onLecture;

  const { recharger, planifier } = useRechargement(
    () => listerMessages(groupId, filId),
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

  useTempsReelGroupe({
    onOuvert: recharger,
    onEvenement: (e) => {
      if (e.ressource === 'message' && e.parent_id === filId) {
        if (e.type === 'message.supprime') setMessages((liste) => liste.filter((m) => m.id !== e.id));
        planifier();
      }
    },
  });

  const chargerPrecedents = useCallback((): void => {
    if (suivant === null) return;
    setErreur(null);
    listerMessages(groupId, filId, suivant)
      .then((page) => {
        setMessages((deja) => [...page.messages, ...deja]);
        setSuivant(page.suivant);
      })
      .catch((err: unknown) => setErreur(messageDe(err)));
  }, [groupId, filId, suivant]);

  const envoyer = useCallback(
    async (
      body: string,
      replyToMessageId?: string,
      attachments?: readonly PieceJointeEnvoi[],
    ): Promise<void> => {
      const m = await posterMessage(groupId, filId, body, replyToMessageId, attachments);
      setMessages((deja) => (deja.some((c) => c.id === m.id) ? deja : [...deja, m]));
    },
    [groupId, filId],
  );

  const modifier = useCallback(
    async (messageId: string, body: string): Promise<void> => {
      const modifie = await modifierMessage(groupId, filId, messageId, body);
      setMessages((deja) => deja.map((m) => (m.id === modifie.id ? modifie : m)));
    },
    [groupId, filId],
  );

  const supprimer = useCallback(
    async (messageId: string): Promise<void> => {
      await supprimerMessage(groupId, filId, messageId);
      setMessages((deja) => deja.filter((m) => m.id !== messageId));
    },
    [groupId, filId],
  );

  const reagir = useCallback(
    async (messageId: string, emoji: string): Promise<void> => {
      const { reactions } = await basculerReactionMessage(groupId, filId, messageId, emoji);
      setMessages((deja) => deja.map((m) => (m.id === messageId ? { ...m, reactions } : m)));
    },
    [groupId, filId],
  );

  const marquerLu = useCallback(
    (dernierMessageId?: string): void => {
      marquerConversationLue('thread', filId, dernierMessageId)
        .then(() => onLectureRef.current?.())
        .catch((err: unknown) => console.error(err));
    },
    [filId],
  );

  const estMien = useCallback(
    (m: Message): boolean => monMembreId !== null && m.author_membership_id === monMembreId,
    [monMembreId],
  );

  const peutModifier = useCallback(
    (m: Message): boolean =>
      monMembreId !== null &&
      m.author_membership_id === monMembreId &&
      Date.now() - Date.parse(m.created_at) <= 15 * 60 * 1000,
    [monMembreId],
  );

  const peutSupprimer = useCallback(
    (m: Message): boolean => admin || m.author_membership_id === monMembreId,
    [admin, monMembreId],
  );

  return (
    <VueMessagerie
      messages={messages}
      suivant={suivant}
      pret={pret}
      erreur={premiereErreur(erreur, erreurGroupe)}
      lastReadMessageId={lastReadMessageId}
      lastReadAt={lastReadAt}
      longueurMax={LONGUEUR_MAX}
      pleinEcran={pleinEcran}
      estMien={estMien}
      peutModifier={peutModifier}
      peutSupprimer={peutSupprimer}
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
