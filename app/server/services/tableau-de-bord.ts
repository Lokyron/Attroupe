import type { PorteeUtilisateur } from '../db/portee-utilisateur.js';
import { lireDetailsImportes } from '../db/queries/agenda-externe.js';
import {
  lireTableauDeBord,
  type OptionsTableauDeBord,
  type TableauDeBord,
} from '../db/queries/tableau-de-bord.js';
import type { Contexte } from '../http/contexte.js';

/**
 * Construit le tableau de bord de l'utilisateur en déchiffrant ses créneaux personnels
 * importés depuis des agendas externes (ADR-0013 : le propriétaire voit titre et lieu).
 */
export function lireTableauDeBordService(
  contexte: Contexte,
  portee: PorteeUtilisateur,
  options: OptionsTableauDeBord,
): TableauDeBord {
  const tableau = lireTableauDeBord(contexte.base, portee, options);
  const contientImporte = tableau.evenements_perso.some((c) => c.calendar_source_id !== null);
  if (!contientImporte) return tableau;

  const { details, illisibles } = lireDetailsImportes(portee, contexte.env.ATTROUPE_ENCRYPTION_KEY);
  if (illisibles > 0) {
    contexte.journal.warn('tableau_de_bord.details_illisibles', { illisibles });
  }

  return {
    ...tableau,
    evenements_perso: tableau.evenements_perso.map((creneau) => {
      const lus = creneau.calendar_source_id === null ? undefined : details.get(creneau.id);
      if (lus === undefined) return creneau;
      return {
        ...creneau,
        title: lus.titre ?? '',
        description: lus.description ?? null,
        location_name: lus.lieu ?? null,
      };
    }),
  };
}
