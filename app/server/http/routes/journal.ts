import { Router } from 'express';
import { listerJournalService } from '../../services/journal.js';
import { exigerAdminGroupe, scopeDe } from '../middleware/appartenance.js';
import { schemaRequeteJournal } from '../schemas/journal.js';
import { analyser } from '../schemas/valider.js';

// /api/groupes/:groupId/journal : journal d'activité du groupe (migration 0014). Monté sous le préfixe
// du groupe (`exigerAppartenance`, 404 hors du groupe) et réservé aux administrateurs (`exigerAdminGroupe`, 403).

export function routesJournal(): Router {
  const routeur = Router({ mergeParams: true });

  routeur.get('/', exigerAdminGroupe, (req, res) => {
    const options = analyser(schemaRequeteJournal, req.query);
    res.json({ entrees: listerJournalService(scopeDe(req), options) });
  });

  return routeur;
}
