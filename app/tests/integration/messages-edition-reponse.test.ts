import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { brut } from '../fixtures/brut.js';
import type { Decor } from '../fixtures/comptes.js';
import { decor, groupe, personne, type GroupeAmorce, type Personne } from '../fixtures/groupes.js';

describe('édition limitée à l’auteur (15 min) et réponses aux messages', () => {
  let d: Decor;
  let alice: Personne;
  let bob: Personne;
  let g: GroupeAmorce;

  beforeEach(async () => {
    d = decor();
    alice = await personne(d, 'alice_edrep');
    bob = await personne(d, 'bob_edrep');
    g = await groupe(d, 'Week-end', [
      { personne: alice, role: 'admin' },
      { personne: bob, role: 'member' },
    ]);
  });
  afterEach(() => d.nettoyer());

  it('fil de groupe : un admin ne peut pas modifier le message d’un autre, délai de 15 min appliqué', async () => {
    const filRes = await alice.client.post(`/api/groupes/${g.groupId}/fils`, { title: 'Général' });
    expect(filRes.statut).toBe(201);
    const filId = filRes.corps['id'] as string;

    const msgBob = await bob.client.post(`/api/groupes/${g.groupId}/fils/${filId}/messages`, {
      body: 'Message de Bob',
    });
    expect(msgBob.statut).toBe(201);
    const msgId = msgBob.corps['id'] as string;

    // Alice (admin) ne peut pas modifier le message de Bob.
    const editAdmin = await alice.client.patch(`/api/groupes/${g.groupId}/fils/${filId}/messages/${msgId}`, {
      body: 'Modifié par admin',
    });
    expect(editAdmin.statut).toBe(403);
    expect(editAdmin.corps['error']).toBe('droit.message_requis');

    // Bob peut modifier son propre message dans les 15 minutes.
    const editOk = await bob.client.patch(`/api/groupes/${g.groupId}/fils/${filId}/messages/${msgId}`, {
      body: 'Message de Bob corrigé',
    });
    expect(editOk.statut).toBe(200);
    expect(editOk.corps['body']).toBe('Message de Bob corrigé');

    // Passé 15 minutes, même Bob ne peut plus modifier son message.
    brut(d.base)
      .prepare('UPDATE messages SET created_at = ? WHERE id = ?')
      .run('2020-01-01T10:00:00.000Z', msgId);
    const editTard = await bob.client.patch(`/api/groupes/${g.groupId}/fils/${filId}/messages/${msgId}`, {
      body: 'Trop tard',
    });
    expect(editTard.statut).toBe(409);
    expect(editTard.corps['error']).toBe('message.delai_modification_depasse');

    // Un admin peut toujours supprimer pour modérer.
    const supprAdmin = await alice.client.delete(`/api/groupes/${g.groupId}/fils/${filId}/messages/${msgId}`);
    expect(supprAdmin.statut).toBe(200);
  });

  it('fil de groupe : répondre avec aperçu, gestion d’un parent supprimé et cloisonnement', async () => {
    const fil1 = await alice.client.post(`/api/groupes/${g.groupId}/fils`, { title: 'Fil 1' });
    const fil2 = await alice.client.post(`/api/groupes/${g.groupId}/fils`, { title: 'Fil 2' });
    const fil1Id = fil1.corps['id'] as string;
    const fil2Id = fil2.corps['id'] as string;

    const parentRes = await alice.client.post(`/api/groupes/${g.groupId}/fils/${fil1Id}/messages`, {
      body: 'On part à quelle heure samedi ?',
    });
    expect(parentRes.statut).toBe(201);
    const parentId = parentRes.corps['id'] as string;

    // Répondre dans fil2 à un message de fil1 est refusé (404).
    const crossFil = await bob.client.post(`/api/groupes/${g.groupId}/fils/${fil2Id}/messages`, {
      body: 'Réponse hors fil',
      reply_to_message_id: parentId,
    });
    expect(crossFil.statut).toBe(404);

    // Réponse valide dans fil1.
    const repRes = await bob.client.post(`/api/groupes/${g.groupId}/fils/${fil1Id}/messages`, {
      body: 'Vers 9h !',
      reply_to_message_id: parentId,
    });
    expect(repRes.statut).toBe(201);
    expect(repRes.corps['reply_to']).toEqual({
      id: parentId,
      author_name: 'alice_edrep',
      body_preview: 'On part à quelle heure samedi ?',
      deleted: false,
    });

    // Si le parent est supprimé, l'aperçu passe à `deleted: true`.
    await alice.client.delete(`/api/groupes/${g.groupId}/fils/${fil1Id}/messages/${parentId}`);
    const page = await bob.client.get(`/api/groupes/${g.groupId}/fils/${fil1Id}/messages`);
    expect(page.statut).toBe(200);
    const msgs = page.corps['messages'] as Array<{ id: string; reply_to: unknown }>;
    expect(msgs[0]?.reply_to).toEqual({
      id: parentId,
      author_name: 'alice_edrep',
      body_preview: '',
      deleted: true,
    });
  });

  it('message direct 1-à-1 : délai de 15 min et réponse avec aperçu', async () => {
    const convRes = await alice.client.post('/api/moi/conversations/direct', { recipient_user_id: bob.userId });
    expect([200, 201]).toContain(convRes.statut);
    const convId = convRes.corps['conversation_id'] as string;

    const dm1 = await alice.client.post(`/api/moi/conversations/direct/${convId}/messages`, {
      body: 'Tu as pris les billets ?',
    });
    expect(dm1.statut).toBe(201);
    const dm1Id = dm1.corps['id'] as string;

    const dm2 = await bob.client.post(`/api/moi/conversations/direct/${convId}/messages`, {
      body: 'Oui c’est bon !',
      reply_to_message_id: dm1Id,
    });
    expect(dm2.statut).toBe(201);
    expect(dm2.corps['reply_to']).toEqual({
      id: dm1Id,
      author_name: 'alice_edrep',
      body_preview: 'Tu as pris les billets ?',
      deleted: false,
    });

    brut(d.base)
      .prepare('UPDATE direct_messages SET created_at = ? WHERE id = ?')
      .run('2020-01-01T10:00:00.000Z', dm1Id);
    const editTard = await alice.client.patch(`/api/moi/conversations/direct/${convId}/messages/${dm1Id}`, {
      body: 'Trop tard',
    });
    expect(editTard.statut).toBe(409);
    expect(editTard.corps['error']).toBe('message.delai_modification_depasse');
  });
});
