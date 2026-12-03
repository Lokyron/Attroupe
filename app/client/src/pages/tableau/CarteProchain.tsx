import type { ReponsePresence } from '../../api/evenements';
import { BoiteExcuseAbsence } from '../../components/BoiteExcuseAbsence';
import { IconeCalendrier, IconeLieu } from '../../components/Icones';
import { t } from '../../i18n';
import { cleAccord } from '../../lib/pluriel';
import { cleStatutCompact, formaterDateEnClair } from './formats';
import { lienElementCalendrier, type CouleurGroupe, type ElementCalendrier } from './selecteurs';

/**
 * Première chose lue en ouvrant l'application : le prochain événement, en grande carte, avec l'action la plus probable.
 * Réponse directe en 1 clic pour les événements de groupe + lien « Voir l'événement ».
 */
export function CarteProchain({
  prochain,
  jourActuel,
  couleurParGroupe,
  lienCreation,
  aucunGroupe,
  envoiEnCours = false,
  excuseOuverte = false,
  excuseEnregistree = false,
  onRepondre,
  onEnregistrerExcuse,
  onFermerExcuse,
  onOuvrir,
}: {
  prochain: ElementCalendrier | null;
  jourActuel: string;
  couleurParGroupe: ReadonlyMap<string, CouleurGroupe>;
  lienCreation: string | null;
  aucunGroupe: boolean;
  envoiEnCours?: boolean;
  excuseOuverte?: boolean;
  excuseEnregistree?: boolean;
  onRepondre?: (groupId: string, eventId: string, statut: ReponsePresence) => void;
  onEnregistrerExcuse?: (groupId: string, eventId: string, raison: string) => void;
  onFermerExcuse?: () => void;
  onOuvrir?: (() => void) | undefined;
}) {
  if (prochain === null) {
    return (
      <section className="carte carte-prochain carte-prochain-vide" aria-labelledby="prochain-titre">
        <h2 id="prochain-titre" className="prochain-etiquette">
          <IconeCalendrier className="prochain-icone" />
          <span>{t('tableau.prochain_titre')}</span>
        </h2>
        <p className="prochain-vide-texte">{aucunGroupe ? t('tableau.groupes_vide') : t('tableau.prochain_vide')}</p>
        {aucunGroupe ? (
          <a href="#/nouveau" className="bouton bouton-primaire prochain-action">
            {t('tableau.action_groupe')}
          </a>
        ) : lienCreation !== null ? (
          <a href={lienCreation} className="bouton bouton-primaire prochain-action">
            {t('tableau.prochain_planifier')}
          </a>
        ) : (
          <p className="discret">{t('tableau.prochain_vide_aide')}</p>
        )}
      </section>
    );
  }

  const reponseAttendue = prochain.sorte === 'groupe' && prochain.mon_statut === null;
  const couleur = prochain.sorte === 'perso' ? 'violet' : (couleurParGroupe.get(prochain.group_id) ?? 'indigo');
  return (
    <section className={`carte carte-prochain bordure-${couleur}`} aria-labelledby="prochain-titre">
      <h2 id="prochain-titre" className="prochain-etiquette">
        <IconeCalendrier className="prochain-icone" />
        <span>{t('tableau.prochain_titre')}</span>
      </h2>
      <p className="prochain-date">{formaterDateEnClair(prochain, jourActuel)}</p>
      <h3 className="prochain-titre">{prochain.title}</h3>
      <div className="prochain-meta">
        <span className={`pilule ${prochain.sorte === 'groupe' ? 'pilule-agenda' : 'pilule-perso'}`}>
          {prochain.sorte === 'groupe' ? prochain.group_name : t('tableau.badge_perso')}
        </span>
        {prochain.sorte === 'groupe' && !reponseAttendue && (
          <span className={`pilule pilule-statut-${prochain.mon_statut ?? 'aucun'}`}>{t(cleStatutCompact(prochain.mon_statut))}</span>
        )}
        {prochain.location_name !== null && (
          <span className="prochain-lieu">
            <IconeLieu className="icone-mini" />
            <span>{prochain.location_name}</span>
          </span>
        )}
      </div>
      {prochain.sorte === 'groupe' && (prochain.nb_presents ?? 0) > 0 && (
        <div className="prochain-presents">
          <div className="prochain-avatars" aria-hidden="true">
            {(prochain.presents_apercu ?? []).slice(0, 4).map((nom, idx) => (
              <span key={`${nom}-${idx}`} className={`pastille-ami pastille-ami-${idx % 3}`} title={nom}>
                {nom.trim().charAt(0).toUpperCase() || '?'}
              </span>
            ))}
          </div>
          <span className="discret">
            {t(cleAccord('tableau.prochain_presents', prochain.nb_presents ?? 0), {
              n: String(prochain.nb_presents ?? 0),
            })}
            {(prochain.presents_apercu ?? []).length > 0 && ` · ${(prochain.presents_apercu ?? []).slice(0, 3).join(', ')}`}
          </span>
        </div>
      )}
      <div className="prochain-actions-ligne">
        {prochain.sorte === 'groupe' && onRepondre !== undefined && (
          <div className="prochain-rsvp-rapide" role="group" aria-label={t('presence.titre')}>
            {(['yes', 'maybe', 'no'] as const).map((statut) => (
              <button
                key={statut}
                type="button"
                disabled={envoiEnCours}
                className={`bouton-rsvp-rapide rsvp-${statut}${prochain.mon_statut === statut ? ' actif' : ''}`}
                onClick={() => onRepondre(prochain.group_id, prochain.id, statut)}
              >
                {t(`presence.${statut}`)}
              </button>
            ))}
          </div>
        )}
        <a
          href={lienElementCalendrier(prochain)}
          className="bouton bouton-primaire prochain-action"
          onClick={(e) => {
            if (onOuvrir !== undefined && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
              e.preventDefault();
              onOuvrir();
            }
          }}
        >
          {reponseAttendue ? t('tableau.prochain_repondre') : t('tableau.prochain_voir')}
        </a>
      </div>
      {prochain.sorte === 'groupe' && excuseOuverte && onEnregistrerExcuse !== undefined && (
        <BoiteExcuseAbsence
          enCours={envoiEnCours}
          enregistree={excuseEnregistree}
          onEnregistrer={(raison) => onEnregistrerExcuse(prochain.group_id, prochain.id, raison)}
          onFermer={onFermerExcuse}
        />
      )}
    </section>
  );
}
