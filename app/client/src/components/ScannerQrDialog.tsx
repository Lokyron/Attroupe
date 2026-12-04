import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { t } from '../i18n';
import { extraireCodeInvitation } from '../lien';
import { Erreur } from './Erreur';

interface ResultatCodeBarre {
  readonly rawValue: string;
}

interface DetecteurCodeBarre {
  detect(source: HTMLVideoElement): Promise<readonly ResultatCodeBarre[]>;
}

interface ConstructeurDetecteurCodeBarre {
  new (options?: { readonly formats?: readonly string[] }): DetecteurCodeBarre;
}

function constructeurBarcodeDetector(): ConstructeurDetecteurCodeBarre | null {
  if (!('BarcodeDetector' in globalThis)) return null;
  const candidat = (globalThis as { readonly BarcodeDetector?: unknown }).BarcodeDetector;
  if (typeof candidat !== 'function') return null;
  return candidat as ConstructeurDetecteurCodeBarre;
}

/**
 * Fenêtre modale pour scanner un QR Code d'invitation avec la caméra arrière (`BarcodeDetector`),
 * avec un champ de saisie manuel en secours pour les navigateurs sans caméra ou sans `BarcodeDetector`.
 */
export function ScannerQrDialog({
  ouvert,
  onFermer,
}: {
  ouvert: boolean;
  onFermer: () => void;
}) {
  const dialogue = useRef<HTMLDialogElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const idTitre = useId();
  const idSaisie = useId();
  const [saisie, setSaisie] = useState('');
  const [erreur, setErreur] = useState<string | null>(null);
  const [etatCamera, setEtatCamera] = useState<'inactif' | 'actif' | 'erreur' | 'sans_detecteur'>('inactif');

  useEffect(() => {
    const el = dialogue.current;
    if (el === null) return;
    if (ouvert && !el.open) {
      setSaisie('');
      setErreur(null);
      el.showModal();
    } else if (!ouvert && el.open) {
      el.close();
    }
  }, [ouvert]);

  useEffect(() => {
    if (!ouvert) {
      setEtatCamera('inactif');
      return;
    }

    let annule = false;
    let flux: MediaStream | null = null;
    let minuteur: number | null = null;

    const arreterCamera = (): void => {
      if (minuteur !== null) {
        window.clearInterval(minuteur);
        minuteur = null;
      }
      if (flux !== null) {
        for (const piste of flux.getTracks()) {
          piste.stop();
        }
        flux = null;
      }
      if (videoRef.current !== null) {
        videoRef.current.srcObject = null;
      }
    };

    const naviguerVersCode = (code: string): void => {
      arreterCamera();
      onFermer();
      window.location.assign(`/invitation#code=${encodeURIComponent(code)}`);
    };

    const demarrer = async (): Promise<void> => {
      const Detecteur = constructeurBarcodeDetector();
      if (typeof navigator.mediaDevices?.getUserMedia !== 'function') {
        if (!annule) setEtatCamera('erreur');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (annule) {
          for (const piste of stream.getTracks()) piste.stop();
          return;
        }
        flux = stream;
        if (videoRef.current !== null) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }

        if (Detecteur === null) {
          setEtatCamera('sans_detecteur');
          return;
        }

        setEtatCamera('actif');
        const detecteur = new Detecteur({ formats: ['qr_code'] });
        let enDetection = false;
        minuteur = window.setInterval(() => {
          const video = videoRef.current;
          if (annule || enDetection || video === null || video.readyState < 2) return;
          enDetection = true;
          detecteur
            .detect(video)
            .then((codes) => {
              if (annule) return;
              for (const item of codes) {
                const extrait = extraireCodeInvitation(item.rawValue);
                if (extrait !== null) {
                  naviguerVersCode(extrait);
                  return;
                }
              }
            })
            .catch(() => undefined)
            .finally(() => {
              enDetection = false;
            });
        }, 200);
      } catch {
        if (!annule) setEtatCamera('erreur');
      }
    };

    void demarrer();

    return () => {
      annule = true;
      arreterCamera();
    };
  }, [ouvert, onFermer]);

  const soumettreSaisie = (e: FormEvent): void => {
    e.preventDefault();
    setErreur(null);
    const code = extraireCodeInvitation(saisie);
    if (code === null) {
      setErreur(t('scanner_qr.code_invalide'));
      return;
    }
    onFermer();
    window.location.assign(`/invitation#code=${encodeURIComponent(code)}`);
  };

  return (
    <dialog
      ref={dialogue}
      className="scanner-qr-dialog"
      aria-modal="true"
      aria-labelledby={idTitre}
      onCancel={(e) => {
        e.preventDefault();
        onFermer();
      }}
      onClose={() => {
        if (ouvert) onFermer();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onFermer();
      }}
    >
      {ouvert && (
        <div className="scanner-qr-corps">
          <div className="scanner-qr-haut">
            <h2 id={idTitre} className="scanner-qr-titre">
              {t('scanner_qr.titre')}
            </h2>
            <button type="button" className="bouton-icone-discret" aria-label={t('scanner_qr.fermer')} onClick={onFermer}>
              {t('liste.croix')}
            </button>
          </div>

          {etatCamera !== 'erreur' && (
            <video ref={videoRef} className="scanner-qr-video" playsInline muted autoPlay />
          )}

          {etatCamera === 'erreur' && <p className="texte-doux">{t('scanner_qr.camera_erreur')}</p>}
          {etatCamera === 'sans_detecteur' && <p className="texte-doux">{t('scanner_qr.detection_indisponible')}</p>}

          <Erreur message={erreur} />

          <form onSubmit={soumettreSaisie} className="formulaire-compact">
            <label htmlFor={idSaisie}>{t('scanner_qr.saisie_label')}</label>
            <div className="ligne-ajout-compact">
              <input
                id={idSaisie}
                type="text"
                value={saisie}
                onChange={(e) => setSaisie(e.target.value)}
                placeholder={t('scanner_qr.saisie_placeholder')}
                required
              />
              <button type="submit" className="bouton-primaire">
                {t('scanner_qr.valider')}
              </button>
            </div>
          </form>
        </div>
      )}
    </dialog>
  );
}
