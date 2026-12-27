import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type {
  ApercuReponseMessage,
  PieceJointeEnvoi,
  PieceJointeMessage,
  ReactionMessage,
} from '../api/fils';
import { useSoumission } from '../hooks/useSoumission';
import { t } from '../i18n';
import { CATALOGUE_EMOJIS, EMOJIS_RAPIDES, formaterCorpsMessage } from '../lib/formatage-message';
import {
  formaterTailleFichier,
  MAX_PIECES_PAR_MESSAGE,
  MIMES_ACCEPTES_INPUT,
  preparerPieceJointe,
  type BrouillonPieceJointe,
} from '../lib/pieces-jointes';
import { DialogueConfirmation } from './DialogueConfirmation';
import { Erreur, messageDe } from './Erreur';
import {
  IconeCrayon,
  IconeDocument,
  IconePoints,
  IconePoubelle,
  IconeReagir,
  IconeRepondre,
  IconeTrombone,
} from './Icones';

const MOTIF_EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u;

function estEmojiValide(valeur: string): boolean {
  if (valeur.length === 0 || valeur.length > 32 || /\s/.test(valeur)) return false;
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segments = [...new Intl.Segmenter('fr', { granularity: 'grapheme' }).segment(valeur)];
    if (segments.length !== 1) return false;
  }
  return MOTIF_EMOJI.test(valeur);
}

export interface MessageChat {
  readonly id: string;
  readonly author_name: string;
  readonly body: string;
  readonly reply_to?: ApercuReponseMessage | null | undefined;
  readonly created_at: string;
  readonly edited_at: string | null;
  readonly reactions?: readonly ReactionMessage[] | undefined;
  readonly attachments?: readonly PieceJointeMessage[] | undefined;
}

function horodatage(iso: string): string {
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));
}

/**
 * Fusionne la première page relue (les plus récents) dans les messages déjà affichés, par `id`.
 * Les messages plus anciens chargés par « Charger les messages précédents » sont conservés.
 */
export function fusionnerMessages<T extends MessageChat>(
  courants: readonly T[],
  page: readonly T[],
  pageSuivante: string | null,
): { messages: T[]; ancienConserve: boolean } {
  const debutPage = page[0];
  if (debutPage === undefined) return { messages: [...page], ancienConserve: false };

  const seRecouvrent = courants.some((m) => page.some((p) => p.id === m.id));
  if (!seRecouvrent && pageSuivante !== null && courants.length > 0) {
    return { messages: [...page], ancienConserve: false };
  }

  const anciens = courants.filter(
    (m) => Date.parse(m.created_at) < Date.parse(debutPage.created_at) && !page.some((p) => p.id === m.id),
  );
  return { messages: [...anciens, ...page], ancienConserve: anciens.length > 0 };
}

function trouverPremierNonLuId<T extends MessageChat>(
  messages: readonly T[],
  lastReadMessageId: string | null,
  lastReadAt: string | null,
  estMien: (m: T) => boolean,
): string | null {
  if (messages.length === 0) return null;
  if (lastReadMessageId === null && lastReadAt === null) return null;

  if (lastReadMessageId !== null) {
    const idx = messages.findIndex((m) => m.id === lastReadMessageId);
    if (idx !== -1) {
      for (let i = idx + 1; i < messages.length; i += 1) {
        const msg = messages[i];
        if (msg !== undefined && !estMien(msg)) return msg.id;
      }
      return null;
    }
  }

  if (lastReadAt !== null) {
    const seuil = Date.parse(lastReadAt);
    if (!Number.isNaN(seuil)) {
      const trouve = messages.find((m) => Date.parse(m.created_at) > seuil && !estMien(m));
      return trouve?.id ?? null;
    }
  }

  return null;
}

export interface PropsVueMessagerie<T extends MessageChat> {
  readonly messages: readonly T[];
  readonly suivant: string | null;
  readonly pret: boolean;
  readonly erreur: string | null;
  readonly lastReadMessageId: string | null;
  readonly lastReadAt: string | null;
  readonly longueurMax: number;
  readonly pleinEcran?: boolean | undefined;
  readonly estMien: (m: T) => boolean;
  readonly peutModifier: (m: T) => boolean;
  readonly peutSupprimer: (m: T) => boolean;
  readonly onChargerPrecedents: () => void;
  readonly onEnvoyer: (
    body: string,
    replyToMessageId?: string,
    attachments?: readonly PieceJointeEnvoi[],
  ) => Promise<void>;
  readonly onModifier: (messageId: string, body: string) => Promise<void>;
  readonly onSupprimer: (messageId: string) => Promise<void>;
  readonly onReagir?: ((messageId: string, emoji: string) => Promise<void>) | undefined;
  readonly onMarquerLu: (dernierMessageId?: string) => void;
  readonly onEffacerErreur: () => void;
  readonly onDefinirErreur: (message: string) => void;
}

/**
 * Interface de messagerie réutilisable (fils de groupe et conversations privées 1-à-1) :
 * conteneur scrollable dédié, compositeur collé en bas, séparateur « Nouveaux messages » et scroll intelligent.
 */
export function VueMessagerie<T extends MessageChat>({
  messages,
  suivant,
  pret,
  erreur,
  lastReadMessageId,
  lastReadAt,
  longueurMax,
  pleinEcran = false,
  estMien,
  peutModifier,
  peutSupprimer,
  onChargerPrecedents,
  onEnvoyer,
  onModifier,
  onSupprimer,
  onReagir,
  onMarquerLu,
  onEffacerErreur,
  onDefinirErreur,
}: PropsVueMessagerie<T>) {
  const [nouveau, setNouveau] = useState('');
  const [editionId, setEditionId] = useState<string | null>(null);
  const [editionCorps, setEditionCorps] = useState('');
  const [aSupprimer, setASupprimer] = useState<string | null>(null);
  const [reponseA, setReponseA] = useState<T | null>(null);
  const [piecesBrouillon, setPiecesBrouillon] = useState<BrouillonPieceJointe[]>([]);
  const [preparationPj, setPreparationPj] = useState(false);
  const [imageAgrandie, setImageAgrandie] = useState<PieceJointeMessage | null>(null);
  const [reactionOuverteId, setReactionOuverteId] = useState<string | null>(null);
  const [menuMessageId, setMenuMessageId] = useState<string | null>(null);
  const [emojiLibre, setEmojiLibre] = useState('');
  const [premierNonLuId, setPremierNonLuId] = useState<string | null>(null);
  const appuiLongRef = useRef<{ timer: ReturnType<typeof setTimeout> | null; x: number; y: number }>({
    timer: null,
    x: 0,
    y: 0,
  });

  const envoi = useSoumission();
  const edition = useSoumission();
  const suppression = useSoumission();

  const zoneScrollRef = useRef<HTMLDivElement>(null);
  const separateurRef = useRef<HTMLDivElement>(null);
  const basRef = useRef<HTMLDivElement>(null);
  const barreReactionRef = useRef<HTMLDivElement>(null);
  const menuMessageRef = useRef<HTMLDivElement>(null);
  const compositeurRef = useRef<HTMLTextAreaElement>(null);
  const fichierInputRef = useRef<HTMLInputElement>(null);

  const scrollInitialFait = useRef(false);
  const dernierMarqueId = useRef<string | null | undefined>(undefined);
  const nbPrecedent = useRef(0);
  const etaitEnBas = useRef(true);

  const mettreAJourPositionScroll = (): void => {
    const el = zoneScrollRef.current;
    if (el === null) return;
    etaitEnBas.current = el.scrollHeight - el.scrollTop - el.clientHeight < 72;
  };

  // Calcul du séparateur « Nouveaux messages » et scroll initial à l'ouverture.
  useEffect(() => {
    if (!pret || scrollInitialFait.current) return;
    scrollInitialFait.current = true;
    const cibleNonLu = trouverPremierNonLuId(messages, lastReadMessageId, lastReadAt, estMien);
    setPremierNonLuId(cibleNonLu);
    nbPrecedent.current = messages.length;

    requestAnimationFrame(() => {
      if (cibleNonLu !== null && separateurRef.current !== null) {
        separateurRef.current.scrollIntoView({ block: 'center' });
      } else {
        basRef.current?.scrollIntoView({ block: 'end' });
      }
    });
  }, [pret, messages, lastReadMessageId, lastReadAt, estMien]);

  // Scroll en bas lors de l'arrivée d'un nouveau message si l'utilisateur était déjà en bas.
  useEffect(() => {
    if (!scrollInitialFait.current) return;
    if (messages.length > nbPrecedent.current && etaitEnBas.current) {
      requestAnimationFrame(() => {
        basRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
      });
    }
    nbPrecedent.current = messages.length;
  }, [messages.length]);

  // Marquage lu automatique à l'ouverture et à chaque nouveau message reçu.
  const dernierId = messages.length > 0 ? messages[messages.length - 1]?.id ?? null : null;
  useEffect(() => {
    if (!pret) return;
    if (dernierMarqueId.current === dernierId) return;
    dernierMarqueId.current = dernierId;
    onMarquerLu(dernierId ?? undefined);
  }, [pret, dernierId, onMarquerLu]);

  const annulerAppuiLong = (): void => {
    if (appuiLongRef.current.timer !== null) {
      clearTimeout(appuiLongRef.current.timer);
      appuiLongRef.current.timer = null;
    }
  };

  useEffect(() => annulerAppuiLong, []);

  useEffect(() => {
    if (reactionOuverteId === null && menuMessageId === null) return;
    const idFrame = requestAnimationFrame(() => {
      const cible = reactionOuverteId !== null ? barreReactionRef.current : menuMessageRef.current;
      cible?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    });
    const surTouche = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setReactionOuverteId(null);
        setMenuMessageId(null);
        setEmojiLibre('');
      }
    };
    const surClicExterieur = (e: MouseEvent): void => {
      const cible = e.target;
      if (
        cible instanceof Element &&
        cible.closest('.fil-reaction-barre, .fil-menu-contextuel, .fil-outils-exterieurs') === null
      ) {
        setReactionOuverteId(null);
        setMenuMessageId(null);
        setEmojiLibre('');
      }
    };
    document.addEventListener('keydown', surTouche);
    document.addEventListener('mousedown', surClicExterieur);
    return () => {
      cancelAnimationFrame(idFrame);
      document.removeEventListener('keydown', surTouche);
      document.removeEventListener('mousedown', surClicExterieur);
    };
  }, [reactionOuverteId, menuMessageId]);

  const envoyerReaction = async (messageId: string, brut: string): Promise<void> => {
    if (onReagir === undefined) return;
    const propre = brut.trim();
    if (!estEmojiValide(propre)) {
      onDefinirErreur(t('fil.emoji_invalide'));
      return;
    }
    onEffacerErreur();
    try {
      await onReagir(messageId, propre);
      setReactionOuverteId(null);
      setMenuMessageId(null);
      setEmojiLibre('');
    } catch (err) {
      onDefinirErreur(messageDe(err));
    }
  };

  const surSelectionFichiers = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const fichiers = e.target.files;
    if (fichiers === null || fichiers.length === 0) return;
    onEffacerErreur();
    const restants = MAX_PIECES_PAR_MESSAGE - piecesBrouillon.length;
    if (restants <= 0) {
      onDefinirErreur(t('fil.limite_pieces_jointes'));
      e.target.value = '';
      return;
    }
    setPreparationPj(true);
    try {
      const ajouts: BrouillonPieceJointe[] = [];
      const aTraiter = Array.from(fichiers).slice(0, restants);
      for (const f of aTraiter) {
        ajouts.push(await preparerPieceJointe(f));
      }
      if (fichiers.length > restants) {
        onDefinirErreur(t('fil.limite_pieces_jointes'));
      }
      setPiecesBrouillon((deja) => [...deja, ...ajouts]);
    } catch (err) {
      onDefinirErreur(messageDe(err));
    } finally {
      setPreparationPj(false);
      e.target.value = '';
    }
  };

  const envoyer = (e: FormEvent): void => {
    e.preventDefault();
    if (nouveau.trim() === '' && piecesBrouillon.length === 0) return;
    onEffacerErreur();
    etaitEnBas.current = true;
    const parentId = reponseA?.id;
    const pjsEnvoi: PieceJointeEnvoi[] = piecesBrouillon.map((p) => ({
      filename: p.filename,
      mime: p.mime,
      data_base64: p.data_base64,
    }));
    envoi
      .lancer(() =>
        onEnvoyer(nouveau.trim(), parentId, pjsEnvoi).then(() => {
          setNouveau('');
          setReponseA(null);
          setPiecesBrouillon([]);
          if (compositeurRef.current !== null) compositeurRef.current.style.height = 'auto';
          requestAnimationFrame(() => {
            basRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
          });
        }),
      )
      .catch((err: unknown) => onDefinirErreur(messageDe(err)));
  };

  const enregistrerEdition = (e: FormEvent): void => {
    e.preventDefault();
    if (editionId === null || editionCorps.trim() === '') return;
    onEffacerErreur();
    edition
      .lancer(() =>
        onModifier(editionId, editionCorps.trim()).then(() => {
          setEditionId(null);
          setEditionCorps('');
        }),
      )
      .catch((err: unknown) => onDefinirErreur(messageDe(err)));
  };

  const supprimer = (messageId: string): void => {
    onEffacerErreur();
    suppression
      .lancer(() => onSupprimer(messageId))
      .catch((err: unknown) => onDefinirErreur(messageDe(err)));
  };

  return (
    <div className={`fil-discussion${pleinEcran ? ' fil-discussion--plein' : ''}`}>
      <Erreur message={erreur} />
      <div ref={zoneScrollRef} className="fil-zone-scroll" onScroll={mettreAJourPositionScroll}>
        {suivant !== null && (
          <div className="fil-precedents">
            <button type="button" className="bouton-compact" onClick={onChargerPrecedents}>
              {t('fil.charger_precedents')}
            </button>
          </div>
        )}
        {!pret ? (
          erreur === null && <p className="discret">{t('commun.chargement')}</p>
        ) : messages.length === 0 ? (
          <p className="discret">{t('fil.aucun_message')}</p>
        ) : (
          <ul className="fil-messages" role="log" aria-live="polite" aria-relevant="additions">
            {messages.map((m, idx) => {
              const estAuteur = estMien(m);
              const modifiable = peutModifier(m);
              const supprimable = peutSupprimer(m);
              const afficherSeparateur = premierNonLuId === m.id;
              const precedent = idx > 0 ? messages[idx - 1] : undefined;
              const memeBloc =
                !afficherSeparateur &&
                precedent !== undefined &&
                precedent.author_name === m.author_name &&
                estMien(precedent) === estAuteur &&
                Date.parse(m.created_at) - Date.parse(precedent.created_at) <= 5 * 60 * 1000;
              const recherche = emojiLibre.trim().toLowerCase();
              const emojisFiltres = CATALOGUE_EMOJIS.filter(
                (item) => recherche === '' || item.motsCles.includes(recherche) || item.emoji === recherche,
              );
              return (
                <li
                  key={m.id}
                  id={`msg-${m.id}`}
                  className={`fil-item-enveloppe${memeBloc ? '' : ' nouveau-bloc'}`}
                >
                  {afficherSeparateur && (
                    <div ref={separateurRef} className="fil-separateur-nouveaux" role="separator">
                      <span>{t('fil.nouveaux_messages')}</span>
                    </div>
                  )}
                  <div className={`fil-message-ligne${estAuteur ? ' est-mien' : ''}`}>
                    <div
                      className={`fil-message${estAuteur ? ' fil-message-mien' : ''}${memeBloc ? ' suite-bloc' : ''}`}
                      title={memeBloc ? `${m.author_name} — ${horodatage(m.created_at)}` : undefined}
                      onPointerDown={
                        editionId !== m.id
                          ? (e) => {
                              if (e.pointerType === 'mouse' && e.button !== 0) return;
                              const cible = e.target;
                              if (cible instanceof Element && cible.closest('button, a, input, textarea') !== null) return;
                              annulerAppuiLong();
                              appuiLongRef.current.x = e.clientX;
                              appuiLongRef.current.y = e.clientY;
                              appuiLongRef.current.timer = setTimeout(() => {
                                appuiLongRef.current.timer = null;
                                setEmojiLibre('');
                                setReactionOuverteId(null);
                                setMenuMessageId(m.id);
                              }, 450);
                            }
                          : undefined
                      }
                      onPointerMove={(e) => {
                        if (appuiLongRef.current.timer === null) return;
                        if (
                          Math.hypot(e.clientX - appuiLongRef.current.x, e.clientY - appuiLongRef.current.y) > 10
                        ) {
                          annulerAppuiLong();
                        }
                      }}
                      onPointerUp={annulerAppuiLong}
                      onPointerCancel={annulerAppuiLong}
                    >
                      {!memeBloc && (
                        <div className="fil-message-entete">
                          <strong className="fil-message-auteur">{m.author_name}</strong>
                          <span className="fil-message-heure">
                            <time dateTime={m.created_at}>{horodatage(m.created_at)}</time>
                            {m.edited_at !== null && ` ${t('fil.modifie')}`}
                          </span>
                        </div>
                      )}
                      {editionId === m.id ? (
                        <form onSubmit={enregistrerEdition} className="formulaire">
                          <textarea
                            value={editionCorps}
                            aria-label={t('fil.modifier')}
                            maxLength={longueurMax}
                            onChange={(e) => setEditionCorps(e.target.value)}
                            required
                          />
                          <div className="barre-compacte">
                            <button type="submit" className="bouton-compact" disabled={edition.enCours}>
                              {edition.enCours ? t('commun.enregistrement') : t('fil.enregistrer')}
                            </button>
                            <button type="button" className="bouton-compact" onClick={() => setEditionId(null)}>
                              {t('commun.annuler')}
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          {m.reply_to !== undefined && m.reply_to !== null && (
                            <button
                              type="button"
                              className="fil-message-reponse"
                              aria-label={t('fil.aller_au_message', { nom: m.reply_to.author_name })}
                              onClick={() => {
                                const cible = document.getElementById(`msg-${m.reply_to?.id ?? ''}`);
                                cible?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                              }}
                            >
                              <strong className="fil-message-reponse-auteur">{m.reply_to.author_name}</strong>
                              <span className="fil-message-reponse-apercu">
                                {m.reply_to.deleted ? t('fil.message_supprime') : m.reply_to.body_preview}
                              </span>
                            </button>
                          )}
                          {m.body !== '' && <p className="fil-message-corps">{formaterCorpsMessage(m.body)}</p>}
                          {m.attachments !== undefined && m.attachments.length > 0 && (
                            <div className="fil-pieces-jointes">
                              {m.attachments.map((pj) =>
                                pj.is_image ? (
                                  <button
                                    key={pj.id}
                                    type="button"
                                    className="fil-piece-image-btn"
                                    aria-label={t('fil.agrandir_image', { nom: pj.filename })}
                                    onClick={() => setImageAgrandie(pj)}
                                  >
                                    <img src={pj.url} alt={pj.filename} loading="lazy" />
                                  </button>
                                ) : (
                                  <a key={pj.id} href={pj.url} download={pj.filename} className="fil-piece-doc">
                                    <IconeDocument className="icone-mini" />
                                    <span className="fil-piece-doc-nom">{pj.filename}</span>
                                    <span className="fil-piece-doc-taille">{formaterTailleFichier(pj.size_bytes)}</span>
                                  </a>
                                ),
                              )}
                            </div>
                          )}
                        </>
                      )}
                      {editionId !== m.id && m.reactions !== undefined && m.reactions.length > 0 && (
                        <div className="fil-reactions">
                          {m.reactions.map((r) => (
                            <button
                              key={r.emoji}
                              type="button"
                              className={`fil-reaction-pastille${r.reacted ? ' est-active' : ''}`}
                              aria-pressed={r.reacted}
                              aria-label={t(r.reacted ? 'fil.reaction_retirer' : 'fil.reaction_ajouter', {
                                emoji: r.emoji,
                                compte: String(r.count),
                              })}
                              title={r.authors.length > 0 ? r.authors.join(', ') : undefined}
                              disabled={onReagir === undefined}
                              onClick={() => void envoyerReaction(m.id, r.emoji)}
                            >
                              <span aria-hidden="true">{r.emoji}</span>
                              <span className="fil-reaction-compte">{r.count}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    {editionId !== m.id && (
                      <div
                        className={`fil-outils-exterieurs${
                          reactionOuverteId === m.id || menuMessageId === m.id ? ' ouvert' : ''
                        }`}
                      >
                        {onReagir !== undefined && (
                          <button
                            type="button"
                            className="fil-reaction-ajouter"
                            aria-label={t('fil.reagir')}
                            title={t('fil.reagir')}
                            aria-expanded={reactionOuverteId === m.id}
                            onClick={() => {
                              setEmojiLibre('');
                              setMenuMessageId(null);
                              setReactionOuverteId((courant) => (courant === m.id ? null : m.id));
                            }}
                          >
                            <IconeReagir className="icone-mini" />
                          </button>
                        )}
                        <button
                          type="button"
                          className="fil-reaction-ajouter"
                          aria-label={t('fil.plus_actions')}
                          title={t('fil.plus_actions')}
                          aria-expanded={menuMessageId === m.id}
                          onClick={() => {
                            setReactionOuverteId(null);
                            setMenuMessageId((courant) => (courant === m.id ? null : m.id));
                          }}
                        >
                          <IconePoints className="icone-mini" />
                        </button>
                      </div>
                    )}
                  </div>
                  {menuMessageId === m.id && (
                    <div
                      ref={menuMessageRef}
                      className={`fil-menu-contextuel${estAuteur ? ' est-mien' : ''}`}
                      role="menu"
                      aria-label={t('fil.plus_actions')}
                    >
                      <div className="fil-menu-contextuel-actions">
                        <button
                          type="button"
                          role="menuitem"
                          className="fil-menu-action"
                          onClick={() => {
                            setMenuMessageId(null);
                            setReponseA(m);
                            requestAnimationFrame(() => compositeurRef.current?.focus());
                          }}
                        >
                          <IconeRepondre className="icone-mini" />
                          <span>{t('fil.repondre')}</span>
                        </button>
                        {modifiable && (
                          <button
                            type="button"
                            role="menuitem"
                            className="fil-menu-action"
                            onClick={() => {
                              setMenuMessageId(null);
                              setEditionId(m.id);
                              setEditionCorps(m.body);
                            }}
                          >
                            <IconeCrayon className="icone-mini" />
                            <span>{t('fil.modifier')}</span>
                          </button>
                        )}
                        {supprimable && (
                          <button
                            type="button"
                            role="menuitem"
                            className="fil-menu-action est-danger"
                            disabled={suppression.enCours}
                            onClick={() => {
                              setMenuMessageId(null);
                              setASupprimer(m.id);
                            }}
                          >
                            <IconePoubelle className="icone-mini" />
                            <span>{t('fil.supprimer')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  {reactionOuverteId === m.id && (
                    <div
                      ref={barreReactionRef}
                      className={`fil-reaction-barre${estAuteur ? ' est-mien' : ''}`}
                      role="group"
                      aria-label={t('fil.reagir')}
                    >
                      <div className="fil-reaction-rapides">
                        {EMOJIS_RAPIDES.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            className="fil-reaction-choix"
                            aria-label={emoji}
                            onClick={() => void envoyerReaction(m.id, emoji)}
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                      <form
                        className="fil-reaction-saisie"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void envoyerReaction(m.id, emojiLibre);
                        }}
                      >
                        <input
                          type="text"
                          value={emojiLibre}
                          maxLength={32}
                          aria-label={t('fil.emoji_recherche_placeholder')}
                          placeholder={t('fil.emoji_recherche_placeholder')}
                          onChange={(e) => setEmojiLibre(e.target.value)}
                        />
                        {estEmojiValide(emojiLibre.trim()) && (
                          <button type="submit" className="bouton-compact">
                            {t('fil.emoji_envoyer')}
                          </button>
                        )}
                      </form>
                      {emojisFiltres.length > 0 && (
                        <div className="fil-reaction-grille">
                          {emojisFiltres.map((item) => (
                            <button
                              key={item.emoji}
                              type="button"
                              className="fil-reaction-choix"
                              aria-label={item.emoji}
                              onClick={() => void envoyerReaction(m.id, item.emoji)}
                            >
                              {item.emoji}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div ref={basRef} aria-hidden="true" />
      </div>

      {reponseA !== null && (
        <div className="fil-reponse-banniere" role="status">
          <div className="fil-reponse-banniere-texte">
            <strong>{t('fil.repondre_a', { nom: reponseA.author_name })}</strong>
            <span>{reponseA.body}</span>
          </div>
          <button
            type="button"
            className="bouton-icone-discret"
            aria-label={t('fil.annuler_reponse')}
            onClick={() => setReponseA(null)}
          >
            {t('fil.fermer_symbole')}
          </button>
        </div>
      )}

      {piecesBrouillon.length > 0 && (
        <div className="fil-pieces-brouillon">
          {piecesBrouillon.map((pj) => (
            <div key={pj.idLocal} className="fil-piece-brouillon-item">
              {pj.previewUrl !== null ? (
                <img src={pj.previewUrl} alt={pj.filename} className="fil-piece-brouillon-thumb" />
              ) : (
                <IconeDocument className="icone-mini" />
              )}
              <span className="fil-piece-brouillon-nom">{pj.filename}</span>
              <span className="fil-piece-doc-taille">{formaterTailleFichier(pj.size_bytes)}</span>
              <button
                type="button"
                className="bouton-icone-discret"
                aria-label={t('fil.retirer_piece_jointe', { nom: pj.filename })}
                onClick={() => setPiecesBrouillon((liste) => liste.filter((x) => x.idLocal !== pj.idLocal))}
              >
                {t('fil.fermer_symbole')}
              </button>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={envoyer} className="fil-compositeur">
        <input
          ref={fichierInputRef}
          type="file"
          multiple
          accept={MIMES_ACCEPTES_INPUT}
          className="sr-only"
          onChange={(e) => void surSelectionFichiers(e)}
        />
        <button
          type="button"
          className="fil-compositeur-joindre"
          disabled={preparationPj || envoi.enCours || piecesBrouillon.length >= MAX_PIECES_PAR_MESSAGE}
          aria-label={t('fil.joindre_fichier')}
          title={t('fil.joindre_fichier')}
          onClick={() => fichierInputRef.current?.click()}
        >
          <IconeTrombone className="icone-mini" />
        </button>
        <textarea
          ref={compositeurRef}
          value={nouveau}
          rows={1}
          maxLength={longueurMax}
          aria-label={t('fil.nouveau_message')}
          placeholder={t('fil.nouveau_message')}
          onChange={(e) => {
            setNouveau(e.target.value);
            e.currentTarget.style.height = 'auto';
            e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 120)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && window.innerWidth >= 1024) {
              if ((nouveau.trim() !== '' || piecesBrouillon.length > 0) && !envoi.enCours && !preparationPj) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }
          }}
        />
        <button
          type="submit"
          className="fil-compositeur-envoyer"
          disabled={(nouveau.trim() === '' && piecesBrouillon.length === 0) || envoi.enCours || preparationPj}
          aria-label={envoi.enCours ? t('commun.envoi') : t('fil.envoyer')}
          title={envoi.enCours ? t('commun.envoi') : t('fil.envoyer')}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M22 2L11 13" />
            <path d="M22 2L15 22L11 13L2 9L22 2Z" />
          </svg>
        </button>
      </form>

      <DialogueConfirmation
        ouvert={aSupprimer !== null}
        titre={t('confirm.fil.supprimer.titre')}
        consequence={t('confirm.fil.supprimer.consequence')}
        reversible={false}
        libelleConfirmer={t('confirm.fil.supprimer.action')}
        danger
        onConfirmer={() => {
          const cible = aSupprimer;
          setASupprimer(null);
          if (cible !== null) supprimer(cible);
        }}
        onAnnuler={() => setASupprimer(null)}
      />

      {imageAgrandie !== null && (
        <div
          className="fil-visionneuse-pj"
          role="dialog"
          aria-modal="true"
          aria-label={imageAgrandie.filename}
          onClick={() => setImageAgrandie(null)}
        >
          <button
            type="button"
            className="fil-visionneuse-pj-fermer"
            aria-label={t('fil.fermer_image')}
            onClick={() => setImageAgrandie(null)}
          >
            {t('fil.fermer_symbole')}
          </button>
          <img
            src={imageAgrandie.url}
            alt={imageAgrandie.filename}
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
