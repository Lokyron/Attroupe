import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { creerPorteeUtilisateur } from '../../server/db/portee-utilisateur.js';
import { creerEvenement } from '../../server/db/queries/evenements.js';
import { lireConfigImmich } from '../../server/db/queries/immich.js';
import { listerMesNotifications } from '../../server/db/queries/notifications.js';
import { creerScope } from '../../server/db/scope.js';
import type { Contexte } from '../../server/http/contexte.js';
import { ErreurHttp } from '../../server/http/erreurs.js';
import { JOURNAL_SILENCIEUX } from '../../server/http/middleware/journal.js';
import { detailGroupe } from '../../server/services/groupes.js';
import { ClientImmich, type DnsLookupImmich, type FetchImmich } from '../../server/services/immich-client.js';
import {
  configurerImmich,
  creerAlbumGroupe,
  lireEtatImmich,
  listerAlbumsGroupe,
  listerPhotosAlbum,
  notifierAjoutPhotosAlbum,
  retirerPhotoAlbum,
  servirMediaSigne,
  supprimerConfigurationImmich,
  telechargerArchiveAlbum,
  televerserPhotosAlbum,
  testerConfigurationImmich,
} from '../../server/services/immich.js';
import { baseTemporaire, deuxGroupes, type BaseTemporaire, type DeuxGroupes } from '../fixtures/base.js';
import { brut } from '../fixtures/brut.js';
import { envValide } from '../fixtures/env.js';

function creerDoubleImmich(): {
  fetchImmich: FetchImmich;
  dnsLookup: DnsLookupImmich;
  appels: Array<{ methode: string; url: string; headers: Headers; bodyTexte: string | undefined }>;
  assetsParAlbum: Map<string, Array<{ id: string; type: 'IMAGE' | 'VIDEO'; fileCreatedAt: string }>>;
  prochainStatutUpload?: number;
  statutTags?: number;
  modeV3?: boolean;
  rechercheInvalide?: boolean;
} {
  let compteur = 0;
  const appels: Array<{ methode: string; url: string; headers: Headers; bodyTexte: string | undefined }> = [];
  const assetsParAlbum = new Map<string, Array<{ id: string; type: 'IMAGE' | 'VIDEO'; fileCreatedAt: string }>>();
  const dnsLookup: DnsLookupImmich = async () => [{ address: '93.184.216.34', family: 4 }];
  const double: {
    fetchImmich: FetchImmich;
    dnsLookup: DnsLookupImmich;
    appels: Array<{ methode: string; url: string; headers: Headers; bodyTexte: string | undefined }>;
    assetsParAlbum: Map<string, Array<{ id: string; type: 'IMAGE' | 'VIDEO'; fileCreatedAt: string }>>;
    prochainStatutUpload?: number;
    statutTags?: number;
    modeV3?: boolean;
    rechercheInvalide?: boolean;
  } = {
    fetchImmich: null as unknown as FetchImmich,
    dnsLookup,
    appels,
    assetsParAlbum,
  };

  const fetchImmich: FetchImmich = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const methode = (init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const bodyTexte = typeof init?.body === 'string' ? init.body : undefined;
    appels.push({ methode, url, headers, bodyTexte });

    const chemin = new URL(url).pathname.replace(/^\/api/, '');
    if (methode === 'GET' && chemin === '/users/me') {
      return new Response(JSON.stringify({ id: 'immich-u-1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (methode === 'POST' && chemin === '/albums') {
      compteur += 1;
      const id = `immich-alb-${compteur}`;
      assetsParAlbum.set(id, []);
      return new Response(JSON.stringify({ id }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (methode === 'GET' && chemin.startsWith('/albums/')) {
      const id = decodeURIComponent(chemin.slice('/albums/'.length));
      const corpsAlbum = double.modeV3 === true ? { id } : { id, assets: assetsParAlbum.get(id) ?? [] };
      return new Response(JSON.stringify(corpsAlbum), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (methode === 'POST' && chemin === '/search/metadata') {
      if (double.rechercheInvalide === true) {
        return new Response(JSON.stringify({ inattendu: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      const corps = JSON.parse(bodyTexte ?? '{}') as { albumIds?: string[] };
      const idAlbum = corps.albumIds?.[0] ?? '';
      return new Response(JSON.stringify({ assets: { items: assetsParAlbum.get(idAlbum) ?? [], nextPage: null } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (methode === 'POST' && chemin === '/assets') {
      compteur += 1;
      return new Response(JSON.stringify({ id: `immich-asset-${compteur}` }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (methode === 'PUT' && chemin === '/tags') {
      if (double.statutTags !== undefined) {
        return new Response(JSON.stringify({ message: 'Refusé' }), {
          status: double.statutTags,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify([{ id: 'immich-tag-1', name: 'Attroupe/Groupe A' }]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (methode === 'PUT' && chemin.startsWith('/tags/') && chemin.endsWith('/assets')) {
      return new Response(JSON.stringify([{ id: 'immich-asset-1', success: true }]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (methode === 'PUT' && chemin.endsWith('/assets')) {
      return new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (methode === 'DELETE' && chemin.endsWith('/assets')) {
      return new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (methode === 'GET' && chemin.startsWith('/assets/')) {
      return new Response(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]), {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });
    }
    if (methode === 'POST' && chemin === '/download/archive') {
      return new Response(Uint8Array.from([0x50, 0x4b, 0x05, 0x06]), {
        status: 200,
        headers: { 'content-type': 'application/zip' },
      });
    }
    return new Response(JSON.stringify({ error: 'not_found' }), { status: 404 });
  };

  double.fetchImmich = fetchImmich;
  return double;
}

function creerContexteTest(
  base: BaseTemporaire['base'],
  horloge: () => Date,
  fetchImmich: FetchImmich,
  dnsLookupImmich: DnsLookupImmich,
): Contexte {
  return {
    base,
    env: envValide({ ATTROUPE_BASE_URL: 'https://attroupe.exemple.test' }),
    journal: JOURNAL_SILENCIEUX,
    horloge,
    fetchImmich,
    dnsLookupImmich,
  } as unknown as Contexte;
}

describe('ClientImmich anti-SSRF et résilience réseau', () => {
  it('bloque un rebond DNS vers une IP privée ou 169.254.169.254', async () => {
    let appele = false;
    const client = new ClientImmich({
      allowPrivate: false,
      dnsLookupImpl: async () => [{ address: '127.0.0.1', family: 4 }],
      fetchImpl: async () => {
        appele = true;
        return new Response('{}', { status: 200 });
      },
    });
    const res = await client.testerConnexion('https://photos.exemple.fr/api', 'cle-1');
    expect(res.status).toBe('unreachable');
    expect(appele).toBe(false);

    const clientPrive = new ClientImmich({
      allowPrivate: true,
      dnsLookupImpl: async () => [{ address: '169.254.169.254', family: 4 }],
      fetchImpl: async () => {
        appele = true;
        return new Response('{}', { status: 200 });
      },
    });
    const resMeta = await clientPrive.testerConnexion('https://photos.exemple.fr/api', 'cle-1');
    expect(resMeta.status).toBe('unreachable');
    expect(appele).toBe(false);
  });

  it('ne réessaie pas sur 4xx mais réessaie une fois sur 5xx avec redirect manual', async () => {
    let essais401 = 0;
    const client401 = new ClientImmich({
      dnsLookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
      fetchImpl: async (_url, init) => {
        essais401 += 1;
        expect(init?.redirect).toBe('manual');
        return new Response('Unauthorized', { status: 401 });
      },
    });
    const res401 = await client401.testerConnexion('https://photos.exemple.fr/api', 'mauvaise-cle');
    expect(res401.status).toBe('unauthorized');
    expect(essais401).toBe(1);

    let essais502 = 0;
    const client502 = new ClientImmich({
      dnsLookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
      fetchImpl: async () => {
        essais502 += 1;
        if (essais502 === 1) return new Response('Bad Gateway', { status: 502 });
        return new Response(JSON.stringify({ id: 'u1' }), { status: 200 });
      },
    });
    const res502 = await client502.testerConnexion('https://photos.exemple.fr/api', 'bonne-cle');
    expect(res502).toEqual({ status: 'ok', immich_user_id: 'u1' });
    expect(essais502).toBe(2);
  });
});

describe('ClientImmich : le délai ne borne que les en-têtes d’un média', () => {
  let serveur: Server;
  let baseUrl = '';

  beforeEach(async () => {
    serveur = createServer((req, res) => {
      if (req.url?.startsWith('/api/assets/lent/original') === true) {
        // En-têtes immédiats, puis 5 morceaux espacés de 150 ms : ~750 ms au total, bien au-delà du délai de 300 ms.
        res.writeHead(200, { 'content-type': 'video/mp4' });
        let envoyes = 0;
        const minuteur = setInterval(() => {
          res.write('0123456789');
          envoyes += 1;
          if (envoyes === 5) {
            clearInterval(minuteur);
            res.end();
          }
        }, 150);
        res.on('close', () => clearInterval(minuteur));
        return;
      }
      // En-têtes jamais envoyés : l'appel doit échouer sur le délai.
      res.on('close', () => undefined);
    });
    await new Promise<void>((resolve) => serveur.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}/api`;
  });

  afterEach(async () => {
    serveur.closeAllConnections();
    await new Promise<void>((resolve) => serveur.close(() => resolve()));
  });

  it('livre un corps entier même si le transfert dépasse le délai', async () => {
    const client = new ClientImmich({ allowPrivate: true, delaiMs: 300 });
    const media = await client.recupererMediaImmich(baseUrl, 'cle', 'lent', 'original');
    expect(media.status).toBe(200);
    if (media.body === null || media.body instanceof ArrayBuffer) throw new Error('flux attendu');
    const lecteur = media.body.getReader();
    const morceaux: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      morceaux.push(value);
    }
    expect(Buffer.concat(morceaux).toString()).toBe('0123456789'.repeat(5));
  });

  it('se connecte à l’adresse épinglée (résolue une seule fois) pour un nom que le système ne résout pas', async () => {
    const port = (serveur.address() as AddressInfo).port;
    const dnsLookupImpl = vi.fn(async () => [{ address: '127.0.0.1', family: 4 }]);
    const client = new ClientImmich({ allowPrivate: true, delaiMs: 300, dnsLookupImpl });
    // `.invalid` ne se résout nulle part : seul l'épinglage sur l'adresse vérifiée peut faire aboutir la connexion.
    const media = await client.recupererMediaImmich(`http://immich-epingle.invalid:${port}/api`, 'cle', 'lent', 'original');
    expect(media.status).toBe(200);
    expect(dnsLookupImpl).toHaveBeenCalledTimes(1);
    if (media.body !== null && !(media.body instanceof ArrayBuffer)) await media.body.cancel();
  });

  it('échoue toujours si les en-têtes n’arrivent pas dans le délai', async () => {
    const client = new ClientImmich({ allowPrivate: true, delaiMs: 200 });
    await expect(client.recupererMediaImmich(baseUrl, 'cle', 'muet', 'original')).rejects.toMatchObject({ code: 'injoignable' });
  });
});

describe('service Immich & Photos (unité)', () => {
  let t: BaseTemporaire;
  let d: DeuxGroupes;
  let maintenant: Date;
  let contexte: Contexte;
  let double: ReturnType<typeof creerDoubleImmich>;

  beforeEach(() => {
    t = baseTemporaire();
    d = deuxGroupes(t.base);
    maintenant = new Date('2027-04-01T12:00:00Z');
    double = creerDoubleImmich();
    contexte = creerContexteTest(t.base, () => maintenant, double.fetchImmich, double.dnsLookup);
  });
  afterEach(() => t.nettoyer());

  it('sans configuration Immich : fonctionnalites.photos est false et les routes albums répondent 409 immich.non_configure', async () => {
    expect(detailGroupe(d.scopeA).fonctionnalites.photos).toBe(false);
    expect(lireEtatImmich(d.scopeA)).toEqual({ configure: false });
    expect(() => listerAlbumsGroupe(contexte, d.scopeA)).toThrowError(ErreurHttp);
    try {
      listerAlbumsGroupe(contexte, d.scopeA);
    } catch (e) {
      expect(e).toBeInstanceOf(ErreurHttp);
      expect((e as ErreurHttp).statut).toBe(409);
      expect((e as ErreurHttp).cle).toBe('immich.non_configure');
    }
  });

  it('chiffre la clé au repos, ne l’expose jamais, active photos: true et relaie les URL signées', async () => {
    const etat = await configurerImmich(contexte, d.scopeA, {
      base_url: 'https://photos.exemple.fr/api/',
      api_key: 'super-cle-secrete-immich',
    });
    expect(etat).toMatchObject({
      configure: true,
      base_url: 'https://photos.exemple.fr/api',
      status: 'ok',
    });
    expect(JSON.stringify(etat)).not.toContain('super-cle-secrete-immich');
    expect(JSON.stringify(etat)).not.toContain('api_key_cipher');

    const brut = lireConfigImmich(d.scopeA);
    expect(brut?.api_key_cipher.toString('utf8')).not.toContain('super-cle-secrete-immich');

    expect(detailGroupe(d.scopeA).fonctionnalites.photos).toBe(true);

    const album = await creerAlbumGroupe(contexte, d.scopeA, { title: 'Week-end Jura' });
    expect(album.title).toBe('Week-end Jura');

    const { photos } = await televerserPhotosAlbum(contexte, d.scopeA, album.id, [
      { filename: 'lac.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([1, 2, 3, 4]) },
    ]);
    expect(photos).toHaveLength(1);
    const photo = photos[0];
    if (photo === undefined) throw new Error('Photo manquante.');
    expect(photo.thumbnail_url).toContain(`/media/${album.id}/${photo.immich_asset_id}/thumbnail?`);

    // Vérifie la signature HMAC de l'URL générée : Alice peut lire, Bob ne peut pas rejouer l'URL d'Alice.
    const url = new URL(photo.thumbnail_url, 'https://attroupe.exemple.test');
    const exp = url.searchParams.get('exp');
    const sig = url.searchParams.get('sig');
    if (exp === null || sig === null) throw new Error('Paramètres de signature manquants.');

    const porteeAlice = creerPorteeUtilisateur(t.base, d.a.userId);
    const mediaAlice = await servirMediaSigne(contexte, porteeAlice, {
      albumId: album.id,
      assetId: photo.immich_asset_id,
      taille: 'thumbnail',
      exp,
      sig,
    });
    expect(mediaAlice.status).toBe(200);

    const porteeBob = creerPorteeUtilisateur(t.base, d.b.userId);
    await expect(
      servirMediaSigne(contexte, porteeBob, {
        albumId: album.id,
        assetId: photo.immich_asset_id,
        taille: 'thumbnail',
        exp,
        sig,
      }),
    ).rejects.toMatchObject({ statut: 403, cle: 'media.signature_invalide' });

    // Retrait d'Alice de A : même avec sa propre URL signée valide, elle reçoit 404 media.introuvable.
    t.sql
      .prepare("UPDATE memberships SET status = 'removed', ended_at = '2027-04-01T12:00:00Z' WHERE group_id = ? AND user_id = ?")
      .run(d.a.groupId, d.a.userId);
    await expect(
      servirMediaSigne(contexte, porteeAlice, {
        albumId: album.id,
        assetId: photo.immich_asset_id,
        taille: 'thumbnail',
        exp,
        sig,
      }),
    ).rejects.toMatchObject({ statut: 404, cle: 'media.introuvable' });
  });

  it('gère le droit fin de suppression photo (auteur ou admin → ok, autre membre → 403) et le débranchement', async () => {
    await configurerImmich(contexte, d.scopeA, {
      base_url: 'https://photos.exemple.fr/api',
      api_key: 'cle-a',
    });
    const album = await creerAlbumGroupe(contexte, d.scopeA, { title: 'Soirée' });
    await televerserPhotosAlbum(contexte, d.scopeA, album.id, [
      { filename: 'a.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([1, 2, 3]) },
    ]);

    // Ajoute un simple membre Carole dans A
    const caroleId = '01900000-0000-7000-8000-000000000099';
    const memCarole = '01900000-0000-7000-8000-000000000199';
    t.sql
      .prepare(
        "INSERT INTO users (id, email, username, display_name, password_hash, email_verified_at, created_at, updated_at) VALUES (?, 'carole@exemple.test', 'carole_t', 'Carole', 'hash', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
      )
      .run(caroleId);
    t.sql
      .prepare(
        "INSERT INTO memberships (id, group_id, user_id, role, status, joined_at, created_at, updated_at) VALUES (?, ?, ?, 'member', 'active', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
      )
      .run(memCarole, d.a.groupId, caroleId);
    const scopeCarole = creerScope(t.base, caroleId, d.a.groupId);

    double.assetsParAlbum.set(album.immich_album_id, [
      { id: 'immich-asset-2', type: 'IMAGE', fileCreatedAt: '2027-04-01T12:00:00Z' },
    ]);
    const liste = await listerPhotosAlbum(contexte, scopeCarole, album.id, true);
    expect(liste.photos).toHaveLength(1);

    // Carole ne peut pas retirer la photo déposée par Alice (403 droit.photo_requis)
    const { photos: photosAvant } = await televerserPhotosAlbum(contexte, d.scopeA, album.id, [
      { filename: 'b.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([4, 5, 6]) },
    ]);
    const photoB = photosAvant[0];
    if (photoB === undefined) throw new Error('Photo B manquante.');
    await expect(retirerPhotoAlbum(contexte, scopeCarole, album.id, photoB.immich_asset_id)).rejects.toMatchObject({
      statut: 403,
      cle: 'droit.photo_requis',
    });

    // Alice (auteure / admin) peut la retirer
    await retirerPhotoAlbum(contexte, d.scopeA, album.id, photoB.immich_asset_id);

    // Test connexion & débranchement
    const testEtat = await testerConfigurationImmich(contexte, d.scopeA);
    expect(testEtat).toMatchObject({ configure: true, status: 'ok' });

    supprimerConfigurationImmich(d.scopeA);
    expect(detailGroupe(d.scopeA).fonctionnalites.photos).toBe(false);
  });

  it('préfixe le nom du groupe et renseigne la description Immich (avec la date de l’événement si lié)', async () => {
    await configurerImmich(contexte, d.scopeA, {
      base_url: 'https://photos.exemple.fr/api',
      api_key: 'cle-a',
    });

    // 1. Album libre (sans événement lié)
    const albumLibre = await creerAlbumGroupe(contexte, d.scopeA, { title: 'Souvenirs divers' });
    expect(albumLibre.title).toBe('Souvenirs divers');

    // 2. Album lié à un événement sur un seul jour
    const evUnJour = creerEvenement(d.scopeA, {
      title: 'Soirée raclette',
      description: null,
      location_name: null,
      location_address: null,
      location_lat: null,
      location_lon: null,
      all_day: false,
      starts_at: '2026-12-14T19:00:00Z',
      ends_at: '2026-12-14T22:00:00Z',
      time_zone: 'Europe/Paris',
      arrival_note: null,
      host_membership_id: null,
      currency_code: null,
      capacity: null,
    });
    const albumUnJour = await creerAlbumGroupe(contexte, d.scopeA, {
      title: 'Photos raclette',
      event_id: evUnJour.id,
    });
    expect(albumUnJour.title).toBe('Photos raclette');

    // 3. Album lié à un événement multi-jours
    const evMultiJours = creerEvenement(d.scopeA, {
      title: 'Week-end ski',
      description: null,
      location_name: null,
      location_address: null,
      location_lat: null,
      location_lon: null,
      all_day: false,
      starts_at: '2027-01-15T18:00:00Z',
      ends_at: '2027-01-17T16:00:00Z',
      time_zone: 'Europe/Paris',
      arrival_note: null,
      host_membership_id: null,
      currency_code: null,
      capacity: null,
    });
    await creerAlbumGroupe(contexte, d.scopeA, {
      title: 'Photos ski',
      event_id: evMultiJours.id,
    });

    const creationsImmich = double.appels
      .filter((a) => a.methode === 'POST' && a.url.endsWith('/albums'))
      .map((a) => JSON.parse(a.bodyTexte ?? '{}') as { albumName?: string; description?: string });

    expect(creationsImmich).toEqual([
      {
        albumName: '[Groupe A] Souvenirs divers',
        description: 'Groupe Attroupe : Groupe A',
      },
      {
        albumName: '[Groupe A] Photos raclette',
        description: 'Groupe Attroupe : Groupe A\nÉvénement : Soirée raclette (du 14 décembre 2026)',
      },
      {
        albumName: '[Groupe A] Photos ski',
        description: 'Groupe Attroupe : Groupe A\nÉvénement : Week-end ski (du 15 janvier 2027 au 17 janvier 2027)',
      },
    ]);
  });

  it('applique le tag Attroupe/<groupe> aux médias téléversés et tolère un refus 403 sur les tags', async () => {
    await configurerImmich(contexte, d.scopeA, {
      base_url: 'https://photos.exemple.fr/api',
      api_key: 'cle-a',
    });
    const album = await creerAlbumGroupe(contexte, d.scopeA, { title: 'Tag test' });

    await televerserPhotosAlbum(contexte, d.scopeA, album.id, [
      { filename: 'photo1.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([1, 2, 3]) },
      { filename: 'video1.mp4', mimeType: 'video/mp4', buffer: Buffer.from([4, 5, 6]) },
    ]);

    const appelPutTag = double.appels.find((a) => a.methode === 'PUT' && new URL(a.url).pathname === '/api/tags');
    expect(appelPutTag).toBeDefined();
    expect(JSON.parse(appelPutTag?.bodyTexte ?? '{}')).toEqual({ tags: ['Attroupe/Groupe A'] });

    const appelPutTagAssets = double.appels.find(
      (a) => a.methode === 'PUT' && new URL(a.url).pathname === '/api/tags/immich-tag-1/assets',
    );
    expect(appelPutTagAssets).toBeDefined();
    const corpsAssets = JSON.parse(appelPutTagAssets?.bodyTexte ?? '{}') as { ids?: string[] };
    expect(corpsAssets.ids).toHaveLength(2);

    // Si la clé API n'a pas les permissions `tag.*` (403), l'envoi de photo réussit tout de même.
    double.statutTags = 403;
    const { photos } = await televerserPhotosAlbum(contexte, d.scopeA, album.id, [
      { filename: 'photo2.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([7, 8, 9]) },
    ]);
    expect(photos).toHaveLength(1);
  });

  it('synchronise les photos sous Immich v3 via POST /search/metadata sans vider le cache local', async () => {
    double.modeV3 = true;
    await configurerImmich(contexte, d.scopeA, {
      base_url: 'https://photos.exemple.fr/api',
      api_key: 'cle-a',
    });
    const album = await creerAlbumGroupe(contexte, d.scopeA, { title: 'Album v3' });

    const { photos: envoyees } = await televerserPhotosAlbum(contexte, d.scopeA, album.id, [
      { filename: 'vacances.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([1, 2, 3]) },
    ]);
    expect(envoyees).toHaveLength(1);
    const idImmich = envoyees[0]?.immich_asset_id ?? '';
    double.assetsParAlbum.set(album.immich_album_id, [
      { id: idImmich, type: 'IMAGE', fileCreatedAt: '2026-12-14T15:00:00Z' },
    ]);

    const resync = await listerPhotosAlbum(contexte, d.scopeA, album.id, true);
    expect(resync.photos).toHaveLength(1);
    expect(resync.photos[0]?.immich_asset_id).toBe(idImmich);

    // Si Immich renvoie un format inattendu sur /search/metadata, le cache local est préservé (sync_status='error').
    double.rechercheInvalide = true;
    const apresErreur = await listerPhotosAlbum(contexte, d.scopeA, album.id, true);
    expect(apresErreur.album.sync_status).toBe('error');
    expect(apresErreur.photos).toHaveLength(1);
  });

  it('télécharge une archive ZIP d’un album non vide et refuse un album vide (409 album.vide)', async () => {
    await configurerImmich(contexte, d.scopeA, {
      base_url: 'https://photos.exemple.fr/api',
      api_key: 'cle-a',
    });
    const album = await creerAlbumGroupe(contexte, d.scopeA, { title: 'Été 2027!' });

    await expect(telechargerArchiveAlbum(contexte, d.scopeA, album.id)).rejects.toMatchObject({
      statut: 409,
      cle: 'album.vide',
    });

    const { photos } = await televerserPhotosAlbum(contexte, d.scopeA, album.id, [
      { filename: 'plage.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([1, 2, 3]) },
      { filename: 'montagne.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([4, 5, 6]) },
    ]);
    const premierePhoto = photos[0];
    if (premierePhoto === undefined) throw new Error('Photo manquante.');

    const { nomFichier, media } = await telechargerArchiveAlbum(contexte, d.scopeA, album.id);
    expect(nomFichier).toBe('Été 2027.zip');
    expect(media.status).toBe(200);
    expect(media.contentType).toBe('application/zip');

    // Téléchargement sélectif : seul l'identifiant appartenant à l'album est transmis à Immich.
    const selection = await telechargerArchiveAlbum(contexte, d.scopeA, album.id, [
      premierePhoto.immich_asset_id,
      'asset-etranger-autre-groupe',
    ]);
    expect(selection.nomFichier).toBe('Été 2027.zip');
    expect(selection.media.status).toBe(200);
    const appelsArchive = double.appels.filter((a) => a.methode === 'POST' && new URL(a.url).pathname === '/api/download/archive');
    expect(appelsArchive).toHaveLength(2);
    expect(JSON.parse(appelsArchive[1]?.bodyTexte ?? '{}')).toEqual({
      assetIds: [premierePhoto.immich_asset_id],
    });

    // Refus 404 photo.introuvable si aucun identifiant fourni n'appartient à l'album.
    await expect(
      telechargerArchiveAlbum(contexte, d.scopeA, album.id, ['asset-etranger-autre-groupe']),
    ).rejects.toMatchObject({
      statut: 404,
      cle: 'photo.introuvable',
    });
  });

  it('notifie les autres membres du groupe (photos_added) lors de notifierAjoutPhotosAlbum et televerserPhotosAlbum', async () => {
    const sql = brut(t.base);
    sql
      .prepare(
        `INSERT INTO users (id, email, username, display_name, created_at, updated_at)
         VALUES ('ua2', 'a2@exemple.test', 'user_a2', 'Compagnon A', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
      )
      .run();
    sql
      .prepare(
        `INSERT INTO memberships (id, group_id, user_id, role, joined_at, created_at, updated_at)
         VALUES ('ma2', ?, 'ua2', 'member', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
      )
      .run(d.a.groupId);

    await configurerImmich(contexte, d.scopeA, {
      base_url: 'https://photos.exemple.fr/api',
      api_key: 'cle-a',
    });
    const album = await creerAlbumGroupe(contexte, d.scopeA, { title: 'Weekend Alpes' });

    const porteeAuteur = creerPorteeUtilisateur(t.base, d.a.userId);
    const porteeCompagnon = creerPorteeUtilisateur(t.base, 'ua2');

    // notifier = false : aucune notification créée.
    await televerserPhotosAlbum(
      contexte,
      d.scopeA,
      album.id,
      [{ filename: 'neige.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([1, 2, 3]) }],
      false,
    );
    expect(listerMesNotifications(porteeCompagnon).notifications).toHaveLength(0);
    expect(listerMesNotifications(porteeAuteur).notifications).toHaveLength(0);

    // notifier = true : une notification photos_added pour les autres membres uniquement.
    await televerserPhotosAlbum(
      contexte,
      d.scopeA,
      album.id,
      [{ filename: 'sommet.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([4, 5, 6]) }],
      true,
    );
    const notifsUpload = listerMesNotifications(porteeCompagnon).notifications;
    expect(notifsUpload).toHaveLength(1);
    expect(notifsUpload[0]).toMatchObject({
      kind: 'photos_added',
      subject_type: 'album',
      subject_id: album.id,
      payload: {
        album_id: album.id,
        title: 'Weekend Alpes',
        count: '1',
        actor_name: 'Membre A',
      },
    });
    expect(listerMesNotifications(porteeAuteur).notifications).toHaveLength(0);

    // notifierAjoutPhotosAlbum : crée aussi une notification photos_added pour les autres membres uniquement.
    notifierAjoutPhotosAlbum(contexte, d.scopeA, album.id, 4);
    const notifsManuelles = listerMesNotifications(porteeCompagnon).notifications;
    expect(notifsManuelles).toHaveLength(2);
    expect(notifsManuelles[0]).toMatchObject({
      kind: 'photos_added',
      subject_type: 'album',
      subject_id: album.id,
      payload: {
        album_id: album.id,
        title: 'Weekend Alpes',
        count: '4',
        actor_name: 'Membre A',
      },
    });
    expect(listerMesNotifications(porteeAuteur).notifications).toHaveLength(0);
  });
});
