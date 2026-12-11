import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creerPorteeUtilisateur } from '../../server/db/portee-utilisateur.js';
import { lireDepense, lireRemboursement } from '../../server/db/queries/depenses.js';
import { lireEvenement, filDeEvenement } from '../../server/db/queries/evenements.js';
import { creerAlbum, enregistrerConfigImmich, lireAlbum } from '../../server/db/queries/immich.js';
import { lireArticle, lireListe } from '../../server/db/queries/listes.js';
import { listerMesNotifications } from '../../server/db/queries/notifications.js';
import { lireSondage } from '../../server/db/queries/sondages.js';
import { lireTache } from '../../server/db/queries/taches.js';
import { creerScope, type GroupScope } from '../../server/db/scope.js';
import { JOUR_MS, versInstant } from '../../server/domain/instant.js';
import { chiffrerCleImmich } from '../../server/domain/immich.js';
import type { Contexte } from '../../server/http/contexte.js';
import { ErreurHttp } from '../../server/http/erreurs.js';
import { JOURNAL_SILENCIEUX } from '../../server/http/middleware/journal.js';
import type { Authentification } from '../../server/http/middleware/session.js';
import { LimiteurCadence, REGLES_PAR_DEFAUT } from '../../server/services/cadence.js';
import {
  DUREE_RETENTION_CORBEILLE_JOURS,
  listerCorbeilleService,
  listerGroupesSupprimesService,
  purgerGroupeDefinitivementService,
  restaurerElementService,
  restaurerGroupeService,
  supprimerDefinitivementService,
  viderCorbeilleService,
} from '../../server/services/corbeille.js';
import {
  cloturerEvenementService,
  confirmerRemboursementService,
  creerDepenseService,
  creerRemboursementService,
  modifierDepenseService,
  reouvrirEvenementService,
  supprimerDepenseService,
  supprimerRemboursementService,
} from '../../server/services/depenses.js';
import {
  annulerEvenement,
  creerEvenement,
  modifierEvenement,
  supprimerEvenementService,
} from '../../server/services/evenements.js';
import {
  changerRole,
  inviter,
  modifierGroupe,
  obtenirQrInvitation,
  quitter,
  retirerMembre,
  supprimerGroupeService,
} from '../../server/services/groupes.js';
import {
  creerAlbumGroupe,
  supprimerAlbumGroupe,
} from '../../server/services/immich.js';
import { accepter, accepterCodeQr } from '../../server/services/invitations.js';
import { listerJournalService } from '../../server/services/journal.js';
import { ajouterArticle, creerListe, retirerArticle, supprimerListe } from '../../server/services/listes.js';
import { annulerSondage, convertirSondage, creerSondage } from '../../server/services/sondages.js';
import { creerTache, supprimerTache } from '../../server/services/taches-evenement.js';
import { demarrerTaches } from '../../server/services/taches.js';
import { DiffuseurTempsReel } from '../../server/services/temps-reel.js';
import { baseTemporaire, deuxGroupes, type BaseTemporaire, type DeuxGroupes } from '../fixtures/base.js';
import { envValide } from '../fixtures/env.js';

function capturerErreurHttp(fn: () => unknown): ErreurHttp {
  try {
    fn();
  } catch (e) {
    if (e instanceof ErreurHttp) return e;
    throw e;
  }
  throw new Error('Une ErreurHttp était attendue.');
}

describe('services corbeille et journal d’activité (unité)', () => {
  let t: BaseTemporaire;
  let d: DeuxGroupes;
  let instantCourant: Date;
  let contexte: Contexte;
  let evenementsSse: Array<{ type: string; ressource: string; id: string; parent_id: string | null }>;
  let mCarole: string;
  let uCarole: string;
  let scopeCarole: GroupScope;

  beforeEach(() => {
    t = baseTemporaire();
    d = deuxGroupes(t.base);
    instantCourant = new Date('2026-10-01T10:00:00Z');
    const horloge = (): Date => instantCourant;
    const diffuseur = new DiffuseurTempsReel({ horloge, journal: JOURNAL_SILENCIEUX });
    evenementsSse = [];
    const diffuseurEspion = Object.assign(Object.create(diffuseur), {
      diffuser: (scope: GroupScope, ev: { type: string; ressource: string; id: string; parent_id: string | null }) => {
        evenementsSse.push(ev);
        diffuseur.diffuser(scope, ev);
      },
      fermerMembre: (scope: GroupScope, membreId: string) => diffuseur.fermerMembre(scope, membreId),
      fermerTout: () => diffuseur.fermerTout(),
    }) as DiffuseurTempsReel;

    contexte = {
      base: t.base,
      env: envValide({ ATTROUPE_BASE_URL: 'https://attroupe.exemple.test' }),
      journal: JOURNAL_SILENCIEUX,
      horloge,
      limiteur: new LimiteurCadence(horloge),
      regles: REGLES_PAR_DEFAUT,
      parametresScrypt: { N: 16384, r: 8, p: 1 },
      delaiMinimalOubliMs: 0,
      cookieSecurise: false,
      diffuseur: diffuseurEspion,
      dnsLookupImmich: async () => [{ address: '93.184.216.34', family: 4 }],
      fetchImmich: async () =>
        new Response(JSON.stringify({ id: 'immich-created-1' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        }),
    };

    uCarole = 'u-carole';
    mCarole = 'm-carole';
    const t0 = versInstant(instantCourant);
    t.sql
      .prepare(
        `INSERT INTO users (id, email, email_verified_at, password_hash, username, display_name, created_at, updated_at)
         VALUES (?, 'carole@exemple.test', ?, 'h', 'carole', 'Carole', ?, ?)`,
      )
      .run(uCarole, t0, t0, t0);
    t.sql
      .prepare(
        `INSERT INTO memberships (id, group_id, user_id, role, status, joined_at, created_at, updated_at)
         VALUES (?, ?, ?, 'member', 'active', ?, ?, ?)`,
      )
      .run(mCarole, d.a.groupId, uCarole, t0, t0, t0);
    t.sql.prepare('UPDATE users SET email_verified_at = ?').run(t0);
    scopeCarole = creerScope(t.base, uCarole, d.a.groupId);
  });

  afterEach(() => {
    contexte.diffuseur.fermerTout();
    t.nettoyer();
  });

  const champsEvenement = (titre = 'Barbecue'): Parameters<typeof creerEvenement>[2] => ({
    title: titre,
    description: null,
    location_name: null,
    location_address: null,
    location_lat: null,
    location_lon: null,
    all_day: false,
    starts_at: '2026-12-10T18:00:00Z',
    ends_at: null,
    time_zone: 'Europe/Paris',
    arrival_note: null,
    host_membership_id: null,
    currency_code: null,
    capacity: null,
  });

  it('enrichit la corbeille avec expires_at (+30 jours) et jours_restants et restaure les 8 types avec journal et SSE', () => {
    expect(DUREE_RETENTION_CORBEILLE_JOURS).toBe(30);

    const ev = creerEvenement(contexte, d.scopeA, champsEvenement('Soirée raclette'));
    const liste = creerListe(contexte, d.scopeA, { title: 'Courses fromage', event_id: null });
    const art = ajouterArticle(contexte, d.scopeA, liste.id, { label: 'Reblochon', quantity: '2' });
    const tache = creerTache(contexte, d.scopeA, { title: 'Apporter appareil', details: null, event_id: null, due_at: null });
    const dep = creerDepenseService(contexte, d.scopeA, {
      event_id: null,
      label: 'Fromagerie',
      spent_on: '2026-10-01',
      payer_membership_id: d.a.membershipId,
      amount_minor: 3000,
      currency_code: 'EUR',
      split_mode: 'equal',
      note: null,
      shares: [{ membership_id: d.a.membershipId }, { membership_id: mCarole }],
    });
    const remb = creerRemboursementService(contexte, d.scopeA, {
      event_id: null,
      from_membership_id: mCarole,
      to_membership_id: d.a.membershipId,
      amount_minor: 1500,
      currency_code: 'EUR',
      settled_on: '2026-10-01',
      method_note: null,
    });
    const sondage = creerSondage(contexte, d.scopeA, {
      title: 'Quelle date ?',
      description: null,
      closes_at: null,
      options: [{ all_day: true, starts_at: '2026-12-20', ends_at: null }],
    });
    enregistrerConfigImmich(d.scopeA, {
      base_url: 'https://immich.exemple.test/api',
      api_key_cipher: Buffer.from([1]),
      api_key_nonce: Buffer.from([2]),
      api_key_fingerprint: 'fp',
      immich_user_id: null,
      status: 'ok',
      last_checked_at: versInstant(instantCourant),
      last_error: null,
    });
    const album = creerAlbum(d.scopeA, { title: 'Photos raclette', event_id: null, immich_album_id: 'imm-1' });

    // Suppression douce de tous les éléments (sondage supprimé directement via scope, les autres via services).
    supprimerEvenementService(contexte, d.scopeA, ev.id);
    // Le fil de l'événement est supprimé avec exactement le même deleted_at.
    expect(filDeEvenement(d.scopeA, ev.id)).toBeUndefined();
    const tsEv = t.sql.prepare('SELECT deleted_at FROM events WHERE id = ?').pluck().get(ev.id);
    const tsFil = t.sql.prepare("SELECT deleted_at FROM threads WHERE event_id = ? AND kind = 'event'").pluck().get(ev.id);
    expect(tsFil).toBe(tsEv);

    retirerArticle(contexte, d.scopeA, liste.id, art.id);
    // Décaler deleted_at de l'article pour qu'il ait été supprimé avant sa liste (sinon restaurerListe le restaure avec elle).
    t.sql.prepare("UPDATE shopping_items SET deleted_at = '2026-09-30T10:00:00Z' WHERE id = ?").run(art.id);
    supprimerListe(contexte, d.scopeA, liste.id);
    supprimerTache(contexte, d.scopeA, tache.id);
    supprimerDepenseService(contexte, d.scopeA, dep.id);
    supprimerRemboursementService(contexte, d.scopeA, remb.id);
    d.scopeA.supprimerDoux('date_polls', sondage.id);
    d.scopeA.supprimerDoux('albums', album.id);

    // Avancer de 10 jours et 12 heures : reste 20 jours (ceil(19.5)).
    instantCourant = new Date(instantCourant.getTime() + 10 * JOUR_MS + 12 * 60 * 60 * 1000);
    const corbeille = listerCorbeilleService(contexte, d.scopeA);
    expect(corbeille.evenements).toHaveLength(1);
    expect(corbeille.evenements[0]?.jours_restants).toBe(20);
    expect(corbeille.evenements[0]?.expires_at).toBe('2026-10-31T10:00:00Z');
    expect(corbeille.listes).toHaveLength(1);
    expect(corbeille.articles).toHaveLength(1);
    expect(corbeille.taches).toHaveLength(1);
    expect(corbeille.depenses).toHaveLength(1);
    expect(corbeille.remboursements).toHaveLength(1);
    expect(corbeille.sondages).toHaveLength(1);
    expect(corbeille.albums).toHaveLength(1);

    // Article bloqué tant que sa liste parente est supprimée.
    const errArticle = capturerErreurHttp(() => restaurerElementService(contexte, scopeCarole, 'article', art.id));
    expect(errArticle.statut).toBe(409);
    expect(errArticle.cle).toBe('liste.supprimee');

    // Tout membre actif (Carole, simple membre) peut restaurer.
    const notifsAvant = listerMesNotifications(creerPorteeUtilisateur(t.base, d.a.userId)).non_lues;
    evenementsSse = [];

    restaurerElementService(contexte, scopeCarole, 'evenement', ev.id);
    restaurerElementService(contexte, scopeCarole, 'liste', liste.id);
    restaurerElementService(contexte, scopeCarole, 'article', art.id);
    restaurerElementService(contexte, scopeCarole, 'tache', tache.id);
    restaurerElementService(contexte, scopeCarole, 'depense', dep.id);
    restaurerElementService(contexte, scopeCarole, 'remboursement', remb.id);
    restaurerElementService(contexte, scopeCarole, 'sondage', sondage.id);
    restaurerElementService(contexte, scopeCarole, 'album', album.id);

    expect(lireEvenement(d.scopeA, ev.id)).toBeDefined();
    expect(filDeEvenement(d.scopeA, ev.id)).toBeDefined();
    expect(lireListe(d.scopeA, liste.id)).toBeDefined();
    expect(lireArticle(d.scopeA, liste.id, art.id)).toBeDefined();
    expect(lireTache(d.scopeA, tache.id)).toBeDefined();
    expect(lireDepense(d.scopeA, dep.id)).toBeDefined();
    expect(lireRemboursement(d.scopeA, remb.id)).toBeDefined();
    expect(lireSondage(d.scopeA, sondage.id)).toBeDefined();
    expect(lireAlbum(d.scopeA, album.id)).toBeDefined();

    // Restauration d'une dépense et d'un règlement par Carole notifie Alice (mouvement de solde).
    const notifsApres = listerMesNotifications(creerPorteeUtilisateur(t.base, d.a.userId)).non_lues;
    expect(notifsApres).toBe(notifsAvant + 2);

    expect(evenementsSse.map((e) => e.type)).toEqual([
      'evenement.restaure',
      'liste.restauree',
      'article.restaure',
      'tache.restauree',
      'depense.restauree',
      'remboursement.restaure',
      'sondage.restaure',
      'album.restaure',
    ]);

    const actions = listerJournalService(d.scopeA, { limit: 20 }).map((e) => e.action);
    expect(actions).toContain('event.restored');
    expect(actions).toContain('list.restored');
    expect(actions).toContain('item.restored');
    expect(actions).toContain('task.restored');
    expect(actions).toContain('expense.restored');
    expect(actions).toContain('settlement.restored');
    expect(actions).toContain('poll.restored');
    expect(actions).toContain('album.restored');
  });

  it('applique les invariants parents et le cloisonnement à la restauration (409 / 404)', () => {
    const ev = creerEvenement(contexte, d.scopeA, champsEvenement('Week-end'));
    const liste = creerListe(contexte, d.scopeA, { title: 'Courses', event_id: ev.id });
    const tache = creerTache(contexte, d.scopeA, { title: 'Pain', details: null, event_id: ev.id, due_at: null });
    const dep = creerDepenseService(contexte, d.scopeA, {
      event_id: ev.id,
      label: 'Gîte',
      spent_on: '2026-10-01',
      payer_membership_id: d.a.membershipId,
      amount_minor: 5000,
      currency_code: 'EUR',
      split_mode: 'equal',
      note: null,
      shares: [{ membership_id: d.a.membershipId }],
    });
    const remb = creerRemboursementService(contexte, d.scopeA, {
      event_id: ev.id,
      from_membership_id: mCarole,
      to_membership_id: d.a.membershipId,
      amount_minor: 1000,
      currency_code: 'EUR',
      settled_on: '2026-10-01',
      method_note: null,
    });
    const alb1 = creerAlbum(d.scopeA, { title: 'Album 1', event_id: ev.id, immich_album_id: 'imm-a1' });

    supprimerListe(contexte, d.scopeA, liste.id);
    supprimerTache(contexte, d.scopeA, tache.id);
    supprimerDepenseService(contexte, d.scopeA, dep.id);
    supprimerRemboursementService(contexte, d.scopeA, remb.id);
    d.scopeA.supprimerDoux('albums', alb1.id);
    supprimerEvenementService(contexte, d.scopeA, ev.id);

    // Tant que l'événement parent est supprimé : 409 evenement.supprime pour liste, tache, depense, remboursement, album.
    for (const [type, id] of [
      ['liste', liste.id],
      ['tache', tache.id],
      ['depense', dep.id],
      ['remboursement', remb.id],
      ['album', alb1.id],
    ] as const) {
      const err = capturerErreurHttp(() => restaurerElementService(contexte, d.scopeA, type, id));
      expect(err.statut).toBe(409);
      expect(err.cle).toBe('evenement.supprime');
    }

    // Restauration de l'événement puis clôture -> 409 evenement.cloture pour depense et remboursement.
    restaurerElementService(contexte, d.scopeA, 'evenement', ev.id);
    cloturerEvenementService(contexte, d.scopeA, ev.id);
    for (const [type, id] of [
      ['depense', dep.id],
      ['remboursement', remb.id],
    ] as const) {
      const err = capturerErreurHttp(() => restaurerElementService(contexte, d.scopeA, type, id));
      expect(err.statut).toBe(409);
      expect(err.cle).toBe('evenement.cloture');
    }

    // Conflit d'unicité album sur event_id -> 409 album.conflit_evenement.
    creerAlbum(d.scopeA, { title: 'Album 2', event_id: ev.id, immich_album_id: 'imm-a2' });
    const errAlbum = capturerErreurHttp(() => restaurerElementService(contexte, d.scopeA, 'album', alb1.id));
    expect(errAlbum.statut).toBe(409);
    expect(errAlbum.cle).toBe('album.conflit_evenement');

    // Cloisonnement : le groupe B reçoit 404 sur les éléments en corbeille de A.
    const errCloison = capturerErreurHttp(() => restaurerElementService(contexte, d.scopeB, 'depense', dep.id));
    expect(errCloison.statut).toBe(404);
    expect(errCloison.cle).toBe('depense.introuvable');
  });

  it('supprimerDefinitivementService et viderCorbeilleService purgent et tracent trash.purged / trash.emptied', () => {
    const t1 = creerTache(contexte, d.scopeA, { title: 'T1', details: null, event_id: null, due_at: null });
    const t2 = creerTache(contexte, d.scopeA, { title: 'T2', details: null, event_id: null, due_at: null });
    const tActive = creerTache(contexte, d.scopeA, { title: 'Active', details: null, event_id: null, due_at: null });
    const tB = creerTache(contexte, d.scopeB, { title: 'Tache B', details: null, event_id: null, due_at: null });

    // Une tâche active ne peut pas être purgée définitivement.
    expect(capturerErreurHttp(() => supprimerDefinitivementService(d.scopeA, 'tache', tActive.id)).statut).toBe(404);

    supprimerTache(contexte, d.scopeA, t1.id);
    supprimerTache(contexte, d.scopeA, t2.id);
    supprimerTache(contexte, d.scopeB, tB.id);

    // Cloisonnement : B ne peut pas purger un élément de A.
    expect(capturerErreurHttp(() => supprimerDefinitivementService(d.scopeB, 'tache', t1.id)).statut).toBe(404);

    supprimerDefinitivementService(d.scopeA, 'tache', t1.id);
    expect(t.sql.prepare('SELECT count(*) FROM event_tasks WHERE id = ?').pluck().get(t1.id)).toBe(0);

    const purges = viderCorbeilleService(d.scopeA);
    expect(purges).toBe(1);
    expect(t.sql.prepare('SELECT count(*) FROM event_tasks WHERE id = ?').pluck().get(t2.id)).toBe(0);
    // La tâche active et la corbeille de B restent intactes.
    expect(lireTache(d.scopeA, tActive.id)).toBeDefined();
    expect(listerCorbeilleService(contexte, d.scopeB).taches).toHaveLength(1);

    const actions = listerJournalService(d.scopeA).map((e) => e.action);
    expect(actions).toContain('trash.purged');
    expect(actions).toContain('trash.emptied');
  });

  it('gère la corbeille des groupes (liste, restauration avec group.restored, purge définitive)', () => {
    const porteeAlice = creerPorteeUtilisateur(t.base, d.a.userId);
    const porteeCarole = creerPorteeUtilisateur(t.base, uCarole);

    supprimerGroupeService(contexte, d.scopeA);

    // Simple membre ne voit pas le groupe supprimé et ne peut ni le restaurer ni le purger.
    expect(listerGroupesSupprimesService(contexte, porteeCarole)).toEqual([]);
    expect(capturerErreurHttp(() => restaurerGroupeService(contexte, porteeCarole, d.a.groupId)).statut).toBe(404);
    expect(capturerErreurHttp(() => purgerGroupeDefinitivementService(porteeCarole, d.a.groupId)).statut).toBe(404);

    const supprimes = listerGroupesSupprimesService(contexte, porteeAlice);
    expect(supprimes).toHaveLength(1);
    expect(supprimes[0]?.group_id).toBe(d.a.groupId);
    expect(supprimes[0]?.jours_restants).toBe(30);

    instantCourant = new Date(instantCourant.getTime() + 2 * JOUR_MS);
    restaurerGroupeService(contexte, porteeAlice, d.a.groupId);
    expect(listerGroupesSupprimesService(contexte, porteeAlice)).toEqual([]);

    const scopeRestaure = creerScope(t.base, d.a.userId, d.a.groupId);
    const actions = listerJournalService(scopeRestaure).map((e) => e.action);
    expect(actions[0]).toBe('group.restored');
    expect(actions).toContain('group.deleted');

    // Suppression définitive d'un groupe en corbeille.
    supprimerGroupeService(contexte, scopeRestaure);
    purgerGroupeDefinitivementService(porteeAlice, d.a.groupId);
    expect(t.sql.prepare('SELECT count(*) FROM groups WHERE id = ?').pluck().get(d.a.groupId)).toBe(0);
  });

  it('journalise toutes les actions des services métier (groupes, invitations, événements, dépenses, sondages, albums)', async () => {
    // Préparer un utilisateur externe uDave pour tester invitations + arrivées + rôles + retrait + départ.
    const t0 = versInstant(instantCourant);
    t.sql
      .prepare(
        `INSERT INTO users (id, email, email_verified_at, password_hash, username, display_name, created_at, updated_at)
         VALUES ('u-dave', 'dave@exemple.test', ?, 'h', 'dave', 'Dave', ?, ?)`,
      )
      .run(t0, t0, t0);
    const porteeAlice = creerPorteeUtilisateur(t.base, d.a.userId);
    const authAlice: Authentification = { portee: porteeAlice, sessionId: 's-alice', createdAt: t0 };
    const authDave: Authentification = { portee: creerPorteeUtilisateur(t.base, 'u-dave'), sessionId: 's-dave', createdAt: t0 };

    modifierGroupe(contexte, d.scopeA, { name: 'Groupe A bis' });
    inviter(contexte, authAlice, d.scopeA, { username: 'dave', role: 'member', message: null });
    const invId = t.sql.prepare("SELECT id FROM invitations WHERE group_id = ? AND target_user_id = 'u-dave'").pluck().get(d.a.groupId) as string;
    accepter(contexte, authDave, invId);

    const mDave = t.sql.prepare("SELECT id FROM memberships WHERE group_id = ? AND user_id = 'u-dave'").pluck().get(d.a.groupId) as string;
    changerRole(contexte, d.scopeA, mDave, 'admin');
    const scopeDave = creerScope(t.base, 'u-dave', d.a.groupId);
    quitter(contexte, scopeDave);

    // Dave revient par QR code puis est retiré.
    const qr = obtenirQrInvitation(contexte, d.scopeA);
    accepterCodeQr(contexte, authDave, qr.code);
    retirerMembre(contexte, d.scopeA, mDave);

    // Événements + dépenses + clôture.
    const ev = creerEvenement(contexte, d.scopeA, champsEvenement('Sortie'));
    modifierEvenement(d.scopeA, ev.id, { title: 'Sortie modifiée' });
    annulerEvenement(d.scopeA, ev.id);

    const dep = creerDepenseService(contexte, d.scopeA, {
      event_id: ev.id,
      label: 'Billets',
      spent_on: '2026-10-01',
      payer_membership_id: d.a.membershipId,
      amount_minor: 2000,
      currency_code: 'EUR',
      split_mode: 'equal',
      note: null,
      shares: [{ membership_id: d.a.membershipId }, { membership_id: mCarole }],
    });
    modifierDepenseService(contexte, d.scopeA, dep.id, { label: 'Billets train' });
    const remb = creerRemboursementService(contexte, d.scopeA, {
      event_id: ev.id,
      from_membership_id: mCarole,
      to_membership_id: d.a.membershipId,
      amount_minor: 1000,
      currency_code: 'EUR',
      settled_on: '2026-10-01',
      method_note: null,
    });
    confirmerRemboursementService(contexte, d.scopeA, remb.id);
    const rembAnnulable = creerRemboursementService(contexte, d.scopeA, {
      event_id: ev.id,
      from_membership_id: mCarole,
      to_membership_id: d.a.membershipId,
      amount_minor: 500,
      currency_code: 'EUR',
      settled_on: '2026-10-01',
      method_note: null,
    });
    supprimerRemboursementService(contexte, d.scopeA, rembAnnulable.id);
    cloturerEvenementService(contexte, d.scopeA, ev.id);
    reouvrirEvenementService(contexte, d.scopeA, ev.id);
    supprimerDepenseService(contexte, d.scopeA, dep.id);

    // Sondage : création, conversion, annulation d'un autre sondage.
    const s1 = creerSondage(contexte, d.scopeA, {
      title: 'Sondage 1',
      description: null,
      closes_at: null,
      options: [{ all_day: true, starts_at: '2026-12-22', ends_at: null }],
    });
    convertirSondage(contexte, d.scopeA, s1.id, {});
    const s2 = creerSondage(contexte, d.scopeA, {
      title: 'Sondage 2',
      description: null,
      closes_at: null,
      options: [{ all_day: true, starts_at: '2026-12-23', ends_at: null }],
    });
    annulerSondage(contexte, d.scopeA, s2.id);

    // Albums Immich : création et suppression.
    const chiffree = chiffrerCleImmich('cle-immich-test', contexte.env.ATTROUPE_ENCRYPTION_KEY);
    enregistrerConfigImmich(d.scopeA, {
      base_url: 'https://photos.exemple.test/api',
      api_key_cipher: chiffree.cipher,
      api_key_nonce: chiffree.nonce,
      api_key_fingerprint: chiffree.fingerprint,
      immich_user_id: null,
      status: 'ok',
      last_checked_at: t0,
      last_error: null,
    });
    const albumCree = await creerAlbumGroupe(contexte, d.scopeA, { title: 'Album Immich' });
    supprimerAlbumGroupe(d.scopeA, albumCree.id);

    // Suppression événement (pas d'erreur organizer pour admin Alice).
    supprimerEvenementService(contexte, d.scopeA, ev.id);
    // Un simple membre non-auteur non-organisateur reçoit 403 sur supprimerEvenementService.
    const evAdmin = creerEvenement(contexte, d.scopeA, champsEvenement('Privé'));
    expect(capturerErreurHttp(() => supprimerEvenementService(contexte, scopeCarole, evAdmin.id)).statut).toBe(403);

    const actions = new Set(listerJournalService(d.scopeA, { limit: 200 }).map((e) => e.action));
    for (const attendu of [
      'group.updated',
      'member.invited',
      'member.joined',
      'member.role_changed',
      'member.left',
      'member.removed',
      'event.created',
      'event.updated',
      'event.cancelled',
      'event.deleted',
      'expense.created',
      'expense.updated',
      'expense.deleted',
      'settlement.created',
      'settlement.confirmed',
      'settlement.deleted',
      'closure.created',
      'closure.deleted',
      'poll.created',
      'poll.converted',
      'poll.deleted',
      'album.created',
      'album.deleted',
    ]) {
      expect(actions).toContain(attendu);
    }

    // Pagination de listerJournalService (limit + before).
    const page1 = listerJournalService(d.scopeA, { limit: 3 });
    expect(page1).toHaveLength(3);
    const dernierP1 = page1[2];
    if (dernierP1 === undefined) throw new Error('Pagination attendue.');
    const page2 = listerJournalService(d.scopeA, { limit: 3, before: `${dernierP1.created_at}|${dernierP1.id}` });
    expect(page2).toHaveLength(3);
    expect(page2.map((e) => e.id)).not.toContain(dernierP1.id);

    // Le groupe B n'a aucune fuite de journal depuis A.
    expect(listerJournalService(d.scopeB)).toEqual([]);
  });

  it('entretenir() dans taches.ts purge la corbeille et les groupes expirés (> 30 jours) et trace trash.purged', async () => {
    const tExpiree = creerTache(contexte, d.scopeA, { title: 'Vieille tâche', details: null, event_id: null, due_at: null });
    const tRecente = creerTache(contexte, d.scopeA, { title: 'Tâche récente', details: null, event_id: null, due_at: null });
    supprimerTache(contexte, d.scopeA, tExpiree.id);
    supprimerTache(contexte, d.scopeA, tRecente.id);

    const ilYa31Jours = versInstant(new Date(instantCourant.getTime() - 31 * JOUR_MS));
    const ilYa10Jours = versInstant(new Date(instantCourant.getTime() - 10 * JOUR_MS));
    t.sql.prepare('UPDATE event_tasks SET deleted_at = ? WHERE id = ?').run(ilYa31Jours, tExpiree.id);
    t.sql.prepare('UPDATE event_tasks SET deleted_at = ? WHERE id = ?').run(ilYa10Jours, tRecente.id);

    // Groupe B supprimé il y a 31 jours -> purgé ; groupe A reste actif.
    supprimerGroupeService(contexte, d.scopeB);
    t.sql.prepare('UPDATE groups SET deleted_at = ? WHERE id = ?').run(ilYa31Jours, d.b.groupId);

    const taches = demarrerTaches({
      base: t.base,
      transporteur: undefined,
      journal: JOURNAL_SILENCIEUX,
      baseUrl: 'https://attroupe.exemple.test',
      horloge: () => instantCourant,
      intervalleFileMs: 20,
    });
    try {
      for (let i = 0; i < 100; i++) {
        const resteExpiree = t.sql.prepare('SELECT count(*) FROM event_tasks WHERE id = ?').pluck().get(tExpiree.id) as number;
        const resteGroupeB = t.sql.prepare('SELECT count(*) FROM groups WHERE id = ?').pluck().get(d.b.groupId) as number;
        if (resteExpiree === 0 && resteGroupeB === 0) break;
        await new Promise((r) => setTimeout(r, 20));
      }
    } finally {
      await taches.arreter();
    }

    expect(t.sql.prepare('SELECT count(*) FROM event_tasks WHERE id = ?').pluck().get(tExpiree.id)).toBe(0);
    expect(t.sql.prepare('SELECT count(*) FROM event_tasks WHERE id = ?').pluck().get(tRecente.id)).toBe(1);
    expect(t.sql.prepare('SELECT count(*) FROM groups WHERE id = ?').pluck().get(d.b.groupId)).toBe(0);

    const derniereEntree = listerJournalService(d.scopeA)[0];
    expect(derniereEntree).toMatchObject({
      actor_membership_id: null,
      actor_display_name: null,
      action: 'trash.purged',
      resource_type: 'group',
      resource_id: null,
    });
  });
});
