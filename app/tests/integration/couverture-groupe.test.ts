import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { decor, groupe, personne, type GroupeAmorce, type Personne } from '../fixtures/groupes.js';
import type { Decor } from '../fixtures/comptes.js';

const PNG_1X1_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('photo de couverture du groupe', () => {
  let d: Decor;
  let alice: Personne;
  let bob: Personne;
  let g: GroupeAmorce;

  beforeEach(async () => {
    d = decor();
    alice = await personne(d, 'alice_cov');
    bob = await personne(d, 'bob_cov');
    g = await groupe(d, 'Les potes', [
      { personne: alice, role: 'admin' },
      { personne: bob, role: 'member' },
    ]);
  });
  afterEach(() => d.nettoyer());

  it('un membre actif (non admin) peut définir la photo, ce qui notifie les autres membres', async () => {
    expect((await alice.client.get(`/api/groupes/${g.groupId}`)).corps['cover_url']).toBeNull();
    expect((await alice.client.get(`/api/groupes/${g.groupId}/couverture`)).statut).toBe(404);

    const put = await bob.client.put(`/api/groupes/${g.groupId}/couverture`, {
      mime: 'image/png',
      data_base64: PNG_1X1_BASE64,
    });
    expect(put.statut).toBe(200);
    expect(put.corps['cover_url']).toMatch(new RegExp(`^/api/groupes/${g.groupId}/couverture\\?v=`));

    const detail = await alice.client.get(`/api/groupes/${g.groupId}`);
    expect(detail.statut).toBe(200);
    expect(detail.corps['cover_url']).toBe(put.corps['cover_url']);

    const img = await alice.client.get(`/api/groupes/${g.groupId}/couverture`);
    expect(img.statut).toBe(200);
    expect(img.entetes['content-type']).toContain('image/png');

    // Alice reçoit la notification avec le nom de Bob ; Bob ne se notifie pas lui-même.
    const notifsAlice = await alice.client.get('/api/moi/notifications');
    const listeAlice = notifsAlice.corps['notifications'] as Array<{ kind: string; payload: Record<string, unknown> }>;
    expect(listeAlice.some((n) => n.kind === 'group_cover_updated' && n.payload['actor_name'] === 'bob_cov')).toBe(true);

    const notifsBob = await bob.client.get('/api/moi/notifications');
    const listeBob = notifsBob.corps['notifications'] as Array<{ kind: string }>;
    expect(listeBob.some((n) => n.kind === 'group_cover_updated')).toBe(false);
  });

  it('un membre actif peut retirer la photo de couverture', async () => {
    await bob.client.put(`/api/groupes/${g.groupId}/couverture`, {
      mime: 'image/png',
      data_base64: PNG_1X1_BASE64,
    });
    const del = await bob.client.delete(`/api/groupes/${g.groupId}/couverture`);
    expect(del.statut).toBe(200);
    expect((await alice.client.get(`/api/groupes/${g.groupId}`)).corps['cover_url']).toBeNull();
    expect((await alice.client.get(`/api/groupes/${g.groupId}/couverture`)).statut).toBe(404);
  });
});
