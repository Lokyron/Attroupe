import { ICONES_GROUPES, badgeDeGroupe } from '../lib/icone-groupe';
import { t } from '../i18n';

interface PropsSelecteurIconeGroupe {
  readonly valeur: string | null;
  readonly nomGroupe: string;
  readonly onChange: (icone: string | null) => void;
}

/** Palette d'émojis prédéfinis et saisie libre pour personnaliser l'icône d'un groupe. */
export function SelecteurIconeGroupe({ valeur, nomGroupe, onChange }: PropsSelecteurIconeGroupe) {
  const apercu = badgeDeGroupe(valeur, nomGroupe);

  return (
    <div className="champ-icone-groupe">
      <div className="champ-icone-groupe-entete">
        <span
          className={`d-group-badge couleur-indigo${apercu.estEmoji ? ' est-emoji' : ''}`}
          aria-hidden="true"
        >
          {apercu.texte}
        </span>
        <span className="champ-icone-groupe-libelle">{t('groupe.champ_icone')}</span>
      </div>
      <div className="palette-icones-groupe" role="group" aria-label={t('groupe.champ_icone')}>
        <button
          type="button"
          className={`bouton-icone-groupe${valeur === null ? ' est-actif' : ''}`}
          aria-pressed={valeur === null}
          onClick={() => onChange(null)}
        >
          {t('groupe.icone_initiales')}
        </button>
        {ICONES_GROUPES.map((emoji) => (
          <button
            key={emoji}
            type="button"
            className={`bouton-icone-groupe bouton-icone-emoji${valeur === emoji ? ' est-actif' : ''}`}
            aria-pressed={valeur === emoji}
            onClick={() => onChange(emoji)}
          >
            {emoji}
          </button>
        ))}
        <input
          type="text"
          className="champ-icone-libre"
          aria-label={t('groupe.icone_personnalisee')}
          placeholder={t('groupe.icone_placeholder')}
          maxLength={16}
          value={valeur ?? ''}
          onChange={(e) => {
            const v = e.target.value;
            onChange(v.trim() === '' ? null : v);
          }}
        />
      </div>
    </div>
  );
}
