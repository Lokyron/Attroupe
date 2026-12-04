import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Decor } from '../fixtures/comptes.js';
import { decor, groupe, personne, type GroupeAmorce, type Personne } from '../fixtures/groupes.js';

interface Notif {
  id: string;
  kind: string;
  payload: Record<string, unknown>;
}

describe('notifications sur listes (qui prend quoi) et présences aux événements (RSVP)', () => {
  let d: Decor;
  let alice: Personne;
  let bob: Personne;
  let g: GroupeAmorce;

  beforeEach(async () => {
    d = decor();
    alice = await personne(d, 'alice_lp');
    bob = await personne(d, 'bob_lp');
    g = await groupe(d, 'Sortie', [
      { personne: alice, role: 'admin' },
      { personne: bob, role: 'member' },
    ]);
  });
  afterEach(() => d.nettoyer());

  const notifsDe = async (p: Personne): Promise<Notif[]> => {
    const res = await p.client.get('/api/moi/notifications?filtre=toutes');
    expect(res.statut).toBe(200);
    const liste = res.corps['notifications'] as Notif[];
    return liste.filter((n) => n.kind !== 'member_joined' && n.kind !== 'invitation_received');
  };

  it('ajout, prise et désistement sur une liste notifient les autres membres, et respectent muted_kinds', async () => {
    const cree = await alice.client.post(`/api/groupes/${g.groupId}/listes`, {
      title: 'Barbecue',
      event_id: null,
    });
    expect(cree.statut).toBe(201);
    const listeId = cree.corps['id'] as string;

    // Alice ajoute du pain -> Bob reçoit item_added, Alice rien.
    const art = await alice.client.post(`/api/groupes/${g.groupId}/listes/${listeId}/articles`, {
      label: 'Pain',
      quantity: '2 baguettes',
    });
    expect(art.statut).toBe(201);
    const articleId = art.corps['id'] as string;

    expect((await notifsDe(alice)).map((n) => n.kind)).toEqual([]);
    const notifsBob1 = await notifsDe(bob);
    expect(notifsBob1.map((n) => n.kind)).toEqual(['item_added']);
    expect(notifsBob1[0]?.payload).toMatchObject({ list_id: listeId, item_id: articleId, title: 'Pain' });

    // Bob prend le pain -> Alice reçoit item_claimed.
    const prise = await bob.client.put(`/api/groupes/${g.groupId}/listes/${listeId}/articles/${articleId}/preneur`, {
      prend: true,
    });
    expect(prise.statut).toBe(200);
    const notifsAlice1 = await notifsDe(alice);
    expect(notifsAlice1.map((n) => n.kind)).toEqual(['item_claimed']);

    // Alice coupe item_unclaimed : le désistement de Bob ne doit pas la notifier.
    const mute = await alice.client.put('/api/moi/preferences-notifications', {
      group_id: '*',
      muted_kinds: ['item_unclaimed'],
    });
    expect(mute.statut).toBe(200);
    const libere = await bob.client.put(`/api/groupes/${g.groupId}/listes/${listeId}/articles/${articleId}/preneur`, {
      prend: false,
    });
    expect(libere.statut).toBe(200);
    expect((await notifsDe(alice)).map((n) => n.kind)).toEqual(['item_claimed']);

    // Alice réactive item_unclaimed, Bob reprend puis relibère -> Alice reçoit bien item_unclaimed.
    const unmute = await alice.client.put('/api/moi/preferences-notifications', {
      group_id: '*',
      muted_kinds: [],
    });
    expect(unmute.statut).toBe(200);
    await bob.client.put(`/api/groupes/${g.groupId}/listes/${listeId}/articles/${articleId}/preneur`, { prend: true });
    await bob.client.put(`/api/groupes/${g.groupId}/listes/${listeId}/articles/${articleId}/preneur`, { prend: false });
    const notifsAlice2 = await notifsDe(alice);
    expect(notifsAlice2.map((n) => n.kind)).toEqual(['item_unclaimed', 'item_claimed', 'item_claimed']);
  });

  it('les réponses RSVP émettent rsvp_going / rsvp_declined_maybe uniquement quand le statut change', async () => {
    const ev = await alice.client.post(`/api/groupes/${g.groupId}/evenements`, {
      title: 'Soirée jeux',
      starts_at: '2027-03-20T18:00:00Z',
      time_zone: 'Europe/Paris',
    });
    expect(ev.statut).toBe(201);
    const evId = ev.corps['id'] as string;

    // Bob dit "oui" -> Alice reçoit rsvp_going.
    const r1 = await bob.client.put(`/api/groupes/${g.groupId}/evenements/${evId}/ma-presence`, {
      status: 'yes',
      guests_count: 1,
      comment: null,
    });
    expect(r1.statut).toBe(200);
    expect((await notifsDe(alice)).map((n) => n.kind)).toEqual(['rsvp_going']);

    // Bob change juste guests_count en restant à "yes" -> pas de doublon.
    const r2 = await bob.client.put(`/api/groupes/${g.groupId}/evenements/${evId}/ma-presence`, {
      status: 'yes',
      guests_count: 2,
      comment: 'Avec un ami',
    });
    expect(r2.statut).toBe(200);
    expect((await notifsDe(alice)).map((n) => n.kind)).toEqual(['rsvp_going']);

    // Bob passe à "no" -> Alice reçoit rsvp_declined_maybe.
    const r3 = await bob.client.put(`/api/groupes/${g.groupId}/evenements/${evId}/ma-presence`, {
      status: 'no',
      guests_count: 0,
      comment: null,
    });
    expect(r3.statut).toBe(200);
    expect((await notifsDe(alice)).map((n) => n.kind)).toEqual(['rsvp_declined_maybe', 'rsvp_going']);
  });
});
