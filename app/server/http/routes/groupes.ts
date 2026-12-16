import { Router } from 'express';
import { decoderBase64Avatar, validerAvatar } from '../../db/queries/avatar.js';
import { listerInvitationsEmises } from '../../db/queries/invitations.js';
import { listerMembres } from '../../db/queries/membres.js';
import { mesGroupes } from '../../db/queries/transverse.js';
import { versInstant } from '../../domain/instant.js';
import { disponibilitesDuGroupe } from '../../services/agenda-personnel.js';
import {
  changerRole,
  creerNouveauGroupe,
  detailGroupe,
  enregistrerCouvertureGroupeService,
  inviter,
  lireCouvertureGroupeService,
  modifierGroupe,
  obtenirQrInvitation,
  quitter,
  regenererQrInvitation,
  renvoyerInvitation,
  retirerMembre,
  revoquerInvitation,
  revoquerQrInvitationService,
  supprimerCouvertureGroupeService,
  supprimerGroupeService,
} from '../../services/groupes.js';
import type { Contexte } from '../contexte.js';
import { ErreurHttp } from '../erreurs.js';
import { exigerAdminGroupe, exigerAppartenance, scopeDe } from '../middleware/appartenance.js';
import { cadence } from '../middleware/cadence.js';
import { exigerSession, gardeSession } from '../middleware/session.js';
import { monter } from '../montage.js';
import { parametre } from '../parametres.js';
import { schemaFenetre } from '../schemas/evenements.js';
import { schemaChangementRole, schemaCreationGroupe, schemaImage, schemaInvitation, schemaModificationGroupe } from '../schemas/groupes.js';
import { analyser } from '../schemas/valider.js';
import { routesDepenses, routesRemboursements, routesSoldes } from './depenses.js';
import { routesEvenements } from './evenements.js';
import { routesFils } from './fils.js';
import { routesAlbums, routesImmich } from './immich.js';
import { routesCorbeille } from './corbeille.js';
import { routesJournal } from './journal.js';
import { routesListes } from './listes.js';
import { routesSondages } from './sondages.js';
import { routesTaches } from './taches.js';
import { routesTempsReel } from './temps-reel.js';

// /api/groupes. Deux étages :
//  - `/` (le sélecteur) relève du COMPTE : session seule, portée utilisateur ;
//  - `/:groupId/…` relève du GROUPE : `exigerAppartenance` est posé ici UNE fois sur le préfixe (verrou n° 1 et 3), si bien
//    qu'aucune route enfant ne peut l'oublier. Les routes réservées aux administrateurs ajoutent `exigerAdminGroupe`
//    (403) ; l'appartenance, elle, répond 404.

export function routesGroupes(contexte: Contexte): Router {
  const routeur = Router();
  routeur.use(gardeSession);

  // Le sélecteur de groupe : mes appartenances actives.
  routeur.get('/', (req, res) => {
    const { portee } = exigerSession(req);
    res.json({ groupes: mesGroupes(portee) });
  });

  // Un compte peut avoir plusieurs groupes ; le créateur devient administrateur du nouveau.
  routeur.post('/', cadence(contexte, 'groupe'), (req, res) => {
    const corps = analyser(schemaCreationGroupe, req.body);
    res.status(201).json(creerNouveauGroupe(contexte, exigerSession(req), corps));
  });

  monter(routeur, '/:groupId', routesDuGroupe(contexte), exigerAppartenance(contexte));
  return routeur;
}

function routesDuGroupe(contexte: Contexte): Router {
  const routeur = Router({ mergeParams: true });

  routeur.get('/', (req, res) => {
    res.json(detailGroupe(scopeDe(req)));
  });

  routeur.patch('/', exigerAdminGroupe, (req, res) => {
    const champs = analyser(schemaModificationGroupe, req.body);
    res.json(modifierGroupe(contexte, scopeDe(req), champs));
  });

  routeur.delete('/', exigerAdminGroupe, (req, res) => {
    supprimerGroupeService(contexte, scopeDe(req));
    res.json({ ok: true });
  });

  routeur.get('/couverture', (req, res) => {
    const couverture = lireCouvertureGroupeService(scopeDe(req));
    if (couverture === null) throw new ErreurHttp(404, 'avatar.introuvable');
    res.set('Content-Type', couverture.mime);
    res.set('Cache-Control', 'private, max-age=3600');
    res.send(couverture.data);
  });

  routeur.put('/couverture', (req, res) => {
    const corps = analyser(schemaImage, req.body);
    const data = decoderBase64Avatar(corps.data_base64);
    if (data === null) throw new ErreurHttp(400, 'avatar.invalide');
    const validation = validerAvatar(corps.mime, data);
    if (validation === 'trop_volumineux') throw new ErreurHttp(400, 'avatar.trop_volumineux');
    if (validation !== 'ok') throw new ErreurHttp(400, 'avatar.invalide');
    const coverUrl = enregistrerCouvertureGroupeService(contexte, scopeDe(req), corps.mime, data);
    res.json({ cover_url: coverUrl });
  });

  routeur.delete('/couverture', (req, res) => {
    supprimerCouvertureGroupeService(contexte, scopeDe(req));
    res.json({ ok: true });
  });

  routeur.get('/membres', (req, res) => {
    res.json({ membres: listerMembres(scopeDe(req)) });
  });

  routeur.patch('/membres/:membreId', exigerAdminGroupe, (req, res) => {
    const { role } = analyser(schemaChangementRole, req.body);
    changerRole(contexte, scopeDe(req), parametre(req, 'membreId'), role);
    res.json({ ok: true });
  });

  routeur.delete('/membres/:membreId', exigerAdminGroupe, (req, res) => {
    retirerMembre(contexte, scopeDe(req), parametre(req, 'membreId'));
    res.json({ ok: true });
  });

  routeur.post('/depart', (req, res) => {
    quitter(contexte, scopeDe(req));
    res.json({ ok: true });
  });

  routeur.get('/invitations', exigerAdminGroupe, (req, res) => {
    res.json({ invitations: listerInvitationsEmises(scopeDe(req), versInstant(contexte.horloge())) });
  });

  // 202 et un corps neutre : l'émission ne dit pas si elle a créé une invitation (voir services/groupes.ts).
  routeur.post('/invitations', exigerAdminGroupe, cadence(contexte, 'invitation'), (req, res) => {
    const corps = analyser(schemaInvitation, req.body);
    inviter(contexte, exigerSession(req), scopeDe(req), corps);
    res.status(202).json({ ok: true });
  });

  routeur.delete('/invitations/:invitationId', exigerAdminGroupe, (req, res) => {
    revoquerInvitation(contexte, scopeDe(req), parametre(req, 'invitationId'));
    res.json({ ok: true });
  });

  routeur.post('/invitations/:invitationId/renvoyer', exigerAdminGroupe, cadence(contexte, 'invitation'), (req, res) => {
    renvoyerInvitation(contexte, exigerSession(req), scopeDe(req), parametre(req, 'invitationId'));
    res.status(202).json({ ok: true });
  });

  routeur.get('/qr-invitation', exigerAdminGroupe, (req, res) => {
    res.json(obtenirQrInvitation(contexte, scopeDe(req)));
  });

  routeur.post('/qr-invitation/regenerer', exigerAdminGroupe, cadence(contexte, 'invitation'), (req, res) => {
    res.json(regenererQrInvitation(contexte, scopeDe(req)));
  });

  routeur.delete('/qr-invitation', exigerAdminGroupe, (req, res) => {
    revoquerQrInvitationService(contexte, scopeDe(req));
    res.json({ ok: true });
  });

  // Disponibilités partagées dans ce groupe, sous le plafond de chaque membre (lot 8, ADR-0017).
  routeur.get('/disponibilites', (req, res) => {
    const fenetre = analyser(schemaFenetre, req.query);
    res.json({ disponibilites: disponibilitesDuGroupe(scopeDe(req), fenetre) });
  });

  // L'agenda du groupe (lot 4) : monté par `monter`, pour que le registre de cloisonnement en voie les routes.
  monter(routeur, '/evenements', routesEvenements(contexte));

  // Listes de courses, tâches et flux temps réel (lot 6) : mêmes règles, `monter` pour que le registre en voie les routes.
  monter(routeur, '/listes', routesListes(contexte));
  monter(routeur, '/taches', routesTaches(contexte));
  monter(routeur, '/temps-reel', routesTempsReel(contexte));

  // Sondages de dates (lot 7).
  monter(routeur, '/sondages', routesSondages(contexte));

  // Dépenses partagées, remboursements et soldes (lot 9).
  monter(routeur, '/depenses', routesDepenses(contexte));
  monter(routeur, '/remboursements', routesRemboursements(contexte));
  monter(routeur, '/soldes', routesSoldes());

  // Fils de discussion libres et messages (lot 10).
  monter(routeur, '/fils', routesFils(contexte));

  // Photos / Immich (lot 11).
  monter(routeur, '/immich', routesImmich(contexte));
  monter(routeur, '/albums', routesAlbums(contexte));

  // Corbeille et journal d'activité du groupe.
  monter(routeur, '/corbeille', routesCorbeille(contexte));
  monter(routeur, '/journal', routesJournal());

  return routeur;
}
