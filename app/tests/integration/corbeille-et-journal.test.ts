import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JOUR_MS } from '../../server/domain/instant.js';
import type { Decor } from '../fixtures/comptes.js';
import { decor, groupe, personne, type GroupeAmorce, type Personne } from '../fixtures/groupes.js';

// Intégration HTTP de la corbeille (groupe et groupes supprimés) et du journal d'activité par groupe.
describe('corbeille et journal d’activité (intégration HTTP)', () => {
  let d: Decor;
  let alice: Personne; // administratrice de A
  let bob: Personne; // membre simple de A
  let carole: Personne; // membre simple de A
  let erik: Personne; // administrateur de B (étranger à A)
  let gA: GroupeAmorce;
  let gB: GroupeAmorce;

  beforeEach(async () => {
    d = decor();
    alice = await personne(d, 'alice_cj');
    bob = await personne(d, 'bob_cj');
    carole = await personne(d, 'carole_cj');
    erik = await personne(d, 'erik_cj');
    gA = await groupe(d, 'Groupe A', [
      { personne: alice, role: 'admin' },
      { personne: bob, role: 'member' },
      { personne: carole, role: 'member' },
    ]);
    gB = await groupe(d, 'Groupe B secret', [{ personne: erik, role: 'admin' }]);
  });

  afterEach(() => d.nettoyer());

  it('distingue annulation d’événement et envoi en corbeille puis restauration', async () => {
    const creerEv = await bob.client.post(`/api/groupes/${gA.groupId}/evenements`, {
      title: 'Soirée jeux',
      starts_at: '2027-04-10T19:00:00Z',
      time_zone: 'Europe/Paris',
    });
    expect(creerEv.statut).toBe(201);
    const evId = creerEv.corps['id'] as string;

    // 1. Annulation (DELETE /:evenementId) : l'événement reste lisible (status = cancelled), pas en corbeille.
    const annulation = await bob.client.delete(`/api/groupes/${gA.groupId}/evenements/${evId}`);
    expect(annulation.statut).toBe(200);
    expect(annulation.corps['status']).toBe('cancelled');
    expect((await carole.client.get(`/api/groupes/${gA.groupId}/evenements/${evId}`)).statut).toBe(200);
    const corbeilleApresAnnul = await carole.client.get(`/api/groupes/${gA.groupId}/corbeille`);
    expect(corbeilleApresAnnul.corps['evenements']).toEqual([]);

    // 2. Envoi en corbeille : refusé à un non-organisateur (Carole -> 403), accepté pour l'auteur (Bob -> 200).
    const refusCarole = await carole.client.post(`/api/groupes/${gA.groupId}/evenements/${evId}/corbeille`);
    expect(refusCarole.statut).toBe(403);
    expect(refusCarole.corps).toEqual({ error: 'droit.organisateur_requis' });

    const envoiCorbeille = await bob.client.post(`/api/groupes/${gA.groupId}/evenements/${evId}/corbeille`);
    expect(envoiCorbeille.statut).toBe(200);
    expect(envoiCorbeille.corps).toEqual({ ok: true });

    // L'événement et son fil ne sont plus lisibles via les routes actives.
    expect((await alice.client.get(`/api/groupes/${gA.groupId}/evenements/${evId}`)).statut).toBe(404);
    expect((await alice.client.get(`/api/groupes/${gA.groupId}/fils`)).corps['fils']).toEqual([]);

    // 3. Visible dans la corbeille avec expires_at / jours_restants (après 5 jours -> 25 jours restants).
    d.temps.avancer(5 * JOUR_MS);
    const corbeille = await carole.client.get(`/api/groupes/${gA.groupId}/corbeille`);
    expect(corbeille.statut).toBe(200);
    const evsCorbeille = corbeille.corps['evenements'] as Array<{ id: string; jours_restants: number; expires_at: string }>;
    expect(evsCorbeille).toHaveLength(1);
    expect(evsCorbeille[0]).toMatchObject({ id: evId, jours_restants: 25 });
    expect(evsCorbeille[0]?.expires_at).toMatch(/Z$/);

    // 4. Restauration possible par un simple membre actif (Carole) -> événement + fil réapparaissent.
    const restauration = await carole.client.post(`/api/groupes/${gA.groupId}/corbeille/restaurer`, {
      type: 'evenement',
      id: evId,
    });
    expect(restauration.statut).toBe(200);
    expect(restauration.corps).toEqual({ ok: true });

    const relu = await alice.client.get(`/api/groupes/${gA.groupId}/evenements/${evId}`);
    expect(relu.statut).toBe(200);
    expect(relu.corps['status']).toBe('cancelled');
    expect((await alice.client.get(`/api/groupes/${gA.groupId}/fils`)).corps['fils']).toHaveLength(1);
    expect((await alice.client.get(`/api/groupes/${gA.groupId}/corbeille`)).corps['evenements']).toEqual([]);
  });

  it('gère la corbeille du groupe : liste, restauration membre simple, suppression définitive et vidage réservés à l’admin', async () => {
    const t1 = ((await bob.client.post(`/api/groupes/${gA.groupId}/taches`, { title: 'Tâche 1' })).corps['id']) as string;
    const t2 = ((await bob.client.post(`/api/groupes/${gA.groupId}/taches`, { title: 'Tâche 2' })).corps['id']) as string;
    const tActive = ((await bob.client.post(`/api/groupes/${gA.groupId}/taches`, { title: 'Tâche active' })).corps['id']) as string;
    const l1 = ((await bob.client.post(`/api/groupes/${gA.groupId}/listes`, { title: 'Courses' })).corps['id']) as string;

    expect((await bob.client.delete(`/api/groupes/${gA.groupId}/taches/${t1}`)).statut).toBe(200);
    expect((await bob.client.delete(`/api/groupes/${gA.groupId}/taches/${t2}`)).statut).toBe(200);
    expect((await bob.client.delete(`/api/groupes/${gA.groupId}/listes/${l1}`)).statut).toBe(200);

    // Liste accessible à tout membre actif (Bob).
    const listeCorbeille = await bob.client.get(`/api/groupes/${gA.groupId}/corbeille`);
    expect(listeCorbeille.statut).toBe(200);
    expect((listeCorbeille.corps['taches'] as Array<{ id: string }>).map((t) => t.id).sort()).toEqual([t1, t2].sort());
    expect((listeCorbeille.corps['listes'] as Array<{ id: string }>).map((l) => l.id)).toEqual([l1]);

    // Restauration de t1 par un simple membre (Carole).
    const rest = await carole.client.post(`/api/groupes/${gA.groupId}/corbeille/restaurer`, { type: 'tache', id: t1 });
    expect(rest.statut).toBe(200);
    const tachesActives = ((await bob.client.get(`/api/groupes/${gA.groupId}/taches`)).corps['taches'] as Array<{ id: string }>).map((t) => t.id);
    expect(tachesActives).toContain(t1);

    // Validation stricte (400).
    expect((await alice.client.post(`/api/groupes/${gA.groupId}/corbeille/restaurer`, { type: 'inconnu', id: t2 })).statut).toBe(400);
    expect((await alice.client.post(`/api/groupes/${gA.groupId}/corbeille/restaurer`, { type: 'tache', id: t2, extra: 1 })).statut).toBe(400);
    expect((await alice.client.delete(`/api/groupes/${gA.groupId}/corbeille/${t2}?type=inconnu`)).statut).toBe(400);

    // Suppression définitive de t2 : 403 pour simple membre (Carole), 200 pour admin (Alice).
    const purgeRefusee = await carole.client.delete(`/api/groupes/${gA.groupId}/corbeille/${t2}?type=tache`);
    expect(purgeRefusee.statut).toBe(403);
    expect(purgeRefusee.corps).toEqual({ error: 'droit.admin_requis' });
    expect(d.sql.prepare('SELECT count(*) FROM event_tasks WHERE id = ?').pluck().get(t2)).toBe(1);

    const purgeAlice = await alice.client.delete(`/api/groupes/${gA.groupId}/corbeille/${t2}?type=tache`);
    expect(purgeAlice.statut).toBe(200);
    expect(purgeAlice.corps).toEqual({ ok: true });
    expect(d.sql.prepare('SELECT count(*) FROM event_tasks WHERE id = ?').pluck().get(t2)).toBe(0);
    // Une seconde purge (ou sur une tâche active) répond 404.
    expect((await alice.client.delete(`/api/groupes/${gA.groupId}/corbeille/${t2}?type=tache`)).statut).toBe(404);
    expect((await alice.client.delete(`/api/groupes/${gA.groupId}/corbeille/${tActive}?type=tache`)).statut).toBe(404);

    // Vidage de la corbeille : 403 pour simple membre, 200 pour admin ; préserve les éléments actifs.
    const vidageRefuse = await bob.client.delete(`/api/groupes/${gA.groupId}/corbeille`);
    expect(vidageRefuse.statut).toBe(403);
    expect(vidageRefuse.corps).toEqual({ error: 'droit.admin_requis' });

    const vidage = await alice.client.delete(`/api/groupes/${gA.groupId}/corbeille`);
    expect(vidage.statut).toBe(200);
    expect(vidage.corps).toEqual({ ok: true, supprimes: 1 });
    expect(d.sql.prepare('SELECT count(*) FROM shopping_lists WHERE id = ?').pluck().get(l1)).toBe(0);
    expect(d.sql.prepare('SELECT count(*) FROM event_tasks WHERE id = ?').pluck().get(tActive)).toBe(1);
  });

  it('gère la corbeille des groupes (/api/moi/corbeille/groupes) : visibilité admin seul, restauration et purge définitive', async () => {
    expect((await alice.client.delete(`/api/groupes/${gA.groupId}`)).statut).toBe(200);

    // Le groupe supprimé répond 404 sur /api/groupes/:groupId pour tous ses membres.
    for (const p of [alice, bob]) {
      const res = await p.client.get(`/api/groupes/${gA.groupId}`);
      expect(res.statut).toBe(404);
      expect(res.corps).toEqual({ error: 'groupe.introuvable' });
    }

    // Visible uniquement dans la corbeille des groupes de l'admin (Alice), jamais pour un simple membre (Bob) ou un étranger (Erik).
    const corbeilleAlice = await alice.client.get('/api/moi/corbeille/groupes');
    expect(corbeilleAlice.statut).toBe(200);
    const groupesAlice = corbeilleAlice.corps['groupes'] as Array<{ group_id: string; jours_restants: number }>;
    expect(groupesAlice).toHaveLength(1);
    expect(groupesAlice[0]).toMatchObject({ group_id: gA.groupId, jours_restants: 30 });

    expect((await bob.client.get('/api/moi/corbeille/groupes')).corps['groupes']).toEqual([]);
    expect((await erik.client.get('/api/moi/corbeille/groupes')).corps['groupes']).toEqual([]);

    // Un simple membre ou un étranger reçoit 404 s'il tente de restaurer ou purger le groupe.
    for (const p of [bob, erik]) {
      expect((await p.client.post(`/api/moi/corbeille/groupes/${gA.groupId}/restaurer`)).statut).toBe(404);
      expect((await p.client.delete(`/api/moi/corbeille/groupes/${gA.groupId}`)).statut).toBe(404);
    }

    // Restauration par l'admin Alice : le groupe redevient accessible à tous ses membres.
    const rest = await alice.client.post(`/api/moi/corbeille/groupes/${gA.groupId}/restaurer`);
    expect(rest.statut).toBe(200);
    expect(rest.corps).toEqual({ ok: true });
    expect((await alice.client.get('/api/moi/corbeille/groupes')).corps['groupes']).toEqual([]);
    expect((await alice.client.get(`/api/groupes/${gA.groupId}`)).statut).toBe(200);
    expect((await bob.client.get(`/api/groupes/${gA.groupId}`)).statut).toBe(200);

    // Second passage en corbeille puis suppression définitive.
    expect((await alice.client.delete(`/api/groupes/${gA.groupId}`)).statut).toBe(200);
    const purge = await alice.client.delete(`/api/moi/corbeille/groupes/${gA.groupId}`);
    expect(purge.statut).toBe(200);
    expect(purge.corps).toEqual({ ok: true });
    expect(d.sql.prepare('SELECT count(*) FROM groups WHERE id = ?').pluck().get(gA.groupId)).toBe(0);
    expect((await alice.client.get('/api/moi/corbeille/groupes')).corps['groupes']).toEqual([]);
  });

  it('expose le journal d’activité aux seuls admins, paginé et strictement cloisonné par groupe', async () => {
    // Actions distinctes dans A et dans B.
    expect((await alice.client.patch(`/api/groupes/${gA.groupId}`, { name: 'Groupe A renommé' })).statut).toBe(200);
    d.temps.avancer(1000);
    const evA = ((await bob.client.post(`/api/groupes/${gA.groupId}/evenements`, {
      title: 'Apéro A',
      starts_at: '2027-05-01T18:00:00Z',
      time_zone: 'Europe/Paris',
    })).corps['id']) as string;
    d.temps.avancer(1000);
    expect((await bob.client.post(`/api/groupes/${gA.groupId}/evenements/${evA}/corbeille`)).statut).toBe(200);
    d.temps.avancer(1000);
    expect((await carole.client.post(`/api/groupes/${gA.groupId}/corbeille/restaurer`, { type: 'evenement', id: evA })).statut).toBe(200);

    // Action secrète dans B.
    expect((await erik.client.patch(`/api/groupes/${gB.groupId}`, { name: 'Secret B modifié' })).statut).toBe(200);

    // Un simple membre reçoit 403, un étranger reçoit 404.
    const refusMembre = await bob.client.get(`/api/groupes/${gA.groupId}/journal`);
    expect(refusMembre.statut).toBe(403);
    expect(refusMembre.corps).toEqual({ error: 'droit.admin_requis' });

    const refusEtranger = await erik.client.get(`/api/groupes/${gA.groupId}/journal`);
    expect(refusEtranger.statut).toBe(404);
    expect(refusEtranger.corps).toEqual({ error: 'groupe.introuvable' });

    // Validation des paramètres de requête.
    for (const q of ['limit=0', 'limit=501', 'limit=abc', 'before=', 'inconnu=1']) {
      const invalide = await alice.client.get(`/api/groupes/${gA.groupId}/journal?${q}`);
      expect(invalide.statut, q).toBe(400);
      expect(invalide.corps['error']).toBe('requete.invalide');
    }

    // Lecture complète de A par l'admin Alice : ordre antéchronologique, aucune fuite de B.
    const complet = await alice.client.get(`/api/groupes/${gA.groupId}/journal`);
    expect(complet.statut).toBe(200);
    const entrees = complet.corps['entrees'] as Array<{
      id: string;
      action: string;
      resource_type: string;
      resource_id: string | null;
      actor_display_name: string | null;
      summary: string;
      created_at: string;
    }>;
    expect(entrees.map((e) => e.action)).toEqual([
      'event.restored',
      'event.deleted',
      'event.created',
      'group.updated',
      'member.joined',
      'member.invited',
      'member.joined',
      'member.invited',
    ]);
    expect(JSON.stringify(complet.corps)).not.toContain('Secret B');
    expect(JSON.stringify(complet.corps)).not.toContain(gB.groupId);

    // Pagination par limit & before (curseur created_at|id).
    const page1 = await alice.client.get(`/api/groupes/${gA.groupId}/journal?limit=2`);
    expect(page1.statut).toBe(200);
    const e1 = page1.corps['entrees'] as typeof entrees;
    expect(e1.map((e) => e.action)).toEqual(['event.restored', 'event.deleted']);
    const dernier = e1[1];
    if (dernier === undefined) throw new Error('Deux entrées attendues sur la page 1.');

    const curseur = encodeURIComponent(`${dernier.created_at}|${dernier.id}`);
    const page2 = await alice.client.get(`/api/groupes/${gA.groupId}/journal?limit=2&before=${curseur}`);
    expect(page2.statut).toBe(200);
    const e2 = page2.corps['entrees'] as typeof entrees;
    expect(e2.map((e) => e.action)).toEqual(['event.created', 'group.updated']);

    // Le journal de B ne contient que l'action de B.
    const journalB = await erik.client.get(`/api/groupes/${gB.groupId}/journal`);
    expect(journalB.statut).toBe(200);
    expect((journalB.corps['entrees'] as typeof entrees).map((e) => e.action)).toEqual(['group.updated']);
    expect(JSON.stringify(journalB.corps)).not.toContain('Groupe A');
  });
});
