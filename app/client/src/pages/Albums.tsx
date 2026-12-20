import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { libelleJour } from '../agenda/format';
import {
  creerAlbum,
  listerAlbums,
  listerPhotosAlbum,
  notifierAjoutPhotos,
  retirerPhotoAlbum,
  supprimerAlbum,
  telechargerArchiveSelection,
  televerserPhotosAlbum,
  urlArchiveAlbum,
  type Album,
  type PhotoAlbum,
} from '../api/immich';
import { BarreAjout } from '../components/BarreAjout';
import { ChargementPage, SqueletteCarte } from '../components/ChargementPage';
import { DialogueConfirmation } from '../components/DialogueConfirmation';
import { EnteteGroupe } from '../components/EnteteGroupe';
import { Erreur, messageDe } from '../components/Erreur';
import { useGroupe, useTempsReelGroupe } from '../components/FournisseurGroupe';
import { IconeCamera, IconePoubelle } from '../components/Icones';
import { fusionnerEtats, premiereErreur } from '../hooks/etatsLecture';
import { useLecture } from '../hooks/useLecture';
import { useSoumission } from '../hooks/useSoumission';
import { t } from '../i18n';
import { lienAlbum, lienAlbums } from '../lib/liens';
import { cleAccord } from '../lib/pluriel';

function declencherTelechargementUrl(url: string, nomFichier?: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = nomFichier ?? '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

interface RepertoirePoignee {
  getFileHandle(
    nom: string,
    options?: { create?: boolean },
  ): Promise<{
    createWritable(): Promise<{
      write(data: Blob): Promise<void>;
      close(): Promise<void>;
    }>;
  }>;
}

type SelecteurDossier = (options?: { mode?: 'read' | 'readwrite' }) => Promise<RepertoirePoignee>;

function extraireNomFichier(reponse: Response, index: number, kind: PhotoAlbum['kind']): string {
  const cd = reponse.headers.get('content-disposition');
  if (cd !== null) {
    const matchUtf8 = cd.match(/filename\*=UTF-8''([^;]+)/i);
    if (matchUtf8?.[1] !== undefined) {
      try {
        return decodeURIComponent(matchUtf8[1].trim());
      } catch {
        // Ignoré, on retombe sur `filename=`.
      }
    }
    const match = cd.match(/filename="?([^";]+)"?/i);
    if (match?.[1] !== undefined && match[1].trim() !== '') {
      return match[1].trim();
    }
  }
  const ct = reponse.headers.get('content-type') ?? '';
  let ext = kind === 'video' ? 'mp4' : 'jpg';
  if (ct.includes('png')) ext = 'png';
  else if (ct.includes('webp')) ext = 'webp';
  else if (ct.includes('heic')) ext = 'heic';
  else if (ct.includes('quicktime')) ext = 'mov';
  return `media-${String(index + 1).padStart(3, '0')}.${ext}`;
}

function DialogueChoixTelechargement({
  ouvert,
  enCours,
  onChoisirZip,
  onChoisirDossier,
  onFermer,
}: {
  ouvert: boolean;
  enCours: boolean;
  onChoisirZip: () => void;
  onChoisirDossier: () => void;
  onFermer: () => void;
}) {
  const dialogue = useRef<HTMLDialogElement>(null);
  const boutonAnnuler = useRef<HTMLButtonElement>(null);
  const ouvrant = useRef<Element | null>(null);
  const idTitre = useId();
  const idDesc = useId();

  useEffect(() => {
    const el = dialogue.current;
    if (el === null) return;
    if (ouvert && !el.open) {
      ouvrant.current = document.activeElement;
      el.showModal();
      boutonAnnuler.current?.focus();
    } else if (!ouvert && el.open) {
      el.close();
      if (ouvrant.current instanceof HTMLElement) ouvrant.current.focus();
      ouvrant.current = null;
    }
  }, [ouvert]);

  useEffect(() => {
    const el = dialogue.current;
    return () => {
      if (el?.open === true) el.close();
    };
  }, []);

  return (
    <dialog
      ref={dialogue}
      className="dialogue-confirmation"
      aria-labelledby={idTitre}
      aria-describedby={idDesc}
      onCancel={(e) => {
        e.preventDefault();
        onFermer();
      }}
      onClose={() => {
        if (ouvert) onFermer();
      }}
    >
      <h2 id={idTitre}>{t('photos.telecharger_choix_titre')}</h2>
      <p id={idDesc}>{t('photos.telecharger_choix_desc')}</p>
      <div className="gp-modal-choix">
        <button type="button" className="gp-choix-option" disabled={enCours} onClick={onChoisirZip}>
          <strong>{t('photos.telecharger_choix_zip')}</strong>
          <span>{t('photos.telecharger_choix_zip_desc')}</span>
        </button>
        <button type="button" className="gp-choix-option" disabled={enCours} onClick={onChoisirDossier}>
          <strong>{t('photos.telecharger_choix_dossier')}</strong>
          <span>{t('photos.telecharger_choix_dossier_desc')}</span>
        </button>
      </div>
      <div className="dialogue-actions">
        <button type="button" ref={boutonAnnuler} onClick={onFermer}>
          {t('commun.annuler')}
        </button>
      </div>
    </dialog>
  );
}

/**
 * Visionneuse plein écran bâtie sur `<dialog>` + `showModal()` : focus déplacé à l'ouverture et piégé, fermeture par Échap,
 * reste de la page inerte. Elle n'est montée que pendant qu'une photo est ouverte ; au démontage, le focus retourne à la
 * vignette d'origine et le défilement de la page est rendu.
 */
function Visionneuse({
  photo,
  photos,
  index,
  total,
  peutRetirer,
  onAllerA,
  onRetirer,
  onPrecedent,
  onSuivant,
  onFermer,
}: {
  photo: PhotoAlbum;
  photos: readonly PhotoAlbum[];
  index: number;
  total: number;
  peutRetirer: boolean;
  onAllerA: (p: PhotoAlbum) => void;
  onRetirer: (p: PhotoAlbum) => void;
  onPrecedent: (() => void) | null;
  onSuivant: (() => void) | null;
  onFermer: () => void;
}) {
  const dialogue = useRef<HTMLDialogElement>(null);
  const geste = useRef<{ x: number; y: number; axe: 'h' | 'v' | null } | null>(null);
  const [decalageX, setDecalageX] = useState(0);
  const [decalageY, setDecalageY] = useState(0);
  const [infosOuvertes, setInfosOuvertes] = useState(false);
  const [menuOuvert, setMenuOuvert] = useState(false);
  const [modeImmersif, setModeImmersif] = useState(false);

  useEffect(() => {
    const el = dialogue.current;
    if (el === null) return;
    const ouvrant = document.activeElement;
    const debordement = document.body.style.overflow;
    el.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = debordement;
      if (el.open) el.close();
      if (ouvrant instanceof HTMLElement) ouvrant.focus();
    };
  }, []);

  useEffect(() => {
    const surTouche = (e: KeyboardEvent): void => {
      if (e.key === 'ArrowLeft' && onPrecedent !== null) onPrecedent();
      else if (e.key === 'ArrowRight' && onSuivant !== null) onSuivant();
    };
    window.addEventListener('keydown', surTouche);
    return () => window.removeEventListener('keydown', surTouche);
  }, [onPrecedent, onSuivant]);

  // Préchargement silencieux des médias adjacents (N-1 et N+1) pour un swipe sans latence.
  useEffect(() => {
    for (const voisin of [photos[index - 1], photos[index + 1]]) {
      if (voisin !== undefined && voisin.kind === 'image') {
        const pre = new Image();
        pre.src = voisin.preview_url;
      }
    }
  }, [photos, index]);

  const opaciteFond = decalageY > 0 ? Math.max(0.25, 1 - decalageY / 260) : undefined;
  const transformation =
    decalageX !== 0 || decalageY !== 0 ? `translate(${decalageX}px, ${decalageY}px)` : undefined;
  const dateMedia = photo.taken_at;

  return (
    <dialog
      ref={dialogue}
      aria-label={t('photos.visionneuse')}
      className="visionneuse"
      onCancel={(e) => {
        e.preventDefault();
        onFermer();
      }}
    >
      <div
        className={`visionneuse-modale${modeImmersif ? ' visionneuse-immersive' : ''}`}
        style={opaciteFond !== undefined ? { opacity: opaciteFond } : undefined}
        onClick={(e) => {
          setMenuOuvert(false);
          if (e.target === e.currentTarget) onFermer();
        }}
      >
        <div className="visionneuse-barre">
          <div className="barre-compacte">
            <button
              type="button"
              className="visionneuse-bouton-icone"
              onClick={onFermer}
              aria-label={t('photos.fermer_visionneuse')}
            >
              {t('photos.symbole_fermer')}
            </button>
            <div className="visionneuse-meta">
              <span className="visionneuse-compteur">
                {t('photos.compteur_visionneuse', { courant: String(index + 1), total: String(total) })}
              </span>
              {dateMedia !== null && (
                <span className="visionneuse-date-sous">{libelleJour(dateMedia.slice(0, 10))}</span>
              )}
            </div>
          </div>
          <div className="visionneuse-menu-wrap">
            <button
              type="button"
              className="visionneuse-bouton-icone"
              aria-label={t('photos.options_media')}
              aria-expanded={menuOuvert}
              onClick={(e) => {
                e.stopPropagation();
                setMenuOuvert((v) => !v);
              }}
            >
              {t('photos.symbole_menu')}
            </button>
            {menuOuvert && (
              <div className="visionneuse-menu" role="menu">
                <a
                  href={photo.original_url}
                  download
                  target="_blank"
                  rel="noreferrer"
                  role="menuitem"
                  onClick={() => setMenuOuvert(false)}
                >
                  {t('photos.telecharger_original')}
                </a>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setInfosOuvertes((v) => !v);
                    setMenuOuvert(false);
                  }}
                >
                  {t('photos.infos')}
                </button>
                {peutRetirer && (
                  <button
                    type="button"
                    role="menuitem"
                    className="visionneuse-menu-danger"
                    onClick={() => {
                      setMenuOuvert(false);
                      onRetirer(photo);
                    }}
                  >
                    {t('photos.selection_retirer')}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
        <div
          className="visionneuse-scene"
          onTouchStart={(e) => {
            const t0 = e.touches[0];
            if (e.touches.length === 1 && t0 !== undefined) {
              geste.current = { x: t0.clientX, y: t0.clientY, axe: null };
            } else {
              geste.current = null;
            }
          }}
          onTouchMove={(e) => {
            const t1 = e.touches[0];
            if (geste.current === null || t1 === undefined) return;
            const dx = t1.clientX - geste.current.x;
            const dy = t1.clientY - geste.current.y;
            if (geste.current.axe === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
              geste.current.axe = Math.abs(dx) >= Math.abs(dy) ? 'h' : 'v';
            }
            if (geste.current.axe === 'h') {
              setDecalageX(dx);
            } else if (geste.current.axe === 'v' && dy > 0) {
              setDecalageY(dy);
            }
          }}
          onTouchEnd={() => {
            if (geste.current?.axe === 'h') {
              if (decalageX <= -50 && onSuivant !== null) onSuivant();
              else if (decalageX >= 50 && onPrecedent !== null) onPrecedent();
            } else if (geste.current?.axe === 'v' && decalageY >= 80) {
              onFermer();
            }
            geste.current = null;
            setDecalageX(0);
            setDecalageY(0);
          }}
          onTouchCancel={() => {
            geste.current = null;
            setDecalageX(0);
            setDecalageY(0);
          }}
        >
          {onPrecedent !== null && (
            <button
              type="button"
              className="visionneuse-fleche visionneuse-fleche-gauche"
              onClick={onPrecedent}
              aria-label={t('photos.precedent')}
            >
              {t('agenda.fleche_precedent')}
            </button>
          )}
          <div
            className="visionneuse-media-cadre"
            style={transformation !== undefined ? { transform: transformation } : undefined}
            onClick={(e) => {
              e.stopPropagation();
              setMenuOuvert(false);
              if (photo.kind === 'image') setModeImmersif((v) => !v);
            }}
          >
            {photo.kind === 'video' ? (
              <video
                key={photo.immich_asset_id}
                src={photo.original_url}
                poster={photo.preview_url}
                controls
                playsInline
                preload="metadata"
                className="visionneuse-image"
              />
            ) : (
              <img key={photo.immich_asset_id} src={photo.preview_url} alt={t('photos.apercu_alt')} className="visionneuse-image" />
            )}
          </div>
          {onSuivant !== null && (
            <button
              type="button"
              className="visionneuse-fleche visionneuse-fleche-droite"
              onClick={onSuivant}
              aria-label={t('photos.suivant')}
            >
              {t('agenda.fleche_suivant')}
            </button>
          )}
        </div>

        {infosOuvertes && (
          <div className="visionneuse-infos">
            <dl className="visionneuse-infos-grille">
              <div>
                <dt>{t('photos.infos_date')}</dt>
                <dd>{dateMedia !== null ? libelleJour(dateMedia.slice(0, 10)) : '—'}</dd>
              </div>
              <div>
                <dt>{t('photos.infos_type')}</dt>
                <dd>{t(photo.kind === 'video' ? 'photos.infos_type_video' : 'photos.infos_type_photo')}</dd>
              </div>
            </dl>
          </div>
        )}

        {photos.length > 1 && !modeImmersif && (
          <div className="gp-filmstrip" role="navigation" aria-label={t('photos.visionneuse')}>
            {photos.map((p, i) => (
              <button
                key={p.immich_asset_id}
                type="button"
                className={`gp-filmstrip-item${i === index ? ' is-active' : ''}`}
                aria-label={t('photos.compteur_visionneuse', { courant: String(i + 1), total: String(total) })}
                onClick={() => onAllerA(p)}
              >
                <img src={p.thumbnail_url} alt={''} loading="lazy" />
              </button>
            ))}
          </div>
        )}
      </div>
    </dialog>
  );
}

/** Page Photos / Albums Immich d'un groupe (lot 11). L'album ouvert est dans la route (`…/albums/:albumId`) : « retour » le referme. */
export function Albums({
  groupId,
  albumId,
  onNotificationsLues,
}: {
  groupId: string;
  albumId?: string | undefined;
  onNotificationsLues?: (() => void) | undefined;
}) {
  const { groupe, etat: etatGroupe, erreur: erreurGroupe, rechargerGroupe } = useGroupe();
  // `null` = fonctionnalité encore inconnue : les albums ne sont lus qu'une fois le groupe connu.
  const photosActives = groupe?.fonctionnalites.photos ?? null;
  const {
    donnees,
    etat: etatLecture,
    erreur: erreurLecture,
    recharger,
  } = useLecture(
    () => (photosActives === null ? Promise.resolve(null) : photosActives ? listerAlbums(groupId) : Promise.resolve<Album[]>([])),
    [groupId, photosActives],
  );
  // Entre l'arrivée du groupe et le relancement de la lecture, `donnees` est encore `null` en `pret` : on reste en squelette.
  const etatAlbums = photosActives !== null && donnees === null && etatLecture === 'pret' ? 'chargement' : etatLecture;
  const etat = fusionnerEtats(etatGroupe, etatAlbums);
  const erreurEcran = premiereErreur(erreurGroupe, erreurLecture);
  const surLues = useRef(onNotificationsLues);
  surLues.current = onNotificationsLues;
  useEffect(() => {
    if (etat === 'pret' && donnees !== null) surLues.current?.();
  }, [etat, donnees]);
  // Albums modifiés depuis la lecture (création, synchronisation, retrait) : prennent le pas sur ceux lus.
  const [albumsLocaux, setAlbumsLocaux] = useState<Album[] | null>(null);
  const [albumActif, setAlbumActif] = useState<Album | null>(null);
  const [photos, setPhotos] = useState<PhotoAlbum[]>([]);
  const [photoSelectionnee, setPhotoSelectionnee] = useState<PhotoAlbum | null>(null);
  const [photoARetirer, setPhotoARetirer] = useState<PhotoAlbum | null>(null);
  const [albumADetacher, setAlbumADetacher] = useState<Album | null>(null);
  const [nouveauTitre, setNouveauTitre] = useState('');
  const [filtreMedia, setFiltreMedia] = useState<'all' | 'image' | 'video'>('all');
  const [selectionIds, setSelectionIds] = useState<string[]>([]);
  const [ratiosMesures, setRatiosMesures] = useState<Record<string, number>>({});
  const [confirmerRetraitLot, setConfirmerRetraitLot] = useState(false);
  const [choixTelechargementOuvert, setChoixTelechargementOuvert] = useState(false);
  const [telechargementDossier, setTelechargementDossier] = useState<{ courant: number; total: number } | null>(null);
  const [telechargementDossierTermine, setTelechargementDossierTermine] = useState(false);
  const [menuAlbumOuvert, setMenuAlbumOuvert] = useState(false);
  const appuiLongRef = useRef<{
    timer: ReturnType<typeof setTimeout> | null;
    x: number;
    y: number;
    declenche: boolean;
  }>({ timer: null, x: 0, y: 0, declenche: false });
  // Envoi fichier par fichier : `fait` compte les fichiers terminés (réussis ou non), `total` ceux de la sélection.
  const [envoi, setEnvoi] = useState<{ fait: number; total: number } | null>(null);
  const annulationEnvoi = useRef<AbortController | null>(null);
  // La garde de double envoi est celle de `useSoumission` : le hook porte aussi une boucle, la progression (`envoi`) restant ici.
  const envoiSoumission = useSoumission();
  const envoiEnCours = envoiSoumission.enCours;
  // Album que la route désigne MAINTENANT : une réponse tardive (relecture après envoi, synchronisation) ne doit pas
  // reposer l'album qu'on vient de quitter. Posé dans un effet pour rester juste sous StrictMode.
  const albumCourant = useRef<string | undefined>(undefined);
  const [survolDepot, setSurvolDepot] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const creation = useSoumission();
  const synchro = useSoumission();
  const retrait = useSoumission();
  const telechargementSelection = useSoumission();

  const relire = (): void => {
    setAlbumsLocaux(null);
    if (etatGroupe === 'erreur') rechargerGroupe();
    recharger();
  };
  const albums = albumsLocaux ?? donnees ?? [];
  const majAlbums = (maj: (courants: Album[]) => Album[]): void =>
    setAlbumsLocaux((precedents) => maj(precedents ?? donnees ?? []));

  /** Lit un album et ses photos (avec `forcerSync`, après resynchronisation avec Immich). Sans effet si la route a changé entre-temps. */
  const chargerAlbum = async (id: string, forcerSync = false): Promise<void> => {
    setErreur(null);
    try {
      const res = await listerPhotosAlbum(groupId, id, forcerSync);
      if (albumCourant.current !== id) return;
      setAlbumActif(res.album);
      setPhotos(res.photos);
      majAlbums((courants) => courants.map((a) => (a.id === res.album.id ? res.album : a)));
    } catch (err: unknown) {
      if (albumCourant.current !== id) return;
      setErreur(messageDe(err));
    }
  };

  // Ouvrir un album, c'est changer de route : une entrée d'historique, que « retour » referme.
  const ouvrirAlbum = (album: Album): void => {
    window.location.hash = lienAlbum(groupId, album.id);
  };

  useTempsReelGroupe({
    onOuvert: () => {
      if (albumCourant.current !== undefined) {
        void chargerAlbum(albumCourant.current);
      } else {
        relire();
      }
    },
    onEvenement: (e) => {
      if (e.ressource !== 'album' && e.ressource !== 'photo') return;
      const courant = albumCourant.current;
      if (courant !== undefined) {
        if (e.type === 'album.supprime' && e.id === courant) {
          window.location.hash = lienAlbums(groupId);
          return;
        }
        if (e.ressource === 'photo' && e.parent_id === courant) {
          if (e.type === 'photo.retiree') {
            setPhotos((precedentes) => precedentes.filter((p) => p.immich_asset_id !== e.id));
            setSelectionIds((precedents) => precedents.filter((id) => id !== e.id));
            setPhotoSelectionnee((courante) => (courante?.immich_asset_id === e.id ? null : courante));
          }
          void chargerAlbum(courant);
        }
        return;
      }
      relire();
    },
  });

  // Changer d'album ou quitter la page coupe l'envoi en cours : sinon la boucle tournerait sans écran ni bouton d'annulation,
  // et sa progression s'afficherait sur l'album suivant.
  useEffect(() => {
    albumCourant.current = albumId;
    setSelectionIds([]);
    setRatiosMesures({});
    setConfirmerRetraitLot(false);
    setChoixTelechargementOuvert(false);
    setTelechargementDossier(null);
    setTelechargementDossierTermine(false);
    return () => {
      albumCourant.current = undefined;
      annulationEnvoi.current?.abort();
      if (appuiLongRef.current.timer !== null) {
        clearTimeout(appuiLongRef.current.timer);
        appuiLongRef.current.timer = null;
      }
    };
  }, [groupId, albumId]);

  // La route fait foi : un identifiant d'album absent la referme, un identifiant inconnu laisse la liste et affiche l'erreur.
  // Rien n'est lu tant que les photos ne sont pas connues comme activées (un lien collé sur un groupe sans photos n'appelle pas Immich).
  useEffect(() => {
    if (albumId === undefined) {
      setAlbumActif(null);
      setPhotos([]);
      setPhotoSelectionnee(null);
      return;
    }
    if (photosActives !== true) return;
    let abandonne = false;
    setErreur(null);
    listerPhotosAlbum(groupId, albumId)
      .then((res) => {
        if (abandonne) return;
        setAlbumActif(res.album);
        setPhotos(res.photos);
        setAlbumsLocaux((precedents) => (precedents === null ? null : precedents.map((a) => (a.id === res.album.id ? res.album : a))));
      })
      .catch((err: unknown) => {
        if (abandonne) return;
        setAlbumActif(null);
        setPhotos([]);
        setErreur(messageDe(err));
      });
    return () => {
      abandonne = true;
    };
  }, [groupId, albumId, photosActives]);

  const soumettreCreation = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (nouveauTitre.trim() === '') return;
    setErreur(null);
    try {
      await creation.lancer(async () => {
        const cree = await creerAlbum(groupId, nouveauTitre.trim());
        setNouveauTitre('');
        majAlbums((courants) => [cree, ...courants]);
        ouvrirAlbum(cree);
      });
    } catch (err: unknown) {
      setErreur(messageDe(err));
    }
  };

  /** Envoie les fichiers un par un : la progression est réelle, et l'annulation coupe la requête en cours. */
  const envoyerFichiers = async (fichiers: FileList | readonly File[]): Promise<void> => {
    if (albumActif === null || fichiers.length === 0) return;
    const idAlbum = albumActif.id;
    const liste = Array.from(fichiers);
    await envoiSoumission.lancer(async () => {
      const controle = new AbortController();
      annulationEnvoi.current = controle;
      setErreur(null);
      setEnvoi({ fait: 0, total: liste.length });
      const echecs: string[] = [];
      let premiereErreurEnvoi: unknown = null;
      let fait = 0;
      for (const fichier of liste) {
        if (controle.signal.aborted) break;
        try {
          await televerserPhotosAlbum(groupId, idAlbum, [fichier], controle.signal, false);
        } catch (err: unknown) {
          if (controle.signal.aborted) break;
          echecs.push(fichier.name);
          premiereErreurEnvoi ??= err;
        }
        fait += 1;
        setEnvoi({ fait, total: liste.length });
      }
      const envoyesReussis = fait - echecs.length;
      if (envoyesReussis > 0) {
        void notifierAjoutPhotos(groupId, idAlbum, envoyesReussis).catch(() => undefined);
      }
      annulationEnvoi.current = null;
      // Route changée ou page quittée : l'envoi a été coupé et son compte rendu n'a plus d'écran où s'afficher.
      if (albumCourant.current !== idAlbum) {
        setEnvoi(null);
        return;
      }
      const messages: string[] = [];
      // « Au moins » : une requête coupée après réception du corps par le serveur a pu ajouter sa photo sans qu'on le sache.
      if (controle.signal.aborted) messages.push(t('photos.envoi_annule', { fait: String(fait - echecs.length), total: String(liste.length) }));
      if (echecs.length > 0) {
        messages.push(t(cleAccord('photos.envoi_echecs', echecs.length), { n: String(echecs.length), noms: echecs.join(', ') }));
        messages.push(messageDe(premiereErreurEnvoi));
      }
      // Relecture même après annulation ou échec partiel : des fichiers ont pu partir.
      await chargerAlbum(idAlbum, true);
      setEnvoi(null);
      // Concaténé, pas écrasé : la relecture a pu poser sa propre erreur, que la grille périmée rend indispensable.
      if (messages.length > 0 && albumCourant.current === idAlbum) {
        setErreur((courante) => [courante, ...messages].filter((m): m is string => m !== null && m !== '').join(' '));
      }
    });
  };

  const surDepot = (e: DragEvent<HTMLDivElement>): void => {
    e.preventDefault();
    setSurvolDepot(false);
    if (e.dataTransfer.files.length > 0) {
      void envoyerFichiers(e.dataTransfer.files);
    }
  };

  const retirerPhoto = async (photo: PhotoAlbum): Promise<void> => {
    if (albumActif === null) return;
    const idAlbum = albumActif.id;
    setErreur(null);
    try {
      await retrait.lancer(async () => {
        await retirerPhotoAlbum(groupId, idAlbum, photo.immich_asset_id);
        setPhotos((courantes) => courantes.filter((p) => p.immich_asset_id !== photo.immich_asset_id));
        setSelectionIds((courants) => courants.filter((id) => id !== photo.immich_asset_id));
        setAlbumActif((courant) =>
          courant !== null && courant.id === idAlbum
            ? { ...courant, asset_count: Math.max(0, courant.asset_count - 1) }
            : courant,
        );
        majAlbums((courants) =>
          courants.map((a) => (a.id === idAlbum ? { ...a, asset_count: Math.max(0, a.asset_count - 1) } : a)),
        );
        if (photoSelectionnee?.immich_asset_id === photo.immich_asset_id) {
          setPhotoSelectionnee(null);
        }
        await chargerAlbum(idAlbum, true);
      });
    } catch (err: unknown) {
      setErreur(messageDe(err));
    }
  };

  const detacherAlbum = async (album: Album): Promise<void> => {
    setErreur(null);
    try {
      await retrait.lancer(async () => {
        await supprimerAlbum(groupId, album.id);
        if (albumActif?.id === album.id) window.location.hash = lienAlbums(groupId);
        // Retrait local : pas de relecture, donc pas de squelette ni de clignotement.
        majAlbums((courants) => courants.filter((a) => a.id !== album.id));
      });
    } catch (err: unknown) {
      setErreur(messageDe(err));
    }
  };

  const telechargerSelection = async (): Promise<void> => {
    if (albumActif === null || selectionIds.length === 0) return;
    setErreur(null);
    try {
      await telechargementSelection.lancer(async () => {
        const blob = await telechargerArchiveSelection(groupId, albumActif.id, selectionIds);
        const url = URL.createObjectURL(blob);
        declencherTelechargementUrl(url, `${albumActif.title}.zip`);
        URL.revokeObjectURL(url);
      });
    } catch (err: unknown) {
      setErreur(messageDe(err));
    }
  };

  const telechargerAlbumEnDossier = async (): Promise<void> => {
    if (albumActif === null || photos.length === 0) return;
    const idAlbum = albumActif.id;
    const listePhotos = [...photos];
    setErreur(null);
    setTelechargementDossierTermine(false);

    const fenetre: Window & { showDirectoryPicker?: SelecteurDossier } = window;
    if ('showDirectoryPicker' in fenetre && typeof fenetre.showDirectoryPicker === 'function') {
      let poigneeDossier: RepertoirePoignee;
      try {
        poigneeDossier = await fenetre.showDirectoryPicker({ mode: 'readwrite' });
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErreur(messageDe(err));
        return;
      }
      setTelechargementDossier({ courant: 0, total: listePhotos.length });
      try {
        for (let i = 0; i < listePhotos.length; i += 1) {
          if (albumCourant.current !== idAlbum) return;
          const p = listePhotos[i];
          if (p === undefined) continue;
          setTelechargementDossier({ courant: i + 1, total: listePhotos.length });
          const reponse = await fetch(p.original_url, { credentials: 'same-origin' });
          if (!reponse.ok) throw new Error('erreur.interne');
          const blob = await reponse.blob();
          const nomFichier = extraireNomFichier(reponse, i, p.kind);
          const poigneeFichier = await poigneeDossier.getFileHandle(nomFichier, { create: true });
          const flux = await poigneeFichier.createWritable();
          await flux.write(blob);
          await flux.close();
        }
        if (albumCourant.current === idAlbum) {
          setTelechargementDossierTermine(true);
        }
      } catch (err: unknown) {
        if (albumCourant.current === idAlbum) setErreur(messageDe(err));
      } finally {
        if (albumCourant.current === idAlbum) setTelechargementDossier(null);
      }
      return;
    }

    setTelechargementDossier({ courant: 0, total: listePhotos.length });
    try {
      for (let i = 0; i < listePhotos.length; i += 1) {
        if (albumCourant.current !== idAlbum) return;
        const p = listePhotos[i];
        if (p === undefined) continue;
        setTelechargementDossier({ courant: i + 1, total: listePhotos.length });
        declencherTelechargementUrl(p.original_url);
        if (i < listePhotos.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 350));
        }
      }
      if (albumCourant.current === idAlbum) {
        setTelechargementDossierTermine(true);
      }
    } finally {
      if (albumCourant.current === idAlbum) setTelechargementDossier(null);
    }
  };

  return (
    <section
      className={albumActif !== null ? `gp-page-dediee${survolDepot ? ' gp-survol-depot' : ''}` : 'page-groupe-pile'}
      onDragOver={
        albumActif !== null
          ? (e) => {
              e.preventDefault();
              setSurvolDepot(true);
            }
          : undefined
      }
      onDragLeave={
        albumActif !== null
          ? (e) => {
              if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
              setSurvolDepot(false);
            }
          : undefined
      }
      onDrop={albumActif !== null ? surDepot : undefined}
      onClick={albumActif !== null && menuAlbumOuvert ? () => setMenuAlbumOuvert(false) : undefined}
    >
      {albumActif === null ? (
        <EnteteGroupe ongletActif="photos" titre={t('photos.titre')} />
      ) : (
        <header className="gp-header">
          <div className="gp-header-gauche">
            <button
              type="button"
              className="gp-header-retour"
              aria-label={t('photos.retour_court')}
              disabled={envoiEnCours}
              onClick={() => {
                window.location.hash = lienAlbums(groupId);
              }}
            >
              {t('photos.symbole_retour')}
            </button>
            <div style={{ minWidth: 0 }}>
              <h1 className="gp-header-titre">{albumActif.title}</h1>
              <p className="discret ligne-meta" style={{ margin: 0 }}>
                {t(cleAccord('photos.compteur', photos.length), { n: String(photos.length) }).trim()}
              </p>
            </div>
          </div>
          <div className="gp-header-actions">
            {envoi === null ? (
              <label className="bouton bouton-primaire bouton-compact bouton-fichier">
                <span>{t('photos.ajouter_court')}</span>
                <input
                  type="file"
                  accept="image/*,video/*"
                  multiple
                  disabled={envoiEnCours}
                  className="champ-fichier-cache"
                  onChange={(e) => {
                    if (e.target.files !== null && e.target.files.length > 0) {
                      void envoyerFichiers(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />
              </label>
            ) : (
              <button type="button" className="bouton-compact" onClick={() => annulationEnvoi.current?.abort()}>
                {t('photos.envoi_annuler')}
              </button>
            )}
            <div className="gp-menu-wrap">
              <button
                type="button"
                className="gp-header-retour"
                aria-label={t('photos.options_album')}
                aria-expanded={menuAlbumOuvert}
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuAlbumOuvert((v) => !v);
                }}
              >
                {t('photos.symbole_menu')}
              </button>
              {menuAlbumOuvert && (
                <div className="gp-menu" role="menu">
                  {photos.length > 0 && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuAlbumOuvert(false);
                        setChoixTelechargementOuvert(true);
                      }}
                    >
                      {t('photos.telecharger_choix_titre')}
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    disabled={synchro.enCours}
                    onClick={() => {
                      setMenuAlbumOuvert(false);
                      synchro.lancer(() => chargerAlbum(albumActif.id, true)).catch((err: unknown) => setErreur(messageDe(err)));
                    }}
                  >
                    {synchro.enCours ? t('commun.chargement') : t('photos.synchroniser')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuAlbumOuvert(false);
                      setAlbumADetacher(albumActif);
                    }}
                  >
                    {t('photos.supprimer_album')}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
      )}

      <Erreur message={erreur} />

      <ChargementPage etat={etat} erreur={erreurEcran} onReessayer={relire} squelette={<SqueletteCarte />}>
        {groupe !== null && !groupe.fonctionnalites.photos ? (
          <div className="carte">
            <p className="discret">{t('erreur.immich.non_configure')}</p>
          </div>
        ) : albumActif === null ? (
          <>
            <BarreAjout
              onSubmit={(e) => void soumettreCreation(e)}
              libelleBouton={creation.enCours ? t('commun.creation') : t('photos.creer_album')}
              desactive={nouveauTitre.trim() === '' || creation.enCours}
            >
              <input
                type="text"
                value={nouveauTitre}
                onChange={(e) => setNouveauTitre(e.target.value)}
                aria-label={t('photos.nouvel_album')}
                placeholder={t('photos.titre_album_exemple')}
                required
              />
            </BarreAjout>

            {albums.length === 0 ? (
              <div className="carte">
                <p className="discret">{t('photos.aucun_album')}</p>
              </div>
            ) : (
              <div className="gp-albums-grille">
                {albums.map((a) => (
                  <div key={a.id} className="gp-album-carte">
                    <button type="button" className="gp-album-couverture" onClick={() => ouvrirAlbum(a)}>
                      {a.cover_url !== null ? (
                        <img src={a.cover_url} alt={''} loading="lazy" decoding="async" />
                      ) : (
                        <div className="gp-album-vide" aria-hidden="true">
                          <IconeCamera className="icone" />
                        </div>
                      )}
                      <div className="gp-album-voile" aria-hidden="true" />
                      <div className="gp-album-legende">
                        <strong className="gp-album-titre">{a.title}</strong>
                        <span className="gp-album-compteur">
                          {t(cleAccord('photos.compteur', a.asset_count), { n: String(a.asset_count) }).trim()}
                        </span>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="gp-album-supprimer"
                      aria-label={t('photos.supprimer_album')}
                      onClick={() => setAlbumADetacher(a)}
                    >
                      <IconePoubelle className="icone-mini" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            {telechargementDossier !== null && (
              <div className="carte carte-module-progression">
                <p role="status" className="discret ligne-meta">
                  {t('photos.telecharger_dossier_progression', {
                    courant: String(telechargementDossier.courant),
                    total: String(telechargementDossier.total),
                  })}
                </p>
                <div
                  className="barre-progression"
                  role="progressbar"
                  aria-label={t('photos.telecharger_choix_dossier')}
                  aria-valuemin={0}
                  aria-valuemax={telechargementDossier.total}
                  aria-valuenow={telechargementDossier.courant}
                >
                  <div
                    className="barre-progression-remplie"
                    style={{ width: `${(telechargementDossier.courant / telechargementDossier.total) * 100}%` }}
                  />
                </div>
              </div>
            )}

            {telechargementDossierTermine && (
              <p role="status" className="message-succes" style={{ margin: 0 }}>
                {t('photos.telecharger_dossier_termine')}
              </p>
            )}

            {envoi !== null && (
              <div className="carte carte-module-progression">
                <p role="status" className="discret ligne-meta">
                  {t('photos.envoi_progression', { courant: String(Math.min(envoi.fait + 1, envoi.total)), total: String(envoi.total) })}
                </p>
                <div
                  className="barre-progression"
                  role="progressbar"
                  aria-label={t('photos.envoi_en_cours')}
                  aria-valuemin={0}
                  aria-valuemax={envoi.total}
                  aria-valuenow={envoi.fait}
                >
                  <div className="barre-progression-remplie" style={{ width: `${(envoi.fait / envoi.total) * 100}%` }} />
                </div>
              </div>
            )}

            {(() => {
              const photosFiltrees =
                filtreMedia === 'all' ? photos : photos.filter((p) => p.kind === filtreMedia);
              const parJour = new Map<string, PhotoAlbum[]>();
              for (const p of photosFiltrees) {
                const jour = (p.taken_at ?? albumActif.created_at).slice(0, 10);
                const listeJour = parJour.get(jour);
                if (listeJour === undefined) parJour.set(jour, [p]);
                else listeJour.push(p);
              }
              const joursTries = Array.from(parJour.keys()).sort((a, b) => b.localeCompare(a));

              const basculerSelection = (assetId: string): void => {
                setSelectionIds((courante) =>
                  courante.includes(assetId) ? courante.filter((id) => id !== assetId) : [...courante, assetId],
                );
              };

              const retirerSelection = async (): Promise<void> => {
                if (albumActif === null || selectionIds.length === 0) return;
                const idAlbum = albumActif.id;
                const cibles = [...selectionIds];
                setErreur(null);
                try {
                  await retrait.lancer(async () => {
                    for (const idAsset of cibles) {
                      await retirerPhotoAlbum(groupId, idAlbum, idAsset);
                      setPhotos((courantes) => courantes.filter((p) => p.immich_asset_id !== idAsset));
                      setSelectionIds((courants) => courants.filter((id) => id !== idAsset));
                      setAlbumActif((courant) =>
                        courant !== null && courant.id === idAlbum
                          ? { ...courant, asset_count: Math.max(0, courant.asset_count - 1) }
                          : courant,
                      );
                      majAlbums((courants) =>
                        courants.map((a) =>
                          a.id === idAlbum ? { ...a, asset_count: Math.max(0, a.asset_count - 1) } : a,
                        ),
                      );
                    }
                    setSelectionIds([]);
                    await chargerAlbum(idAlbum, true);
                  });
                } catch (err: unknown) {
                  setErreur(messageDe(err));
                }
              };

              const selectionSet = new Set(selectionIds);
              const toutesSupprimables =
                selectionIds.length > 0 &&
                selectionIds.every((idAsset) => {
                  const p = photos.find((x) => x.immich_asset_id === idAsset);
                  return (
                    p !== undefined &&
                    groupe !== null &&
                    (groupe.mon_role === 'admin' || p.uploaded_by_membership_id === groupe.mon_appartenance_id)
                  );
                });

              return (
                <>
                  {selectionIds.length > 0 && (
                    <div className="gp-selection-bar">
                      <div className="barre-compacte">
                        <button type="button" className="bouton-compact" onClick={() => setSelectionIds([])}>
                          {t('photos.selection_tout_deselectionner')}
                        </button>
                        <strong>
                          {t(cleAccord('photos.selection', selectionIds.length), { n: String(selectionIds.length) })}
                        </strong>
                      </div>
                      <div className="barre-compacte">
                        <button
                          type="button"
                          className="bouton-compact bouton-primaire"
                          disabled={telechargementSelection.enCours}
                          onClick={() => void telechargerSelection()}
                        >
                          {telechargementSelection.enCours ? t('commun.chargement') : t('photos.telecharger_selection')}
                        </button>
                        {toutesSupprimables && (
                          <button
                            type="button"
                            className="bouton-compact"
                            disabled={retrait.enCours}
                            onClick={() => setConfirmerRetraitLot(true)}
                          >
                            {t('photos.selection_retirer')}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <div>
                    {photos.length > 0 && (
                      <div className="pills-row" role="group" aria-label={t('photos.titre')} style={{ marginBottom: 'var(--espace-3)' }}>
                        {(['all', 'image', 'video'] as const).map((f) => (
                          <button
                            key={f}
                            type="button"
                            className={`pill${filtreMedia === f ? ' is-active' : ''}`}
                            aria-pressed={filtreMedia === f}
                            onClick={() => setFiltreMedia(f)}
                          >
                            {t(f === 'all' ? 'photos.filtre_tout' : f === 'image' ? 'photos.filtre_photos' : 'photos.filtre_videos')}
                          </button>
                        ))}
                      </div>
                    )}

                    {photosFiltrees.length === 0 ? (
                      <p className="discret">{t('photos.aucune_photo')}</p>
                    ) : (
                      <div className={`gp-galerie-jours${selectionIds.length > 0 ? ' gp-selecting' : ''}`}>
                        {joursTries.map((jour) => (
                          <div key={jour}>
                            <h3 className="gp-jour-titre">{libelleJour(jour)}</h3>
                            <div className="gp-mosaic">
                              {(parJour.get(jour) ?? []).map((p) => {
                                const estSelectionnee = selectionSet.has(p.immich_asset_id);
                                const ratio =
                                  p.width !== null && p.height !== null && p.height > 0
                                    ? p.width / p.height
                                    : (ratiosMesures[p.immich_asset_id] ?? 4 / 3);
                                const largeurBase = Math.round(ratio * 150);
                                return (
                                  <figure
                                    key={p.immich_asset_id}
                                    className={`gp-tile${estSelectionnee ? ' is-selected' : ''}`}
                                    style={{ width: `${largeurBase}px`, flexGrow: Math.round(ratio * 100) }}
                                    onTouchStart={(e) => {
                                      if (appuiLongRef.current.timer !== null) {
                                        clearTimeout(appuiLongRef.current.timer);
                                        appuiLongRef.current.timer = null;
                                      }
                                      appuiLongRef.current.declenche = false;
                                      const toucher = e.touches[0];
                                      if (e.touches.length !== 1 || toucher === undefined) return;
                                      appuiLongRef.current.x = toucher.clientX;
                                      appuiLongRef.current.y = toucher.clientY;
                                      appuiLongRef.current.timer = setTimeout(() => {
                                        appuiLongRef.current.declenche = true;
                                        appuiLongRef.current.timer = null;
                                        setSelectionIds((courante) =>
                                          courante.includes(p.immich_asset_id) ? courante : [...courante, p.immich_asset_id],
                                        );
                                      }, 450);
                                    }}
                                    onTouchMove={(e) => {
                                      if (appuiLongRef.current.timer === null) return;
                                      const toucher = e.touches[0];
                                      if (
                                        toucher === undefined ||
                                        Math.hypot(
                                          toucher.clientX - appuiLongRef.current.x,
                                          toucher.clientY - appuiLongRef.current.y,
                                        ) > 10
                                      ) {
                                        clearTimeout(appuiLongRef.current.timer);
                                        appuiLongRef.current.timer = null;
                                      }
                                    }}
                                    onTouchEnd={() => {
                                      if (appuiLongRef.current.timer !== null) {
                                        clearTimeout(appuiLongRef.current.timer);
                                        appuiLongRef.current.timer = null;
                                      }
                                    }}
                                    onTouchCancel={() => {
                                      if (appuiLongRef.current.timer !== null) {
                                        clearTimeout(appuiLongRef.current.timer);
                                        appuiLongRef.current.timer = null;
                                      }
                                      appuiLongRef.current.declenche = false;
                                    }}
                                  >
                                    <button
                                      type="button"
                                      className="gp-check"
                                      aria-label={t('photos.selection_singulier', { n: '1' })}
                                      aria-pressed={estSelectionnee}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        basculerSelection(p.immich_asset_id);
                                      }}
                                    >
                                      {estSelectionnee ? '✓' : ''}
                                    </button>
                                    <button
                                      type="button"
                                      className="vignette-photo-bento vignette-photo-bouton"
                                      onClick={() => {
                                        if (appuiLongRef.current.declenche) {
                                          appuiLongRef.current.declenche = false;
                                          return;
                                        }
                                        if (selectionIds.length > 0) basculerSelection(p.immich_asset_id);
                                        else setPhotoSelectionnee(p);
                                      }}
                                    >
                                      <img
                                        src={p.thumbnail_url}
                                        alt={t('photos.vignette_alt')}
                                        loading="lazy"
                                        decoding="async"
                                        onLoad={(e) => {
                                          if ((p.width === null || p.height === null) && e.currentTarget.naturalHeight > 0) {
                                            const r = e.currentTarget.naturalWidth / e.currentTarget.naturalHeight;
                                            setRatiosMesures((prec) =>
                                              prec[p.immich_asset_id] === r ? prec : { ...prec, [p.immich_asset_id]: r },
                                            );
                                          }
                                        }}
                                      />
                                      {p.kind === 'video' && <span className="vignette-badge-video">{t('photos.badge_video')}</span>}
                                    </button>
                                  </figure>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                    <DialogueConfirmation
                      ouvert={confirmerRetraitLot}
                      titre={t('confirm.photos.retirer_lot.titre', { n: String(selectionIds.length) })}
                      consequence={t('confirm.photos.retirer_lot.consequence')}
                      reversible={true}
                      libelleConfirmer={t('confirm.photos.retirer_lot.action')}
                      danger={false}
                      onConfirmer={() => {
                        setConfirmerRetraitLot(false);
                        void retirerSelection();
                      }}
                      onAnnuler={() => setConfirmerRetraitLot(false)}
                    />
                  {photoSelectionnee !== null && (() => {
                    const index = photosFiltrees.findIndex((p) => p.immich_asset_id === photoSelectionnee.immich_asset_id);
                    const prec = index > 0 ? () => setPhotoSelectionnee(photosFiltrees[index - 1] ?? null) : null;
                    const suiv =
                      index >= 0 && index < photosFiltrees.length - 1
                        ? () => setPhotoSelectionnee(photosFiltrees[index + 1] ?? null)
                        : null;
                    const peutRetirerCourante =
                      groupe !== null &&
                      (groupe.mon_role === 'admin' || photoSelectionnee.uploaded_by_membership_id === groupe.mon_appartenance_id);
                    return (
                      <Visionneuse
                        photo={photoSelectionnee}
                        photos={photosFiltrees}
                        index={Math.max(0, index)}
                        total={photosFiltrees.length}
                        peutRetirer={peutRetirerCourante}
                        onAllerA={(p) => setPhotoSelectionnee(p)}
                        onRetirer={(p) => setPhotoARetirer(p)}
                        onPrecedent={prec}
                        onSuivant={suiv}
                        onFermer={() => setPhotoSelectionnee(null)}
                      />
                    );
                  })()}
                </>
              );
            })()}
          </>
        )}
      </ChargementPage>

      <DialogueChoixTelechargement
        ouvert={choixTelechargementOuvert && albumActif !== null}
        enCours={telechargementDossier !== null}
        onChoisirZip={() => {
          setChoixTelechargementOuvert(false);
          if (albumActif !== null) {
            declencherTelechargementUrl(urlArchiveAlbum(groupId, albumActif.id));
          }
        }}
        onChoisirDossier={() => {
          setChoixTelechargementOuvert(false);
          void telechargerAlbumEnDossier();
        }}
        onFermer={() => setChoixTelechargementOuvert(false)}
      />
      <DialogueConfirmation
        ouvert={photoARetirer !== null}
        titre={t('confirm.photos.retirer.titre')}
        consequence={t('confirm.photos.retirer.consequence')}
        reversible={true}
        libelleConfirmer={t('confirm.photos.retirer.action')}
        danger={false}
        onConfirmer={() => {
          if (photoARetirer !== null) void retirerPhoto(photoARetirer);
          setPhotoARetirer(null);
        }}
        onAnnuler={() => setPhotoARetirer(null)}
      />
      <DialogueConfirmation
        ouvert={albumADetacher !== null}
        titre={t('confirm.photos.supprimer_album.titre')}
        consequence={t('confirm.photos.supprimer_album.consequence')}
        reversible={true}
        libelleConfirmer={t('confirm.photos.supprimer_album.action')}
        danger={false}
        onConfirmer={() => {
          if (albumADetacher !== null) void detacherAlbum(albumADetacher);
          setAlbumADetacher(null);
        }}
        onAnnuler={() => setAlbumADetacher(null)}
      />
    </section>
  );
}
