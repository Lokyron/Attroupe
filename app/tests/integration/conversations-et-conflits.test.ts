import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Decor } from '../fixtures/comptes.js';
import { decor, groupe, membreDe, personne, type GroupeAmorce, type Personne } from '../fixtures/groupes.js';

describe('messagerie globale, suivi de lecture, notifications et conflits d’horaire', () => {
  let d: Decor;
  let alice: Personne;
  let bob: Personne;
  let charlie: Personne;
  let g: GroupeAmorce;
  let g2: GroupeAmorce;

  beforeEach(async () => {
    d = decor();
    alice = await personne(d, 'alice_conv');
    bob = await personne(d, 'bob_conv');
    charlie = await personne(d, 'charlie_conv');
    g = await groupe(d, 'Groupe Commun', [
      { personne: alice, role: 'admin' },
      { personne: bob, role: 'member' },
    ]);
    g2 = await groupe(d, 'Groupe Charlie', [{ personne: charlie, role: 'admin' }]);
  });
  afterEach(() => d.nettoyer());

  it('contacts et messagerie directe 1-à-1 avec notifications et suivi de lecture', async () => {
    // Contacts : Alice voit Bob, mais pas Charlie ni elle-même.
    const contactsRes = await alice.client.get('/api/moi/conversations/contacts');
    expect(contactsRes.statut).toBe(200);
    const contacts = contactsRes.corps['contacts'] as Array<{ id: string; groupes: Array<{ group_id: string }> }>;
    expect(contacts.map((c) => c.id)).toEqual([bob.userId]);
    expect(contacts[0]?.groupes.map((gr) => gr.group_id)).toEqual([g.groupId]);

    // Impossible d'ouvrir une conversation avec soi-même ou avec un non-co-membre.
    expect((await alice.client.post('/api/moi/conversations/direct', { recipient_user_id: alice.userId })).statut).toBe(400);
    expect((await alice.client.post('/api/moi/conversations/direct', { recipient_user_id: charlie.userId })).statut).toBe(404);

    // Création canonique et idempotente.
    const conv1 = await alice.client.post('/api/moi/conversations/direct', { recipient_user_id: bob.userId });
    expect(conv1.statut).toBe(201);
    const convId = conv1.corps['id'] as string;
    const conv2 = await bob.client.post('/api/moi/conversations/direct', { recipient_user_id: alice.userId });
    expect(conv2.statut).toBe(200);
    expect(conv2.corps['id']).toBe(convId);

    // Alice envoie un message à Bob.
    const envoi = await alice.client.post(`/api/moi/conversations/direct/${convId}/messages`, { body: 'Salut Bob !' });
    expect(envoi.statut).toBe(201);
    const msgId = envoi.corps['id'] as string;

    // Bob ne peut pas modifier ni supprimer le message d'Alice (403).
    expect((await bob.client.patch(`/api/moi/conversations/direct/${convId}/messages/${msgId}`, { body: 'Piraté' })).statut).toBe(403);
    expect((await bob.client.delete(`/api/moi/conversations/direct/${convId}/messages/${msgId}`)).statut).toBe(403);

    // Alice peut modifier son message.
    const modif = await alice.client.patch(`/api/moi/conversations/direct/${convId}/messages/${msgId}`, { body: 'Salut Bob (modifié)' });
    expect(modif.statut).toBe(200);
    expect(modif.corps['body']).toBe('Salut Bob (modifié)');

    // Bob a une notification non lue 'direct_message_posted' et unread_count = 1 dans /api/moi/conversations.
    const notifsBobAvant = await bob.client.get('/api/moi/notifications?filtre=non_lues');
    expect(notifsBobAvant.corps['non_lues']).toBe(1);
    const listeNotifsBob = notifsBobAvant.corps['notifications'] as Array<{ kind: string; payload: Record<string, unknown> }>;
    expect(listeNotifsBob[0]?.kind).toBe('direct_message_posted');
    expect(listeNotifsBob[0]?.payload['conversation_id']).toBe(convId);

    const convsBob = await bob.client.get('/api/moi/conversations');
    expect(convsBob.statut).toBe(200);
    const listeConvsBob = convsBob.corps['conversations'] as Array<{ type: string; id: string; unread_count: number }>;
    const convDirecteBob = listeConvsBob.find((c) => c.type === 'direct' && c.id === convId);
    expect(convDirecteBob?.unread_count).toBe(1);

    // Bob lit les messages : la notification passe à lue automatiquement, et last_read_* est retourné.
    const msgsBob = await bob.client.get(`/api/moi/conversations/direct/${convId}/messages`);
    expect(msgsBob.statut).toBe(200);
    expect((msgsBob.corps['messages'] as Array<{ id: string }>)).toHaveLength(1);
    expect(msgsBob.corps['last_read_at']).toBeNull();

    const notifsBobApres = await bob.client.get('/api/moi/notifications?filtre=non_lues');
    expect(notifsBobApres.corps['non_lues']).toBe(0);

    // Bob marque la conversation comme lue : unread_count tombe à 0 et last_read_message_id est conservé.
    d.temps.avancer(1000);
    const lecture = await bob.client.post('/api/moi/conversations/lecture', {
      target_type: 'direct',
      target_id: convId,
      last_read_message_id: msgId,
    });
    expect(lecture.statut).toBe(200);
    expect(lecture.corps['last_read_message_id']).toBe(msgId);

    const convsBobApres = await bob.client.get('/api/moi/conversations');
    const convDirecteBobApres = (convsBobApres.corps['conversations'] as Array<{ type: string; id: string; unread_count: number; last_read_message_id: string | null }>).find(
      (c) => c.type === 'direct' && c.id === convId,
    );
    expect(convDirecteBobApres?.unread_count).toBe(0);
    expect(convDirecteBobApres?.last_read_message_id).toBe(msgId);

    // Alice peut supprimer son message.
    expect((await alice.client.delete(`/api/moi/conversations/direct/${convId}/messages/${msgId}`)).statut).toBe(200);
    const msgsApresSup = await bob.client.get(`/api/moi/conversations/direct/${convId}/messages`);
    expect((msgsApresSup.corps['messages'] as unknown[])).toHaveLength(0);
  });

  it('fil de groupe : unread_count, last_read_* et marquage automatique des notifications à la lecture', async () => {
    const filRes = await alice.client.post(`/api/groupes/${g.groupId}/fils`, { title: 'Logistique' });
    expect(filRes.statut).toBe(201);
    const filId = filRes.corps['id'] as string;

    // Alice poste un message : Bob est notifié.
    const msgRes = await alice.client.post(`/api/groupes/${g.groupId}/fils/${filId}/messages`, { body: 'Qui prend le pain ?' });
    expect(msgRes.statut).toBe(201);
    const msgId = msgRes.corps['id'] as string;

    expect((await bob.client.get('/api/moi/notifications?filtre=non_lues')).corps['non_lues']).toBe(1);

    const convsBob = await bob.client.get('/api/moi/conversations');
    const filDansConvs = (convsBob.corps['conversations'] as Array<{ type: string; id: string; unread_count: number }>).find(
      (c) => c.type === 'thread' && c.id === filId,
    );
    expect(filDansConvs?.unread_count).toBe(1);

    // Lecture avec `avant` : ne marque pas les notifications comme lues.
    await bob.client.get(`/api/groupes/${g.groupId}/fils/${filId}/messages?avant=2099-01-01T00:00:00Z`);
    expect((await bob.client.get('/api/moi/notifications?filtre=non_lues')).corps['non_lues']).toBe(1);

    // Lecture sans `avant` : retourne last_read_* et marque les notifications du fil comme lues.
    const lectureFil = await bob.client.get(`/api/groupes/${g.groupId}/fils/${filId}/messages`);
    expect(lectureFil.statut).toBe(200);
    expect(lectureFil.corps['last_read_message_id']).toBeNull();
    expect(lectureFil.corps['last_read_at']).toBeNull();
    expect((await bob.client.get('/api/moi/notifications?filtre=non_lues')).corps['non_lues']).toBe(0);

    // Marquage explicite de lecture du fil : unread_count passe à 0.
    d.temps.avancer(1000);
    await bob.client.post('/api/moi/conversations/lecture', {
      target_type: 'thread',
      target_id: filId,
      last_read_message_id: msgId,
    });
    const convsBobApres = await bob.client.get('/api/moi/conversations');
    const filApres = (convsBobApres.corps['conversations'] as Array<{ type: string; id: string; unread_count: number; last_read_message_id: string | null }>).find(
      (c) => c.type === 'thread' && c.id === filId,
    );
    expect(filApres?.unread_count).toBe(0);
    expect(filApres?.last_read_message_id).toBe(msgId);
  });

  it('lecture automatique des notifications sur événement, liste et dépenses', async () => {
    // Événement créé par Alice -> notifie Bob.
    const ev = await alice.client.post(`/api/groupes/${g.groupId}/evenements`, {
      title: 'Soirée jeux',
      starts_at: '2027-04-10T19:00:00Z',
      ends_at: '2027-04-10T23:00:00Z',
      time_zone: 'Europe/Paris',
    });
    expect(ev.statut).toBe(201);
    const evId = ev.corps['id'] as string;

    // Liste + article ajouté par Alice -> notifie Bob.
    const liste = await alice.client.post(`/api/groupes/${g.groupId}/listes`, { title: 'Courses soirée' });
    expect(liste.statut).toBe(201);
    const listeId = liste.corps['id'] as string;
    await alice.client.post(`/api/groupes/${g.groupId}/listes/${listeId}/articles`, { label: 'Chips' });

    // Dépense créée par Alice -> notifie Bob.
    const memAlice = membreDe(g, alice);
    const memBob = membreDe(g, bob);
    const depRes = await alice.client.post(`/api/groupes/${g.groupId}/depenses`, {
      label: 'Pizzas',
      amount_minor: 2000,
      currency_code: 'EUR',
      spent_on: '2027-04-10',
      payer_membership_id: memAlice,
      split_mode: 'equal',
      shares: [{ membership_id: memAlice }, { membership_id: memBob }],
    });
    expect(depRes.statut).toBe(201);

    // Bob a 3 notifications non lues (événement, article de liste, dépense).
    expect((await bob.client.get('/api/moi/notifications?filtre=non_lues')).corps['non_lues']).toBe(3);

    await bob.client.get(`/api/groupes/${g.groupId}/evenements/${evId}`);
    expect((await bob.client.get('/api/moi/notifications?filtre=non_lues')).corps['non_lues']).toBe(2);

    await bob.client.get(`/api/groupes/${g.groupId}/listes/${listeId}`);
    expect((await bob.client.get('/api/moi/notifications?filtre=non_lues')).corps['non_lues']).toBe(1);

    await bob.client.get(`/api/groupes/${g.groupId}/depenses`);
    expect((await bob.client.get('/api/moi/notifications?filtre=non_lues')).corps['non_lues']).toBe(0);
  });

  it('détecte les conflits d’horaire personnels et de groupe sans inclure les annulés ni les autres groupes', async () => {
    // Créneau personnel d'Alice : 10:00 - 12:00
    const perso = await alice.client.post('/api/moi/agenda', {
      title: 'Médecin',
      starts_at: '2027-05-01T10:00:00Z',
      ends_at: '2027-05-01T12:00:00Z',
      time_zone: 'Europe/Paris',
    });
    expect(perso.statut).toBe(201);
    const persoId = perso.corps['id'] as string;

    // Événement actif du groupe g : 11:00 - 13:00
    const evActif = await alice.client.post(`/api/groupes/${g.groupId}/evenements`, {
      title: 'Brunch',
      starts_at: '2027-05-01T11:00:00Z',
      ends_at: '2027-05-01T13:00:00Z',
      time_zone: 'Europe/Paris',
    });
    expect(evActif.statut).toBe(201);
    const evActifId = evActif.corps['id'] as string;

    // Événement annulé du groupe g : ne doit pas créer de conflit.
    const evAnnule = await alice.client.post(`/api/groupes/${g.groupId}/evenements`, {
      title: 'Annulé',
      starts_at: '2027-05-01T11:00:00Z',
      ends_at: '2027-05-01T13:00:00Z',
      time_zone: 'Europe/Paris',
    });
    await alice.client.delete(`/api/groupes/${g.groupId}/evenements/${evAnnule.corps['id'] as string}`);

    // Événement dans g2 (Charlie) : ne doit pas apparaître pour Alice.
    await charlie.client.post(`/api/groupes/${g2.groupId}/evenements`, {
      title: 'Réunion Charlie',
      starts_at: '2027-05-01T11:00:00Z',
      ends_at: '2027-05-01T13:00:00Z',
      time_zone: 'Europe/Paris',
    });

    // Chevauchement 11:30 - 12:30 : les deux conflits remontent.
    const res1 = await alice.client.get(
      '/api/moi/agenda/conflits?starts_at=2027-05-01T11:30:00Z&ends_at=2027-05-01T12:30:00Z',
    );
    expect(res1.statut).toBe(200);
    const conflits1 = res1.corps['conflits'] as Array<{ id: string; kind: string; title: string; group_name: string | null }>;
    expect(conflits1).toHaveLength(2);
    expect(conflits1.map((c) => c.id)).toEqual([persoId, evActifId]);
    expect(conflits1[0]?.kind).toBe('personal');
    expect(conflits1[1]?.kind).toBe('group');
    expect(conflits1[1]?.group_name).toBe('Groupe Commun');

    // exclude_id exclut l'élément en cours d'édition.
    const resExclu = await alice.client.get(
      `/api/moi/agenda/conflits?starts_at=2027-05-01T11:30:00Z&ends_at=2027-05-01T12:30:00Z&exclude_id=${encodeURIComponent(persoId)}`,
    );
    expect((resExclu.corps['conflits'] as Array<{ id: string }>).map((c) => c.id)).toEqual([evActifId]);

    // Créneau adjacent (13:00 - 14:00) : aucun conflit.
    const resAdj = await alice.client.get(
      '/api/moi/agenda/conflits?starts_at=2027-05-01T13:00:00Z&ends_at=2027-05-01T14:00:00Z',
    );
    expect(resAdj.corps['conflits']).toEqual([]);

    // Requête all_day=1 sur la journée du 2027-05-01 : détecte les deux.
    const resJournee = await alice.client.get('/api/moi/agenda/conflits?starts_at=2027-05-01&all_day=1');
    expect(resJournee.statut).toBe(200);
    expect((resJournee.corps['conflits'] as unknown[])).toHaveLength(2);
  });
});
