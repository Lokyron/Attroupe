import { useState } from 'react';
import type { GroupeResume } from '../api/groupes';
import {
  definirPreferenceNotification,
  listerPreferencesNotifications,
  reprendreReglageGlobal,
  type PreferenceNotification,
} from '../api/notifications';
import { useLecture } from '../hooks/useLecture';
import { useSoumission } from '../hooks/useSoumission';
import { t } from '../i18n';
import {
  basculerGenre,
  preferenceEffective,
  THEMES_NOTIFICATION,
  type ChangementPreference,
  type EmailMode,
  type GenreNotification,
  type PreferenceEffective,
  type ThemeNotification,
} from '../lib/preferences-notifications';
import { Erreur, messageDe } from './Erreur';

const MODES: readonly EmailMode[] = ['immediate', 'daily', 'off'];
const THEMES_OUVERTS_DEFAUT: readonly ThemeNotification[] = ['organisation', 'evenements'];

function basculerCategorie(
  coupes: readonly GenreNotification[],
  genres: readonly GenreNotification[],
  couper: boolean,
): GenreNotification[] {
  let resultat = [...coupes];
  for (const genre of genres) {
    resultat = basculerGenre(resultat, genre, couper);
  }
  return resultat;
}

interface ReglageProps {
  /** `'*'` pour le réglage global, sinon l'identifiant du groupe. */
  portee: string;
  titre: string;
  effective: PreferenceEffective;
  occupe: boolean;
  onChange: (portee: string, titre: string, changement: ChangementPreference) => void;
  /** Rend le groupe au réglage global : supprime sa ligne (les champs ne sont pas recopiés, ils redeviennent hérités). */
  onReprendre: (portee: string, titre: string) => void;
}

/** Un niveau de réglage (global ou d'un groupe) : mode e-mail segmenté + catégories repliables avec interrupteurs. */
function Reglage({ portee, titre, effective, occupe, onChange, onReprendre }: ReglageProps) {
  const estGlobal = portee === '*';
  const [recherche, setRecherche] = useState('');
  const [ouverts, setOuverts] = useState<Set<ThemeNotification>>(() => new Set(THEMES_OUVERTS_DEFAUT));

  const champsPropres = [effective.mode_propre ? t('notifications.champ_mode') : null, effective.genres_propres ? t('notifications.champ_genres') : null]
    .filter((c): c is string => c !== null)
    .join(t('notifications.champs_et'));

  const q = recherche.trim().toLowerCase();
  const tousOuverts = ouverts.size === THEMES_NOTIFICATION.length;

  const basculerOuverture = (cle: ThemeNotification): void => {
    setOuverts((courant) => {
      const suivant = new Set(courant);
      if (suivant.has(cle)) suivant.delete(cle);
      else suivant.add(cle);
      return suivant;
    });
  };

  const basculerToutDeplier = (): void => {
    setOuverts(tousOuverts ? new Set() : new Set(THEMES_NOTIFICATION.map((th) => th.cle)));
  };

  const themesFiltres = THEMES_NOTIFICATION.map((theme) => {
    const titreTheme = t(`notifications.theme_${theme.cle}`);
    const genres =
      q === ''
        ? theme.genres
        : theme.genres.filter((g) => t(`notifications.genre_${g}`).toLowerCase().includes(q) || titreTheme.toLowerCase().includes(q));
    return { ...theme, titreTheme, genres };
  }).filter((th) => th.genres.length > 0);

  return (
    <div className="pref-notifs-contenu" aria-busy={occupe}>
      <div className="pref-statut-portee">
        <p className="texte-doux">
          {estGlobal
            ? t('notifications.global_aide')
            : effective.suit_global
              ? t('notifications.groupe_suit_global')
              : t('notifications.groupe_propre', { champs: champsPropres })}
        </p>
        {!estGlobal && !effective.suit_global && (
          <button type="button" className="bouton-compact" disabled={occupe} onClick={() => onReprendre(portee, titre)}>
            {t('notifications.reprendre_global')}
          </button>
        )}
      </div>

      <div className="pref-bloc-email">
        <div className="pref-bloc-entete">
          <span className="pref-libelle">{t('notifications.mode_label')}</span>
          {!estGlobal && (
            <span className="texte-doux">
              {effective.mode_propre ? t('notifications.mode_propre') : t('notifications.mode_herite')}
            </span>
          )}
        </div>
        <div className="votes-segmentes pref-modes-email" role="radiogroup" aria-label={t('notifications.mode_label')}>
          {MODES.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              className="vote-btn"
              aria-checked={effective.email_mode === m}
              disabled={occupe}
              onClick={() => onChange(portee, titre, { email_mode: m })}
            >
              {t(`notifications.mode_${m}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="pref-categories-barre">
        <div>
          <h4 className="pref-libelle">{t('notifications.genres_titre')}</h4>
          <p className="texte-doux">{t('notifications.genres_aide')}</p>
        </div>
        <div className="pref-categories-outils">
          <input
            type="search"
            className="pref-recherche"
            value={recherche}
            placeholder={t('notifications.filtre_recherche')}
            aria-label={t('notifications.filtre_recherche')}
            onChange={(e) => setRecherche(e.target.value)}
          />
          <button type="button" className="bouton-compact" onClick={basculerToutDeplier}>
            {t(tousOuverts ? 'notifications.tout_replier' : 'notifications.tout_deplier')}
          </button>
        </div>
      </div>

      {themesFiltres.length === 0 ? (
        <p className="texte-doux">{t('notifications.aucun_resultat')}</p>
      ) : (
        <div className="pref-accordeons">
          {themesFiltres.map((theme) => {
            const estOuvert = q !== '' || ouverts.has(theme.cle);
            const themeComplet = THEMES_NOTIFICATION.find((th) => th.cle === theme.cle);
            const tousGenresTheme = themeComplet?.genres ?? theme.genres;
            const actifs = tousGenresTheme.filter((g) => !effective.muted_kinds.includes(g)).length;
            const toutActif = actifs === tousGenresTheme.length;

            return (
              <section key={theme.cle} className={`pref-accordeon${estOuvert ? ' ouvert' : ''}`}>
                <div className="pref-accordeon-entete">
                  <button
                    type="button"
                    className="pref-accordeon-bascule"
                    aria-expanded={estOuvert}
                    onClick={() => basculerOuverture(theme.cle)}
                  >
                    <svg className="pref-accordeon-chevron" width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                      <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
                    </svg>
                    <span className="pref-accordeon-titre">{theme.titreTheme}</span>
                    <span className="pilule">
                      {t('notifications.actifs_compteur', { actifs: String(actifs), total: String(tousGenresTheme.length) })}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="bouton-compact"
                    disabled={occupe}
                    onClick={() =>
                      onChange(portee, titre, {
                        muted_kinds: basculerCategorie(effective.muted_kinds, tousGenresTheme, toutActif),
                      })
                    }
                  >
                    {t(toutActif ? 'notifications.tout_couper' : 'notifications.tout_activer')}
                  </button>
                </div>

                {estOuvert && (
                  <ul className="pref-liste-genres">
                    {theme.genres.map((genre: GenreNotification) => {
                      const actif = !effective.muted_kinds.includes(genre);
                      return (
                        <li key={genre} className="pref-ligne-genre">
                          <span className="pref-genre-libelle">{t(`notifications.genre_${genre}`)}</span>
                          <button
                            type="button"
                            role="switch"
                            className="interrupteur"
                            aria-checked={actif}
                            aria-label={t(`notifications.genre_${genre}`)}
                            disabled={occupe}
                            onClick={() =>
                              onChange(portee, titre, {
                                muted_kinds: basculerGenre(effective.muted_kinds, genre, actif),
                              })
                            }
                          >
                            <span className="interrupteur-pouce" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Réglage des notifications : mode e-mail et genres reçus, au niveau global puis par groupe. Un groupe ne surcharge que les champs qu'il
 * a lui-même réglés ; les autres suivent le réglage global (état réel côté serveur : colonnes à NULL). « Reprendre le réglage global »
 * supprime la ligne du groupe au lieu d'y recopier les valeurs globales.
 */
export function PreferencesNotifications({ groupes }: { groupes: GroupeResume[] }) {
  const { donnees, etat, erreur, recharger } = useLecture(listerPreferencesNotifications, []);
  const [ecrites, setEcrites] = useState<PreferenceNotification[] | null>(null);
  const [erreurEcriture, setErreurEcriture] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const { enCours, lancer } = useSoumission();

  const enregistrer = (portee: string, titre: string, changement: ChangementPreference): void => {
    setErreurEcriture(null);
    setConfirmation('');
    lancer(() => definirPreferenceNotification(portee, changement))
      .then((prefs) => {
        if (prefs === undefined) return;
        setEcrites(prefs);
        setConfirmation(t('notifications.enregistre', { portee: portee === '*' ? t('notifications.global_titre') : titre }));
      })
      .catch((err: unknown) => setErreurEcriture(messageDe(err)));
  };

  const reprendre = (portee: string, titre: string): void => {
    setErreurEcriture(null);
    setConfirmation('');
    lancer(() => reprendreReglageGlobal(portee))
      .then((prefs) => {
        if (prefs === undefined) return;
        setEcrites(prefs);
        setConfirmation(t('notifications.enregistre', { portee: titre }));
      })
      .catch((err: unknown) => setErreurEcriture(messageDe(err)));
  };

  const [porteeSelectionnee, setPorteeSelectionnee] = useState<string>('*');
  const preferences = ecrites ?? donnees;
  const groupeSelectionne = groupes.find((g) => g.group_id === porteeSelectionnee);
  const porteeActive = groupeSelectionne !== undefined ? groupeSelectionne.group_id : '*';

  return (
    <section aria-labelledby="preferences-notifications-titre" className="carte page-pile">
      <div className="carte-entete">
        <h3 id="preferences-notifications-titre">{t('notifications.preferences_titre')}</h3>
        {confirmation !== '' && (
          <span role="status" className="pilule pilule-positif">
            {confirmation}
          </span>
        )}
      </div>
      <p className="texte-doux">{t('notifications.hierarchie')}</p>
      {etat === 'chargement' && <p>{t('commun.chargement')}</p>}
      {etat === 'erreur' && <Erreur message={erreur} onReessayer={recharger} />}
      <Erreur message={erreurEcriture} />
      {preferences !== null && (
        <div className="pref-notifs-boite">
          {groupes.length > 0 && (
            <div className="pref-pilules-portee" role="tablist" aria-label={t('notifications.groupe_filtre')}>
              <button
                type="button"
                role="tab"
                aria-selected={porteeActive === '*'}
                className={`pref-pilule${porteeActive === '*' ? ' actif' : ''}`}
                onClick={() => setPorteeSelectionnee('*')}
              >
                {t('notifications.global_titre')}
              </button>
              {groupes.map((g) => {
                const eff = preferenceEffective(preferences, g.group_id);
                const selectionne = porteeActive === g.group_id;
                return (
                  <button
                    key={g.group_id}
                    type="button"
                    role="tab"
                    aria-selected={selectionne}
                    className={`pref-pilule${selectionne ? ' actif' : ''}`}
                    onClick={() => setPorteeSelectionnee(g.group_id)}
                  >
                    <span>{g.name}</span>
                    {!eff.suit_global && (
                      <span className="pref-pilule-point" title={t('notifications.personnalise')} aria-label={t('notifications.personnalise')} />
                    )}
                  </button>
                );
              })}
            </div>
          )}
          <Reglage
            portee={porteeActive}
            titre={groupeSelectionne !== undefined ? groupeSelectionne.name : ''}
            effective={preferenceEffective(preferences, porteeActive)}
            occupe={enCours}
            onChange={enregistrer}
            onReprendre={reprendre}
          />
        </div>
      )}
    </section>
  );
}
