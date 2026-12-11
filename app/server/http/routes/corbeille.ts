import { Router } from 'express';
import {
  listerCorbeilleService,
  restaurerElementService,
  supprimerDefinitivementService,
  viderCorbeilleService,
} from '../../services/corbeille.js';
import type { Contexte } from '../contexte.js';
import { exigerAdminGroupe, scopeDe } from '../middleware/appartenance.js';
import { parametre } from '../parametres.js';
import { schemaRestaurationCorbeille, schemaTypeCorbeilleRequete } from '../schemas/corbeille.js';
import { analyser } from '../schemas/valider.js';

// /api/groupes/:groupId/corbeille : corbeille du groupe (rétention 30 jours). Monté sous le préfixe
// du groupe, donc derrière `exigerAppartenance` (404 hors du groupe). Tout membre actif peut lister et
// restaurer ; la suppression définitive et le vidage complet exigent `exigerAdminGroupe` (403).

export function routesCorbeille(contexte: Contexte): Router {
  const routeur = Router({ mergeParams: true });

  routeur.get('/', (req, res) => {
    res.json(listerCorbeilleService(contexte, scopeDe(req)));
  });

  routeur.post('/restaurer', (req, res) => {
    const { type, id } = analyser(schemaRestaurationCorbeille, req.body);
    restaurerElementService(contexte, scopeDe(req), type, id);
    res.json({ ok: true });
  });

  routeur.delete('/:elementId', exigerAdminGroupe, (req, res) => {
    const { type } = analyser(schemaTypeCorbeilleRequete, req.query);
    supprimerDefinitivementService(scopeDe(req), type, parametre(req, 'elementId'));
    res.json({ ok: true });
  });

  routeur.delete('/', exigerAdminGroupe, (req, res) => {
    const supprimes = viderCorbeilleService(scopeDe(req));
    res.json({ ok: true, supprimes });
  });

  return routeur;
}
