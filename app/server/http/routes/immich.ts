import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import express, { Router, type Request, type Response } from 'express';
import type { MediaImmich } from '../../services/immich-client.js';
import {
  configurerImmich,
  creerAlbumGroupe,
  lireDetailAlbumGroupe,
  lireEtatImmich,
  listerAlbumsGroupe,
  listerPhotosAlbum,
  modifierAlbumGroupe,
  notifierAjoutPhotosAlbum,
  retirerPhotoAlbum,
  supprimerAlbumGroupe,
  supprimerConfigurationImmich,
  telechargerArchiveAlbum,
  televerserPhotosAlbum,
  testerConfigurationImmich,
  type FichierTeleverse,
} from '../../services/immich.js';
import type { Contexte } from '../contexte.js';
import { ErreurHttp } from '../erreurs.js';
import { exigerAdminGroupe, scopeDe } from '../middleware/appartenance.js';
import { exigerSession } from '../middleware/session.js';
import { marquerSujetLu } from '../../services/notifications.js';
import { parametre } from '../parametres.js';
import {
  schemaArchiveSelection,
  schemaConfigImmich,
  schemaCreationAlbum,
  schemaModificationAlbum,
  schemaNotificationPhotos,
  schemaRequetePhotos,
  schemaTeleversementJson,
} from '../schemas/immich.js';
import { analyser } from '../schemas/valider.js';

// /api/groupes/:groupId/immich (admin) et /api/groupes/:groupId/albums (appartenance) — lot 11.

async function extraireFichiersTeleversement(req: Request): Promise<FichierTeleverse[]> {
  const contentType = req.headers['content-type'] ?? '';
  if (contentType.toLowerCase().startsWith('multipart/form-data')) {
    if (!Buffer.isBuffer(req.body)) {
      throw new ErreurHttp(400, 'requete.invalide');
    }
    const requeteWeb = new Request('http://localhost/upload', {
      method: 'POST',
      headers: { 'content-type': contentType },
      body: new Uint8Array(req.body),
    });
    let formData: FormData;
    try {
      formData = await requeteWeb.formData();
    } catch {
      throw new ErreurHttp(400, 'requete.invalide');
    }
    const fichiers: FichierTeleverse[] = [];
    for (const [, valeur] of formData.entries()) {
      if (typeof valeur === 'string') continue;
      const mimeType = valeur.type || 'application/octet-stream';
      if (!mimeType.startsWith('image/') && !mimeType.startsWith('video/')) {
        throw new ErreurHttp(400, 'requete.invalide', undefined, ['files']);
      }
      const buffer = Buffer.from(await valeur.arrayBuffer());
      if (buffer.length === 0) continue;
      fichiers.push({
        filename: valeur.name || 'photo.jpg',
        mimeType,
        buffer,
      });
    }
    if (fichiers.length === 0) throw new ErreurHttp(400, 'requete.invalide', undefined, ['files']);
    return fichiers;
  }

  const corps = analyser(schemaTeleversementJson, req.body);
  return corps.files.map((f) => ({
    filename: f.filename,
    mimeType: f.mime_type,
    buffer: Buffer.from(f.content_base64, 'base64'),
  }));
}

export function routesImmich(contexte: Contexte): Router {
  const routeur = Router({ mergeParams: true });

  routeur.get('/', exigerAdminGroupe, (req, res) => {
    res.json(lireEtatImmich(scopeDe(req)));
  });

  routeur.put('/', exigerAdminGroupe, async (req, res) => {
    const corps = analyser(schemaConfigImmich, req.body);
    res.json(await configurerImmich(contexte, scopeDe(req), corps));
  });

  routeur.delete('/', exigerAdminGroupe, (req, res) => {
    supprimerConfigurationImmich(scopeDe(req));
    res.json({ ok: true });
  });

  routeur.post('/test', exigerAdminGroupe, async (req, res) => {
    res.json(await testerConfigurationImmich(contexte, scopeDe(req)));
  });

  return routeur;
}

async function envoyerFluxArchive(res: Response, nomFichier: string, media: MediaImmich): Promise<void> {
  res.status(media.status);
  res.setHeader('Content-Type', media.contentType ?? 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(nomFichier)}`);
  if (media.body === null) {
    res.end();
    return;
  }
  if (media.body instanceof ArrayBuffer) {
    res.send(Buffer.from(media.body));
    return;
  }
  try {
    await pipeline(Readable.fromWeb(media.body as WebReadableStream<Uint8Array>), res);
  } catch {
    if (!res.headersSent) res.status(502);
    if (!res.writableEnded) res.end();
  }
}

export function routesAlbums(contexte: Contexte): Router {
  const routeur = Router({ mergeParams: true });
  const parseurMultipart = express.raw({ type: 'multipart/form-data', limit: '50mb' });

  routeur.get('/', (req, res) => {
    res.json({ albums: listerAlbumsGroupe(contexte, scopeDe(req)) });
  });

  routeur.post('/', async (req, res) => {
    const corps = analyser(schemaCreationAlbum, req.body);
    res.status(201).json(await creerAlbumGroupe(contexte, scopeDe(req), corps));
  });

  routeur.get('/:albumId', (req, res) => {
    const albumId = parametre(req, 'albumId');
    const detail = lireDetailAlbumGroupe(contexte, scopeDe(req), albumId);
    marquerSujetLu(contexte, exigerSession(req).portee, { albumId });
    res.json(detail);
  });

  routeur.patch('/:albumId', (req, res) => {
    const champs = analyser(schemaModificationAlbum, req.body);
    res.json(modifierAlbumGroupe(contexte, scopeDe(req), parametre(req, 'albumId'), champs));
  });

  routeur.delete('/:albumId', (req, res) => {
    supprimerAlbumGroupe(scopeDe(req), parametre(req, 'albumId'), contexte);
    res.json({ ok: true });
  });

  routeur.get('/:albumId/photos', async (req, res) => {
    const { sync } = analyser(schemaRequetePhotos, req.query);
    res.json(await listerPhotosAlbum(contexte, scopeDe(req), parametre(req, 'albumId'), sync === 'true'));
  });

  routeur.post('/:albumId/photos', parseurMultipart, async (req, res) => {
    const fichiers = await extraireFichiersTeleversement(req);
    const notifier = req.query['notifier'] !== '0';
    res.status(201).json(await televerserPhotosAlbum(contexte, scopeDe(req), parametre(req, 'albumId'), fichiers, notifier));
  });

  routeur.post('/:albumId/notification', (req, res) => {
    const { count } = analyser(schemaNotificationPhotos, req.body);
    notifierAjoutPhotosAlbum(contexte, scopeDe(req), parametre(req, 'albumId'), count);
    res.status(202).json({ ok: true });
  });

  routeur.delete('/:albumId/photos/:assetId', async (req, res) => {
    await retirerPhotoAlbum(contexte, scopeDe(req), parametre(req, 'albumId'), parametre(req, 'assetId'));
    res.json({ ok: true });
  });

  routeur.get('/:albumId/archive', async (req, res) => {
    const { nomFichier, media } = await telechargerArchiveAlbum(contexte, scopeDe(req), parametre(req, 'albumId'));
    await envoyerFluxArchive(res, nomFichier, media);
  });

  routeur.post('/:albumId/archive', async (req, res) => {
    const { asset_ids } = analyser(schemaArchiveSelection, req.body);
    const { nomFichier, media } = await telechargerArchiveAlbum(
      contexte,
      scopeDe(req),
      parametre(req, 'albumId'),
      asset_ids,
    );
    await envoyerFluxArchive(res, nomFichier, media);
  });

  return routeur;
}
