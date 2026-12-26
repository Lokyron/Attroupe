import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Decor } from '../fixtures/comptes.js';
import { decor, groupe, personne, type GroupeAmorce, type Personne } from '../fixtures/groupes.js';

interface Notif {
  id: string;
  kind: string;
  read_at: string | null;
  payload: Record<string, unknown>;
}

interface Reaction {
  emoji: string;
  count: number;
  reacted: boolean;
  authors: string[];
}

describe('réactions par emoji sur les messages (fils et messages directs)', () => {
  let d: Decor;
  let alice: Personne;
  let bob: Personne;
  let g: GroupeAmorce;

  beforeEach(async () => {
    d = decor();
    alice = await personne(d, 'alice_react');
    bob = await personne(d, 'bob_react');
    g = await groupe(d, 'Soirée', [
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

  it('fil de groupe : ajout, retrait, emoji libre, validation et notification à l’auteur', async () => {
    const filRes = await alice.client.post(`/api/groupes/${g.groupId}/fils`, { title: 'Logistique' });
    expect(filRes.statut).toBe(201);
    const filId = filRes.corps['id'] as string;

    const msgRes = await alice.client.post(`/api/groupes/${g.groupId}/fils/${filId}/messages`, {
      body: 'Qui ramène les boissons ?',
    });
    expect(msgRes.statut).toBe(201);
    const messageId = msgRes.corps['id'] as string;

    // Bob réagit avec un emoji rapide 👍 -> Alice reçoit une notification `message_reaction`.
    const r1 = await bob.client.post(`/api/groupes/${g.groupId}/fils/${filId}/messages/${messageId}/reactions`, {
      emoji: '👍',
    });
    expect(r1.statut).toBe(200);
    expect(r1.corps['action']).toBe('ajoutee');
    expect(r1.corps['reactions']).toEqual([
      { emoji: '👍', count: 1, reacted: true, authors: ['bob_react'] },
    ]);

    const notifsAlice = await notifsDe(alice);
    expect(notifsAlice.map((n) => n.kind)).toContain('message_reaction');
    const notifReaction = notifsAlice.find((n) => n.kind === 'message_reaction');
    expect(notifReaction?.payload['emoji']).toBe('👍');
    expect(notifReaction?.payload['thread_id']).toBe(filId);

    // Alice ajoute un emoji libre composé (drapeau) -> pas de nouvelle notif pour elle-même.
    const r2 = await alice.client.post(`/api/groupes/${g.groupId}/fils/${filId}/messages/${messageId}/reactions`, {
      emoji: '🇫🇷',
    });
    expect(r2.statut).toBe(200);
    expect(r2.corps['action']).toBe('ajoutee');

    // Lecture côté Alice : voit 👍 (reacted: false) et 🇫🇷 (reacted: true), et la notification est marquée lue à l'ouverture du fil.
    const pageAlice = await alice.client.get(`/api/groupes/${g.groupId}/fils/${filId}/messages`);
    expect(pageAlice.statut).toBe(200);
    const msgsAlice = pageAlice.corps['messages'] as Array<{ id: string; reactions: Reaction[] }>;
    expect(msgsAlice[0]?.reactions).toEqual([
      { emoji: '👍', count: 1, reacted: false, authors: ['bob_react'] },
      { emoji: '🇫🇷', count: 1, reacted: true, authors: ['alice_react'] },
    ]);
    const notifsAliceApres = await notifsDe(alice);
    expect(notifsAliceApres.find((n) => n.kind === 'message_reaction')?.read_at).not.toBeNull();

    // Bob clique de nouveau sur 👍 -> retrait.
    const r3 = await bob.client.post(`/api/groupes/${g.groupId}/fils/${filId}/messages/${messageId}/reactions`, {
      emoji: '👍',
    });
    expect(r3.statut).toBe(200);
    expect(r3.corps['action']).toBe('retiree');
    expect(r3.corps['reactions']).toEqual([
      { emoji: '🇫🇷', count: 1, reacted: false, authors: ['alice_react'] },
    ]);

    // Saisie invalide (texte non-emoji) refusée.
    const rInvalide = await bob.client.post(`/api/groupes/${g.groupId}/fils/${filId}/messages/${messageId}/reactions`, {
      emoji: 'bonjour',
    });
    expect(rInvalide.statut).toBe(400);
  });

  it('message direct 1-à-1 : réaction, notification `direct_message_reaction` et respect de muted_kinds', async () => {
    const convRes = await alice.client.post('/api/moi/conversations/direct', { recipient_user_id: bob.userId });
    expect([200, 201]).toContain(convRes.statut);
    const convId = convRes.corps['conversation_id'] as string;

    const dmRes = await alice.client.post(`/api/moi/conversations/direct/${convId}/messages`, {
      body: 'On se retrouve à 20h ?',
    });
    expect(dmRes.statut).toBe(201);
    const dmId = dmRes.corps['id'] as string;

    // Bob réagit avec 🎉 -> Alice reçoit `direct_message_reaction`.
    const reactRes = await bob.client.post(`/api/moi/conversations/direct/${convId}/messages/${dmId}/reactions`, {
      emoji: '🎉',
    });
    expect(reactRes.statut).toBe(200);
    expect(reactRes.corps['action']).toBe('ajoutee');
    expect(reactRes.corps['reactions']).toEqual([
      { emoji: '🎉', count: 1, reacted: true, authors: ['bob_react'] },
    ]);

    const notifsAlice = await notifsDe(alice);
    expect(notifsAlice.map((n) => n.kind)).toContain('direct_message_reaction');

    // Alice coupe `direct_message_reaction` dans ses préférences globales '*' -> une nouvelle réaction ne notifie plus.
    const prefRes = await alice.client.put('/api/moi/preferences-notifications', {
      group_id: '*',
      email_mode: 'immediate',
      muted_kinds: ['direct_message_reaction'],
    });
    expect(prefRes.statut).toBe(200);

    await bob.client.post(`/api/moi/conversations/direct/${convId}/messages/${dmId}/reactions`, { emoji: '❤️' });
    const notifsAliceApres = await notifsDe(alice);
    const reactionsDm = notifsAliceApres.filter((n) => n.kind === 'direct_message_reaction');
    expect(reactionsDm).toHaveLength(1);
  });
});
