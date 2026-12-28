import type { Moi } from '../api/groupes';
import { usePreferenceInterface } from '../lib/interface-apercu';
import { TableauDeBordClassique } from './tableau/TableauDeBordClassique';
import { TableauDeBordModerne } from './tableau/TableauDeBordModerne';

/**
 * Tableau de bord : bascule à la volée entre l'interface Classique et l'interface Moderne (Revolut / N26)
 * selon la préférence enregistrée par l'utilisateur dans Mon compte.
 */
export function TableauDeBord({ moi }: { moi: Moi }) {
  const preference = usePreferenceInterface();
  return preference === 'moderne' ? <TableauDeBordModerne moi={moi} /> : <TableauDeBordClassique moi={moi} />;
}
