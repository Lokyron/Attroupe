import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  listerAlbumsSupprimes,
  listerArticlesSupprimes,
  listerCorbeilleGroupe,
  listerDepensesSupprimees,
  listerEvenementsSupprimes,
  listerListesSupprimees,
  listerRemboursementsSupprimes,
  listerSondagesSupprimes,
  listerTachesSupprimees,
  purgerCorbeilleGroupe,
  restaurerAlbum,
  restaurerArticle,
  restaurerDepense,
  restaurerEvenement,
  restaurerListe,
  restaurerRemboursement,
  restaurerSondage,
  restaurerTache,
  supprimerAlbumDefinitivement,
  supprimerArticleDefinitivement,
  supprimerDepenseDefinitivement,
  supprimerEvenementDefinitivement,
  supprimerListeDefinitivement,
  supprimerRemboursementDefinitivement,
  supprimerSondageDefinitivement,
  supprimerTacheDefinitivement,
} from '../../server/db/queries/corbeille.js';
import { creerPorteeUtilisateur } from '../../server/db/portee-utilisateur.js';
import { creerDepense, creerRemboursement, creerCloture, lireDepense } from '../../server/db/queries/depenses.js';
import { ajouterOrganisateur, creerEvenement, lireEvenement, repondre } from '../../server/db/queries/evenements.js';
import { creerMessage } from '../../server/db/queries/fils.js';
import { supprimerGroupe } from '../../server/db/queries/groupes.js';
import { creerAlbum, enregistrerAssetAjoute, enregistrerConfigImmich, lireAlbum } from '../../server/db/queries/immich.js';
import { enregistrerActionGroupe, enregistrerActionSysteme, listerJournalGroupe } from '../../server/db/queries/journal.js';
import { articlesDe, creerArticle, creerListe, lireListe, supprimerArticle, supprimerListe } from '../../server/db/queries/listes.js';
import { convertirSondage, creerSondage, lireSondage, optionsDe, voterOption } from '../../server/db/queries/sondages.js';
import { creerTache, lireTache } from '../../server/db/queries/taches.js';
import {
  mesGroupes,
  mesGroupesSupprimes,
  purgerGroupeDefinitivement,
  purgerGroupesExpires,
  restaurerGroupe,
} from '../../server/db/queries/transverse.js';
import { creerScope, ErreurScope } from '../../server/db/scope.js';
import { baseTemporaire, deuxGroupes, type BaseTemporaire, type DeuxGroupes } from '../fixtures/base.js';

const T0 = '2026-10-01T10:00:00Z';

describe('couche base : journal d’activité du groupe', () => {
  let t: BaseTemporaire;
  let d: DeuxGroupes;

  beforeEach(() => {
    t = baseTemporaire();
    d = deuxGroupes(t.base);
  });

  afterEach(() => t.nettoyer());

  it('enregistre actions de membre et système, les liste avec display_name et cloisonne par groupe', () => {
    enregistrerActionGroupe(d.scopeA, {
      action: 'event.created',
      resourceType: 'event',
      resourceId: d.a.eventId,
      summary: 'Soirée A créée',
      createdAt: '2026-12-01T10:00:00Z',
    });
    enregistrerActionSysteme(t.base, d.a.groupId, {
      action: 'trash.purged',
      resourceType: 'group',
      resourceId: null,
      summary: 'Purge automatique',
      createdAt: '2026-12-01T10:05:00Z',
    });
    enregistrerActionGroupe(d.scopeB, {
      action: 'event.created',
      resourceType: 'event',
      resourceId: d.b.eventId,
      summary: 'Secret B',
      createdAt: '2026-12-01T10:10:00Z',
    });

    const journalA = listerJournalGroupe(d.scopeA);
    expect(journalA).toHaveLength(2);
    expect(journalA[0]).toMatchObject({
      actor_membership_id: null,
      actor_display_name: null,
      action: 'trash.purged',
      resource_type: 'group',
      resource_id: null,
      summary: 'Purge automatique',
      created_at: '2026-12-01T10:05:00Z',
    });
    expect(journalA[1]).toMatchObject({
      actor_membership_id: d.a.membershipId,
      actor_display_name: 'Membre A',
      action: 'event.created',
      resource_type: 'event',
      resource_id: d.a.eventId,
      summary: 'Soirée A créée',
      created_at: '2026-12-01T10:00:00Z',
    });
    expect(JSON.stringify(journalA)).not.toContain('Secret B');
  });

  it('pagine par curseur (created_at DESC, id DESC) même avec des horodatages identiques', () => {
    for (let i = 1; i <= 5; i++) {
      enregistrerActionGroupe(d.scopeA, {
        action: 'item.added',
        resourceType: 'shopping_item',
        resourceId: `art-${i}`,
        summary: `Entrée ${i}`,
        createdAt: i <= 3 ? '2026-12-01T10:00:00Z' : '2026-12-01T10:01:00Z',
      });
    }

    const complet = listerJournalGroupe(d.scopeA, { limit: 10 });
    expect(complet.map((e) => e.summary)).toEqual([
      'Entrée 5',
      'Entrée 4',
      'Entrée 3',
      'Entrée 2',
      'Entrée 1',
    ]);

    const p1 = listerJournalGroupe(d.scopeA, { limit: 2 });
    expect(p1.map((e) => e.summary)).toEqual(['Entrée 5', 'Entrée 4']);

    const p2 = listerJournalGroupe(d.scopeA, { limit: 2, before: p1[1]?.id });
    expect(p2.map((e) => e.summary)).toEqual(['Entrée 3', 'Entrée 2']);

    const p3 = listerJournalGroupe(d.scopeA, { limit: 2, before: `${p2[1]?.created_at ?? ''}|${p2[1]?.id ?? ''}` });
    expect(p3.map((e) => e.summary)).toEqual(['Entrée 1']);

    const avantInstant = listerJournalGroupe(d.scopeA, { before: '2026-12-01T10:01:00Z' });
    expect(avantInstant.map((e) => e.summary)).toEqual(['Entrée 3', 'Entrée 2', 'Entrée 1']);
  });

  it('refuse un acteur forgé d’un autre groupe (scope et clé étrangère composite)', () => {
    expect(() =>
      d.scopeA.inserer('group_audit_logs', {
        actor_membership_id: d.b.membershipId,
        action: 'hack',
        resource_type: 'event',
        summary: 'Pirate',
      }),
    ).toThrow(ErreurScope);

    expect(() =>
      t.sql
        .prepare(
          `INSERT INTO group_audit_logs (id, group_id, actor_membership_id, action, resource_type, summary, created_at)
           VALUES ('log-x', ?, ?, 'hack', 'event', 'Pirate', ?)`,
        )
        .run(d.a.groupId, d.b.membershipId, T0),
    ).toThrow(/FOREIGN KEY/);
  });
});

describe('couche base : corbeille des ressources de groupe', () => {
  let t: BaseTemporaire;
  let d: DeuxGroupes;

  beforeEach(() => {
    t = baseTemporaire();
    d = deuxGroupes(t.base);
  });

  afterEach(() => t.nettoyer());

  it('liste, restaure et supprime définitivement chaque type de ressource avec cloisonnement strict', () => {
    const tacheId = creerTache(d.scopeA, { title: 'Tâche A', details: null, event_id: d.a.eventId, due_at: null });
    const reglementId = creerRemboursement(d.scopeA, {
      event_id: d.a.eventId,
      from_membership_id: d.a.membershipId,
      to_membership_id: d.a.membershipId === 'mA' ? (() => {
        t.sql.prepare("INSERT INTO users (id, email, username, display_name, created_at, updated_at) VALUES ('uA2', 'a2@exemple.test', 'user_a2', 'A2', ?, ?)").run(T0, T0);
        t.sql.prepare("INSERT INTO memberships (id, group_id, user_id, role, joined_at, created_at, updated_at) VALUES ('mA2', ?, 'uA2', 'member', ?, ?, ?)").run(d.a.groupId, T0, T0, T0);
        return 'mA2';
      })() : 'mA2',
      amount_minor: 500,
      currency_code: 'EUR',
      target_currency_code: 'EUR',
      rate_ppm: 1_000_000,
      amount_target_minor: 500,
      settled_on: '2026-12-01',
      method_note: null,
    });
    const sondageId = creerSondage(d.scopeA, {
      title: 'Sondage A',
      description: null,
      closes_at: null,
      options: [{ all_day: true, starts_at: '2026-12-20', ends_at: null }],
    });
    const album = creerAlbum(d.scopeA, { title: 'Photos A', event_id: null, immich_album_id: 'imm-a' });
    enregistrerAssetAjoute(d.scopeA, album.id, {
      immich_asset_id: 'asset-a1',
      kind: 'image',
      taken_at: null,
      width: 100,
      height: 100,
      duration_ms: null,
    });
    const depenseId = creerDepense(
      d.scopeA,
      {
        event_id: d.a.eventId,
        label: 'Resto A',
        spent_on: '2026-12-01',
        payer_membership_id: d.a.membershipId,
        amount_minor: 1000,
        currency_code: 'EUR',
        target_currency_code: 'EUR',
        rate_ppm: 1_000_000,
        rate_source: 'identity',
        rate_fetched_at: null,
        amount_target_minor: 1000,
        split_mode: 'equal',
        note: null,
      },
      [{ membership_id: d.a.membershipId, weight: 1, share_minor: 1000, share_target_minor: 1000 }],
    );

    d.scopeA.supprimerDoux('event_tasks', tacheId);
    d.scopeA.supprimerDoux('settlements', reglementId);
    d.scopeA.supprimerDoux('date_polls', sondageId);
    d.scopeA.supprimerDoux('albums', album.id);
    d.scopeA.supprimerDoux('expenses', depenseId);
    d.scopeA.supprimerDoux('shopping_items', d.a.itemId);

    // B ne voit rien dans sa corbeille et ne peut ni restaurer ni purger les éléments de A.
    expect(listerCorbeilleGroupe(d.scopeB)).toEqual({
      evenements: [],
      listes: [],
      articles: [],
      taches: [],
      depenses: [],
      remboursements: [],
      sondages: [],
      albums: [],
    });
    expect(restaurerTache(d.scopeB, tacheId)).toBe(false);
    expect(restaurerRemboursement(d.scopeB, reglementId)).toBe(false);
    expect(restaurerSondage(d.scopeB, sondageId)).toBe(false);
    expect(restaurerAlbum(d.scopeB, album.id)).toBe(false);
    expect(restaurerDepense(d.scopeB, depenseId)).toBe(false);
    expect(restaurerArticle(d.scopeB, d.a.itemId)).toBe(false);
    expect(supprimerTacheDefinitivement(d.scopeB, tacheId)).toBe(false);
    expect(supprimerRemboursementDefinitivement(d.scopeB, reglementId)).toBe(false);
    expect(supprimerSondageDefinitivement(d.scopeB, sondageId)).toBe(false);
    expect(supprimerAlbumDefinitivement(d.scopeB, album.id)).toBe(false);
    expect(supprimerDepenseDefinitivement(d.scopeB, depenseId)).toBe(false);
    expect(supprimerArticleDefinitivement(d.scopeB, d.a.itemId)).toBe(false);

    // A voit ses éléments supprimés.
    expect(listerTachesSupprimees(d.scopeA).map((x) => x.id)).toEqual([tacheId]);
    expect(listerRemboursementsSupprimes(d.scopeA).map((x) => x.id)).toEqual([reglementId]);
    expect(listerSondagesSupprimes(d.scopeA).map((x) => x.id)).toEqual([sondageId]);
    expect(listerAlbumsSupprimes(d.scopeA).map((x) => x.id)).toEqual([album.id]);
    expect(listerDepensesSupprimees(d.scopeA).map((x) => x.id)).toEqual([depenseId]);
    expect(listerArticlesSupprimes(d.scopeA).map((x) => x.id)).toEqual([d.a.itemId]);

    // Restauration dans A.
    expect(restaurerTache(d.scopeA, tacheId)).toBe(true);
    expect(lireTache(d.scopeA, tacheId)).toBeDefined();
    expect(restaurerRemboursement(d.scopeA, reglementId)).toBe(true);
    expect(restaurerSondage(d.scopeA, sondageId)).toBe(true);
    expect(lireSondage(d.scopeA, sondageId)).toBeDefined();
    expect(restaurerAlbum(d.scopeA, album.id)).toBe(true);
    expect(lireAlbum(d.scopeA, album.id)).toBeDefined();
    expect(restaurerDepense(d.scopeA, depenseId)).toBe(true);
    expect(lireDepense(d.scopeA, depenseId)).toBeDefined();
    expect(restaurerArticle(d.scopeA, d.a.itemId)).toBe(true);

    // Une ressource active ne se supprime jamais définitivement directement.
    expect(supprimerDepenseDefinitivement(d.scopeA, depenseId)).toBe(false);
    expect(lireDepense(d.scopeA, depenseId)?.shares).toHaveLength(1);

    // Suppression définitive après passage en corbeille (avec ses enfants).
    const optionId = optionsDe(d.scopeA, sondageId)[0]?.id ?? '';
    voterOption(d.scopeA, optionId, 'yes');
    d.scopeA.supprimerDoux('event_tasks', tacheId);
    d.scopeA.supprimerDoux('settlements', reglementId);
    d.scopeA.supprimerDoux('date_polls', sondageId);
    d.scopeA.supprimerDoux('albums', album.id);
    d.scopeA.supprimerDoux('expenses', depenseId);
    d.scopeA.supprimerDoux('shopping_items', d.a.itemId);

    expect(supprimerTacheDefinitivement(d.scopeA, tacheId)).toBe(true);
    expect(supprimerRemboursementDefinitivement(d.scopeA, reglementId)).toBe(true);
    expect(supprimerSondageDefinitivement(d.scopeA, sondageId)).toBe(true);
    expect(supprimerAlbumDefinitivement(d.scopeA, album.id)).toBe(true);
    expect(supprimerDepenseDefinitivement(d.scopeA, depenseId)).toBe(true);
    expect(supprimerArticleDefinitivement(d.scopeA, d.a.itemId)).toBe(true);

    expect(t.sql.prepare('SELECT count(*) FROM expense_shares WHERE expense_id = ?').pluck().get(depenseId)).toBe(0);
    expect(t.sql.prepare('SELECT count(*) FROM date_poll_votes WHERE date_poll_option_id = ?').pluck().get(optionId)).toBe(0);
    expect(t.sql.prepare('SELECT count(*) FROM date_poll_options WHERE date_poll_id = ?').pluck().get(sondageId)).toBe(0);
    expect(t.sql.prepare('SELECT count(*) FROM album_assets WHERE album_id = ?').pluck().get(album.id)).toBe(0);
  });

  it('supprimerListe pose un seul deleted_at et restaurerListe ne restaure que les articles supprimés avec la liste', () => {
    const listeId = creerListe(d.scopeA, { title: 'Weekend', event_id: null });
    const artAncien = creerArticle(d.scopeA, listeId, { label: 'Ancien', quantity: null }) ?? '';
    const artAvecListe = creerArticle(d.scopeA, listeId, { label: 'Avec liste', quantity: null }) ?? '';

    expect(supprimerArticle(d.scopeA, artAncien)).toBe(true);
    // Décaler le deleted_at de l'article individuel pour simuler un intervalle de temps réel.
    t.sql.prepare("UPDATE shopping_items SET deleted_at = '2026-11-01T10:00:00Z' WHERE id = ?").run(artAncien);

    expect(supprimerListe(d.scopeA, listeId)).toBe(true);
    expect(lireListe(d.scopeA, listeId)).toBeUndefined();
    expect(listerListesSupprimees(d.scopeA).map((l) => l.id)).toEqual([listeId]);

    // Impossible de restaurer un article tant que sa liste parente est dans la corbeille.
    expect(restaurerArticle(d.scopeA, artAvecListe)).toBe(false);

    const tsListe = t.sql.prepare('SELECT deleted_at FROM shopping_lists WHERE id = ?').pluck().get(listeId);
    const tsArtAvecListe = t.sql.prepare('SELECT deleted_at FROM shopping_items WHERE id = ?').pluck().get(artAvecListe);
    expect(tsArtAvecListe).toBe(tsListe);

    // La restauration de la liste restaure artAvecListe, mais laisse artAncien à la corbeille.
    expect(restaurerListe(d.scopeA, listeId)).toBe(true);
    expect(lireListe(d.scopeA, listeId)).toBeDefined();
    expect(articlesDe(d.scopeA, listeId).map((a) => a.id)).toEqual([artAvecListe]);
    expect(listerArticlesSupprimes(d.scopeA).map((a) => a.id)).toContain(artAncien);

    // Suppression définitive de la liste : emporte aussi artAncien resté dedans.
    expect(supprimerListe(d.scopeA, listeId)).toBe(true);
    expect(supprimerListeDefinitivement(d.scopeA, listeId)).toBe(true);
    expect(t.sql.prepare('SELECT count(*) FROM shopping_items WHERE shopping_list_id = ?').pluck().get(listeId)).toBe(0);
  });

  it('supprimerEvenementDefinitivement gère toutes les clés étrangères composites et circulaires sans erreur', () => {
    const sondageId = creerSondage(d.scopeA, {
      title: 'Sondage converti',
      description: null,
      closes_at: null,
      options: [{ all_day: false, starts_at: '2026-12-24T19:00:00Z', ends_at: '2026-12-24T22:00:00Z' }],
    });
    const option = optionsDe(d.scopeA, sondageId)[0];
    const sondage = lireSondage(d.scopeA, sondageId);
    if (option === undefined || sondage === undefined) throw new Error('Option ou sondage manquant.');
    const conv = convertirSondage(d.scopeA, sondage, option, {});
    if (conv.etat !== 'converti') throw new Error('Conversion attendue.');
    const evId = conv.evenementId;

    // Peupler toutes les tables rattachées à l'événement.
    t.sql.prepare("INSERT INTO users (id, email, username, display_name, created_at, updated_at) VALUES ('uA2', 'a2@exemple.test', 'user_a2', 'A2', ?, ?)").run(T0, T0);
    t.sql.prepare("INSERT INTO memberships (id, group_id, user_id, role, joined_at, created_at, updated_at) VALUES ('mA2', ?, 'uA2', 'member', ?, ?, ?)").run(d.a.groupId, T0, T0, T0);
    ajouterOrganisateur(d.scopeA, evId, 'mA2', T0);
    repondre(d.scopeA, evId, { status: 'yes', guests_count: 1, comment: 'Chouette' }, T0);
    const filId = t.sql.prepare('SELECT id FROM threads WHERE event_id = ?').pluck().get(evId) as string;
    const msg1 = creerMessage(d.scopeA, filId, 'Premier', T0);
    t.sql
      .prepare('INSERT INTO messages (id, thread_id, group_id, author_membership_id, body, reply_to_message_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run('msg-reply', filId, d.a.groupId, d.a.membershipId, 'Réponse', msg1.id, T0);
    creerCloture(d.scopeA, { event_id: evId, currency_code: 'EUR', snapshot_json: '{}', total_minor: 0, closed_at: T0 });
    const listeLiee = creerListe(d.scopeA, { title: 'Liste liée', event_id: evId });
    const tacheLiee = creerTache(d.scopeA, { title: 'Tâche liée', details: null, event_id: evId, due_at: null });
    const depenseLiee = creerDepense(
      d.scopeA,
      {
        event_id: evId,
        label: 'Dépense liée',
        spent_on: '2026-12-24',
        payer_membership_id: d.a.membershipId,
        amount_minor: 500,
        currency_code: 'EUR',
        target_currency_code: 'EUR',
        rate_ppm: 1_000_000,
        rate_source: 'identity',
        rate_fetched_at: null,
        amount_target_minor: 500,
        split_mode: 'equal',
        note: null,
      },
      [{ membership_id: d.a.membershipId, weight: 1, share_minor: 500, share_target_minor: 500 }],
    );
    const albumLie = creerAlbum(d.scopeA, { title: 'Album lié', event_id: evId, immich_album_id: 'imm-ev' });

    // Un événement actif ne se supprime pas définitivement et garde ses dépendances.
    expect(supprimerEvenementDefinitivement(d.scopeA, evId)).toBe(false);
    expect(lireEvenement(d.scopeA, evId)).toBeDefined();

    // Passage en corbeille puis restauration puis re-suppression définitive.
    expect(d.scopeA.supprimerDoux('events', evId)).toBe(true);
    expect(listerEvenementsSupprimes(d.scopeA).map((e) => e.id)).toEqual([evId]);
    expect(restaurerEvenement(d.scopeA, evId)).toBe(true);
    expect(lireEvenement(d.scopeA, evId)).toBeDefined();

    expect(d.scopeA.supprimerDoux('events', evId)).toBe(true);
    expect(supprimerEvenementDefinitivement(d.scopeA, evId)).toBe(true);

    // L'événement et ses dépendants stricts sont effacés ; les ressources autonomes restent avec event_id = NULL.
    expect(t.sql.prepare('SELECT count(*) FROM events WHERE id = ?').pluck().get(evId)).toBe(0);
    expect(t.sql.prepare('SELECT count(*) FROM threads WHERE id = ?').pluck().get(filId)).toBe(0);
    expect(t.sql.prepare('SELECT count(*) FROM event_organizers WHERE event_id = ?').pluck().get(evId)).toBe(0);
    expect(t.sql.prepare('SELECT count(*) FROM event_attendances WHERE event_id = ?').pluck().get(evId)).toBe(0);
    expect(t.sql.prepare('SELECT count(*) FROM expense_closures WHERE event_id = ?').pluck().get(evId)).toBe(0);
    expect(lireListe(d.scopeA, listeLiee)?.event_id).toBeNull();
    expect(lireTache(d.scopeA, tacheLiee)?.event_id).toBeNull();
    expect(lireDepense(d.scopeA, depenseLiee)?.event_id).toBeNull();
    expect(lireAlbum(d.scopeA, albumLie.id)?.event_id).toBeNull();
    expect(lireSondage(d.scopeA, sondageId)?.resulting_event_id).toBeNull();
  });

  it('restaurerAlbum refuse la restauration si un autre album actif occupe déjà le même événement', () => {
    const a1 = creerAlbum(d.scopeA, { title: 'Album 1', event_id: d.a.eventId, immich_album_id: 'imm-1' });
    expect(d.scopeA.supprimerDoux('albums', a1.id)).toBe(true);
    const a2 = creerAlbum(d.scopeA, { title: 'Album 2', event_id: d.a.eventId, immich_album_id: 'imm-2' });
    expect(restaurerAlbum(d.scopeA, a1.id)).toBe(false);
    expect(lireAlbum(d.scopeA, a2.id)).toBeDefined();
    expect(d.scopeA.supprimerDoux('albums', a2.id)).toBe(true);
    expect(restaurerAlbum(d.scopeA, a1.id)).toBe(true);
  });

  it('purgerCorbeilleGroupe ne supprime que les éléments expirés avant le seuil', () => {
    const evExpire = creerEvenement(d.scopeA, {
      title: 'Ancien événement',
      description: null,
      location_name: null,
      location_address: null,
      location_lat: null,
      location_lon: null,
      all_day: false,
      starts_at: '2026-12-01T20:00:00Z',
      ends_at: null,
      time_zone: 'Europe/Paris',
      arrival_note: null,
      host_membership_id: null,
      currency_code: null,
      capacity: null,
    }).id;
    const tacheRecente = creerTache(d.scopeA, { title: 'Récente', details: null, event_id: null, due_at: null });
    const tacheExpireeB = creerTache(d.scopeB, { title: 'Expirée B', details: null, event_id: null, due_at: null });

    d.scopeA.supprimerDoux('events', evExpire);
    d.scopeA.supprimerDoux('event_tasks', tacheRecente);
    d.scopeB.supprimerDoux('event_tasks', tacheExpireeB);

    t.sql.prepare("UPDATE events SET deleted_at = '2026-10-01T00:00:00Z' WHERE id = ?").run(evExpire);
    t.sql.prepare("UPDATE event_tasks SET deleted_at = '2026-11-25T00:00:00Z' WHERE id = ?").run(tacheRecente);
    t.sql.prepare("UPDATE event_tasks SET deleted_at = '2026-10-05T00:00:00Z' WHERE id = ?").run(tacheExpireeB);

    const groupesPurges: Array<readonly [string, number]> = [];
    const total = purgerCorbeilleGroupe(t.base, '2026-11-01T00:00:00Z', (g, n) => groupesPurges.push([g, n]));

    expect(total).toBe(2);
    expect(groupesPurges).toEqual([
      [d.a.groupId, 1],
      [d.b.groupId, 1],
    ]);
    expect(t.sql.prepare('SELECT count(*) FROM events WHERE id = ?').pluck().get(evExpire)).toBe(0);
    expect(t.sql.prepare('SELECT count(*) FROM event_tasks WHERE id = ?').pluck().get(tacheRecente)).toBe(1);
    expect(t.sql.prepare('SELECT count(*) FROM event_tasks WHERE id = ?').pluck().get(tacheExpireeB)).toBe(0);
    // Les lignes actives restent intactes.
    expect(lireEvenement(d.scopeA, d.a.eventId)).toBeDefined();
  });
});

describe('couche base : corbeille et purge définitive de groupe (transverse.ts)', () => {
  let t: BaseTemporaire;
  let d: DeuxGroupes;

  beforeEach(() => {
    t = baseTemporaire();
    d = deuxGroupes(t.base);
  });

  afterEach(() => t.nettoyer());

  it('mesGroupesSupprimes et restaurerGroupe exigent une appartenance admin active', () => {
    // Ajouter un simple membre dans A (Carole) et un ancien admin retiré.
    t.sql.prepare("INSERT INTO users (id, email, username, display_name, created_at, updated_at) VALUES ('uCarole', 'c@exemple.test', 'carole', 'Carole', ?, ?)").run(T0, T0);
    t.sql.prepare("INSERT INTO memberships (id, group_id, user_id, role, status, joined_at, created_at, updated_at) VALUES ('mCarole', ?, 'uCarole', 'member', 'active', ?, ?, ?)").run(d.a.groupId, T0, T0, T0);
    t.sql.prepare("INSERT INTO users (id, email, username, display_name, created_at, updated_at) VALUES ('uEx', 'ex@exemple.test', 'exadmin', 'Ex', ?, ?)").run(T0, T0);
    t.sql.prepare("INSERT INTO memberships (id, group_id, user_id, role, status, joined_at, ended_at, created_at, updated_at) VALUES ('mEx', ?, 'uEx', 'admin', 'removed', ?, ?, ?, ?)").run(d.a.groupId, T0, T0, T0, T0);

    const porteeAlice = creerPorteeUtilisateur(t.base, d.a.userId);
    const porteeCarole = creerPorteeUtilisateur(t.base, 'uCarole');
    const porteeEx = creerPorteeUtilisateur(t.base, 'uEx');
    const porteeBob = creerPorteeUtilisateur(t.base, d.b.userId);

    // Tant que A est actif, il n'apparaît pas dans mesGroupesSupprimes.
    expect(mesGroupesSupprimes(porteeAlice)).toEqual([]);
    expect(restaurerGroupe(porteeAlice, d.a.groupId, '2026-11-01T12:00:00Z')).toBe(false);

    expect(supprimerGroupe(d.scopeA, '2026-11-01T10:00:00Z')).toBe(true);
    expect(mesGroupes(porteeAlice)).toEqual([]);

    expect(mesGroupesSupprimes(porteeAlice)).toHaveLength(1);
    expect(mesGroupesSupprimes(porteeAlice)[0]?.group_id).toBe(d.a.groupId);
    expect(mesGroupesSupprimes(porteeCarole)).toEqual([]);
    expect(mesGroupesSupprimes(porteeEx)).toEqual([]);
    expect(mesGroupesSupprimes(porteeBob)).toEqual([]);

    // Non-admin, ancien admin ou étranger ne peuvent pas restaurer.
    expect(restaurerGroupe(porteeCarole, d.a.groupId, '2026-11-01T12:00:00Z')).toBe(false);
    expect(restaurerGroupe(porteeEx, d.a.groupId, '2026-11-01T12:00:00Z')).toBe(false);
    expect(restaurerGroupe(porteeBob, d.a.groupId, '2026-11-01T12:00:00Z')).toBe(false);

    // L'administrateur actif restaure le groupe.
    expect(restaurerGroupe(porteeAlice, d.a.groupId, '2026-11-01T12:00:00Z')).toBe(true);
    expect(mesGroupes(porteeAlice).map((g) => g.group_id)).toEqual([d.a.groupId]);
    expect(mesGroupesSupprimes(porteeAlice)).toEqual([]);
  });

  it('purgerGroupeDefinitivement supprime un groupe supprimé et toutes ses tables dépendantes sans toucher au reste', () => {
    const porteeAlice = creerPorteeUtilisateur(t.base, d.a.userId);
    const porteeBob = creerPorteeUtilisateur(t.base, d.b.userId);

    // Peupler toutes les dépendances sur A : sondage converti (FK circulaire), messages avec réponse, album Immich + config,
    // QR invite, invitation, partage d'agenda perso, dépense + part, journal, flux iCal, notification, préférence, outbox.
    const sondageId = creerSondage(d.scopeA, {
      title: 'Sondage A',
      description: null,
      closes_at: null,
      options: [{ all_day: false, starts_at: '2026-12-20T18:00:00Z', ends_at: null }],
    });
    const option = optionsDe(d.scopeA, sondageId)[0];
    const sondage = lireSondage(d.scopeA, sondageId);
    if (option === undefined || sondage === undefined) throw new Error('Option ou sondage manquant.');
    voterOption(d.scopeA, option.id, 'yes');
    convertirSondage(d.scopeA, sondage, option, {});
    enregistrerConfigImmich(d.scopeA, {
      base_url: 'https://immich.exemple',
      api_key_cipher: Buffer.from([1, 2, 3]),
      api_key_nonce: Buffer.from([4, 5]),
      api_key_fingerprint: 'fp',
      immich_user_id: null,
      status: 'ok',
      last_checked_at: T0,
      last_error: null,
    });
    const album = creerAlbum(d.scopeA, { title: 'Album', event_id: d.a.eventId, immich_album_id: 'alb-1' });
    enregistrerAssetAjoute(d.scopeA, album.id, {
      immich_asset_id: 'ast-1',
      kind: 'image',
      taken_at: null,
      width: 10,
      height: 10,
      duration_ms: null,
    });
    d.scopeA.inserer('expense_shares', {
      expense_id: d.a.expenseId,
      membership_id: d.a.membershipId,
      weight: 1,
      share_minor: 1000,
      share_target_minor: 1000,
    });
    t.sql
      .prepare("INSERT INTO messages (id, thread_id, group_id, author_membership_id, body, reply_to_message_id, created_at) VALUES ('msg-r', ?, ?, ?, 'Rép', ?, ?)")
      .run(d.a.threadId, d.a.groupId, d.a.membershipId, d.a.messageId, T0);
    d.scopeA.inserer('group_qr_invites', {
      token_hash: 'qr-hash-a',
      token_encrypted: 'qr-enc-a',
      role: 'member',
      status: 'active',
      expires_at: '2027-01-01T00:00:00Z',
    });
    enregistrerActionGroupe(d.scopeA, { action: 'group.test', resourceType: 'group', summary: 'Test' });
    porteeAlice.inserer('calendar_feed_tokens', { group_id: d.a.groupId, token_hash: 'feed-a' });
    porteeAlice.inserer('calendar_feed_tokens', { group_id: null, token_hash: 'feed-global' });
    porteeAlice.inserer('notification_preferences', { group_id: '*', channel_email: 1, digest: 'instant', muted_kinds: '[]' });
    porteeAlice.inserer('notification_preferences', { group_id: d.a.groupId, channel_email: 0, digest: 'off', muted_kinds: '[]' });
    t.sql
      .prepare("INSERT INTO notifications (id, user_id, group_id, kind, payload_json, created_at) VALUES ('n-a', ?, ?, 'event_created', '{}', ?)")
      .run(d.a.userId, d.a.groupId, T0);
    t.sql
      .prepare("INSERT INTO email_outbox (id, to_email, template_key, payload_json, group_id, next_attempt_at, created_at) VALUES ('em-a', 'a@exemple.test', 'k', '{}', ?, ?, ?)")
      .run(d.a.groupId, T0, T0);

    // Un groupe encore actif ne doit jamais être purgé.
    expect(purgerGroupeDefinitivement(porteeAlice, d.a.groupId)).toBe(false);
    expect(t.sql.prepare('SELECT count(*) FROM events WHERE group_id = ?').pluck().get(d.a.groupId)).toBe(2);

    // Passage en corbeille puis purge refusée à Bob, acceptée pour Alice.
    expect(supprimerGroupe(d.scopeA, '2026-11-01T10:00:00Z')).toBe(true);
    expect(purgerGroupeDefinitivement(porteeBob, d.a.groupId)).toBe(false);
    expect(purgerGroupeDefinitivement(porteeAlice, d.a.groupId)).toBe(true);

    expect(t.sql.prepare('SELECT count(*) FROM groups WHERE id = ?').pluck().get(d.a.groupId)).toBe(0);
    expect(t.sql.prepare('SELECT count(*) FROM memberships WHERE group_id = ?').pluck().get(d.a.groupId)).toBe(0);
    expect(t.sql.prepare('SELECT count(*) FROM group_audit_logs WHERE group_id = ?').pluck().get(d.a.groupId)).toBe(0);
    expect(t.sql.prepare("SELECT count(*) FROM calendar_feed_tokens WHERE token_hash = 'feed-global'").pluck().get()).toBe(1);
    expect(t.sql.prepare("SELECT count(*) FROM notification_preferences WHERE group_id = '*'").pluck().get()).toBe(1);
    expect(t.sql.prepare('SELECT count(*) FROM notification_preferences WHERE group_id = ?').pluck().get(d.a.groupId)).toBe(0);

    // Le groupe B reste complètement intact.
    expect(mesGroupes(porteeBob).map((g) => g.group_id)).toEqual([d.b.groupId]);
    expect(creerScope(t.base, d.b.userId, d.b.groupId).tous('events')).toHaveLength(1);
  });

  it('purgerGroupesExpires supprime uniquement les groupes dont deleted_at < avant', () => {
    expect(supprimerGroupe(d.scopeA, '2026-10-01T00:00:00Z')).toBe(true);
    expect(supprimerGroupe(d.scopeB, '2026-11-20T00:00:00Z')).toBe(true);

    const purges = purgerGroupesExpires(t.base, '2026-11-01T00:00:00Z');
    expect(purges).toBe(1);
    expect(t.sql.prepare('SELECT count(*) FROM groups WHERE id = ?').pluck().get(d.a.groupId)).toBe(0);
    expect(t.sql.prepare('SELECT count(*) FROM groups WHERE id = ?').pluck().get(d.b.groupId)).toBe(1);
  });
});
