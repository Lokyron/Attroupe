import { useState } from 'react';
import { t } from '../i18n';

const RACCOURCIS_EXCUSE = [
  { libelle: '💼 Boulot', texte: 'Je travaille tard ce soir-là' },
  { libelle: '🚆 Pas en ville', texte: 'Pas en ville ce week-end' },
  { libelle: '🛋️ KO technique', texte: 'Soirée canapé obligatoire' },
] as const;

/**
 * Encart facultatif affiché après une réponse « Je ne viens pas » pour permettre
 * d'expliquer brièvement la raison aux amis du groupe.
 */
export function BoiteExcuseAbsence({
  valeurInitiale = '',
  enCours = false,
  enregistree = false,
  onEnregistrer,
  onFermer,
}: {
  valeurInitiale?: string;
  enCours?: boolean;
  enregistree?: boolean;
  onEnregistrer: (raison: string) => Promise<void> | void;
  onFermer?: (() => void) | undefined;
}) {
  const [raison, setRaison] = useState(valeurInitiale);

  return (
    <div className="boite-excuse">
      <div className="boite-excuse-entete">
        <span className="boite-excuse-titre">
          {t('presence.excuse_titre')} <span className="discret">{t('presence.excuse_facultatif')}</span>
        </span>
        {onFermer !== undefined && (
          <button type="button" className="lien-discret" onClick={onFermer}>
            {t('presence.excuse_fermer')}
          </button>
        )}
      </div>
      <div className="boite-excuse-raccourcis">
        {RACCOURCIS_EXCUSE.map((r) => (
          <button
            key={r.libelle}
            type="button"
            className="puce-excuse"
            onClick={() => setRaison(r.texte)}
          >
            {r.libelle}
          </button>
        ))}
      </div>
      <div className="boite-excuse-ligne">
        <input
          type="text"
          maxLength={500}
          value={raison}
          placeholder={t('presence.excuse_placeholder')}
          aria-label={t('presence.excuse_label')}
          onChange={(e) => setRaison(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !enCours) {
              e.preventDefault();
              void onEnregistrer(raison.trim());
            }
          }}
        />
        <button
          type="button"
          className="bouton-primaire bouton-compact"
          disabled={enCours}
          onClick={() => void onEnregistrer(raison.trim())}
        >
          {enCours ? t('commun.enregistrement') : t('presence.excuse_enregistrer')}
        </button>
      </div>
      {enregistree && (
        <p role="status" className="boite-excuse-ok">
          {t('presence.excuse_enregistree')}
        </p>
      )}
    </div>
  );
}
