import { Router } from 'express';
import {
  basculerReactionDansFil,
  creerFilLibreDansGroupe,
  listerFilsDuGroupe,
  listerMessagesDuFil,
  modifierMessageDansFil,
  posterMessageDansFil,
  recupererPieceJointeFil,
  supprimerMessageDansFil,
} from '../../services/fils.js';
import { estMimeImage } from '../../domain/pieces-jointes.js';
import type { Contexte } from '../contexte.js';
import { scopeDe } from '../middleware/appartenance.js';
import { exigerSession } from '../middleware/session.js';
import { lireLectureConversation } from '../../db/queries/conversations.js';
import { marquerSujetLu } from '../../services/notifications.js';
import { parametre } from '../parametres.js';
import { schemaCreationFil, schemaMessage, schemaNouveauMessage, schemaRequeteMessages } from '../schemas/fils.js';
import { schemaReaction } from '../schemas/reaction.js';
import { analyser } from '../schemas/valider.js';

// /api/groupes/:groupId/fils (lot 10). `exigerAppartenance` est déjà posé sur le routeur parent.

export function routesFils(contexte: Contexte): Router {
  const routeur = Router({ mergeParams: true });

  routeur.get('/', (req, res) => {
    res.json({ fils: listerFilsDuGroupe(scopeDe(req)) });
  });

  routeur.post('/', (req, res) => {
    const { title } = analyser(schemaCreationFil, req.body);
    res.status(201).json(creerFilLibreDansGroupe(scopeDe(req), title));
  });

  routeur.get('/:filId/messages', (req, res) => {
    const { avant, limite } = analyser(schemaRequeteMessages, req.query);
    const filId = parametre(req, 'filId');
    const page = listerMessagesDuFil(scopeDe(req), filId, avant, limite);
    const { portee } = exigerSession(req);
    const lecture = lireLectureConversation(portee, 'thread', filId);
    if (avant === undefined) {
      marquerSujetLu(contexte, portee, { threadId: filId });
    }
    res.json({
      ...page,
      last_read_message_id: lecture.last_read_message_id,
      last_read_at: lecture.last_read_at,
    });
  });

  routeur.post('/:filId/messages', (req, res) => {
    const { body, reply_to_message_id, attachments } = analyser(schemaNouveauMessage, req.body);
    res
      .status(201)
      .json(posterMessageDansFil(contexte, scopeDe(req), parametre(req, 'filId'), body, reply_to_message_id, attachments));
  });

  routeur.get('/:filId/messages/:messageId/pieces-jointes/:pieceId', (req, res) => {
    const piece = recupererPieceJointeFil(
      scopeDe(req),
      parametre(req, 'filId'),
      parametre(req, 'messageId'),
      parametre(req, 'pieceId'),
    );
    const disposition = estMimeImage(piece.mime) ? 'inline' : 'attachment';
    res.setHeader('Content-Type', piece.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Content-Disposition', `${disposition}; filename="${piece.filename}"`);
    res.send(piece.data);
  });

  routeur.patch('/:filId/messages/:messageId', (req, res) => {
    const { body } = analyser(schemaMessage, req.body);
    res.json(modifierMessageDansFil(contexte, scopeDe(req), parametre(req, 'filId'), parametre(req, 'messageId'), body));
  });

  routeur.delete('/:filId/messages/:messageId', (req, res) => {
    supprimerMessageDansFil(contexte, scopeDe(req), parametre(req, 'filId'), parametre(req, 'messageId'));
    res.json({ ok: true });
  });

  routeur.post('/:filId/messages/:messageId/reactions', (req, res) => {
    const { emoji } = analyser(schemaReaction, req.body);
    res.json(basculerReactionDansFil(contexte, scopeDe(req), parametre(req, 'filId'), parametre(req, 'messageId'), emoji));
  });

  return routeur;
}
