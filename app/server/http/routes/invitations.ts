import { Router, type Request } from 'express';
import { FORME_JETON } from '../../domain/jetons.js';
import { accepterCodeQr, accepterParJeton, apercu, apercuCodeQr } from '../../services/invitations.js';
import type { Contexte } from '../contexte.js';
import { ErreurHttp } from '../erreurs.js';
import { cadence } from '../middleware/cadence.js';
import { exigerSession } from '../middleware/session.js';

// /api/invitations : invitations par LIEN (jeton dans l'e-mail) et par QR Code. L'aperçu est public (le lien/code est le secret) ;
// l'acceptation exige une session. Un jeton mal formé est « inconnu », sans autre détail.
// Le jeton voyage dans le CORPS (`{ token }` ou `{ code }`), comme au lot 2 : jamais dans l'URL, donc jamais dans le journal d'accès ni celui d'un proxy.

function champJetonDuCorps(req: Request, cle: 'token' | 'code'): string {
  const corps: unknown = req.body;
  const jeton =
    typeof corps === 'object' && corps !== null && cle in corps
      ? (corps as Record<string, unknown>)[cle]
      : undefined;
  if (typeof jeton !== 'string' || !FORME_JETON.test(jeton)) throw new ErreurHttp(404, 'invitation.introuvable');
  return jeton;
}

export function routesInvitations(contexte: Contexte): Router {
  const routeur = Router();

  routeur.post('/apercu', cadence(contexte, 'jeton'), (req, res) => {
    res.json(apercu(contexte, champJetonDuCorps(req, 'token')));
  });

  routeur.post('/acceptation', cadence(contexte, 'jeton'), (req, res) => {
    const auth = exigerSession(req);
    accepterParJeton(contexte, auth, champJetonDuCorps(req, 'token'));
    res.json({ ok: true });
  });

  routeur.post('/qr/apercu', cadence(contexte, 'jeton'), (req, res) => {
    res.json(apercuCodeQr(contexte, champJetonDuCorps(req, 'code')));
  });

  routeur.post('/qr/acceptation', cadence(contexte, 'jeton'), (req, res) => {
    const auth = exigerSession(req);
    res.json(accepterCodeQr(contexte, auth, champJetonDuCorps(req, 'code')));
  });

  return routeur;
}
