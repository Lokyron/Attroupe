import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Decor } from '../fixtures/comptes.js';
import { decor, groupe, personne, type GroupeAmorce, type Personne } from '../fixtures/groupes.js';

const PNG_MINIMAL_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const PDF_MINIMAL_B64 = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'ascii').toString('base64');

describe('pièces jointes dans les messages (fils et messages directs)', () => {
  let d: Decor;
  let alice: Personne;
  let bob: Personne;
  let charlie: Personne;
  let g: GroupeAmorce;

  beforeEach(async () => {
    d = decor();
    alice = await personne(d, 'alice_pj');
    bob = await personne(d, 'bob_pj');
    charlie = await personne(d, 'charlie_pj');
    g = await groupe(d, 'Sortie PJ', [
      { personne: alice, role: 'admin' },
      { personne: bob, role: 'member' },
    ]);
  });
  afterEach(() => d.nettoyer());

  it('fil de groupe : image sans texte, téléchargement inline, rejet faux MIME et nettoyage à la suppression', async () => {
    const filRes = await alice.client.post(`/api/groupes/${g.groupId}/fils`, { title: 'Photos' });
    expect(filRes.statut).toBe(201);
    const filId = filRes.corps['id'] as string;

    // Envoi d'une image seule (body vide).
    const msgRes = await alice.client.post(`/api/groupes/${g.groupId}/fils/${filId}/messages`, {
      body: '',
      attachments: [{ filename: 'soiree.png', mime: 'image/png', data_base64: PNG_MINIMAL_B64 }],
    });
    expect(msgRes.statut).toBe(201);
    expect(msgRes.corps['body']).toBe('');
    const pjs = msgRes.corps['attachments'] as Array<{ id: string; is_image: boolean; url: string }>;
    expect(pjs).toHaveLength(1);
    expect(pjs[0]?.is_image).toBe(true);

    // Bob (co-membre) peut lire l'image ; Charlie (hors groupe) reçoit 404.
    const url = pjs[0]?.url ?? '';
    const getBob = await bob.client.get(url);
    expect(getBob.statut).toBe(200);
    expect(getBob.entetes['content-type']).toContain('image/png');
    expect(getBob.entetes['x-content-type-options']).toBe('nosniff');
    expect(getBob.entetes['content-disposition']).toContain('inline');

    const getCharlie = await charlie.client.get(url);
    expect(getCharlie.statut).toBe(404);

    // Faux MIME (texte brut déguisé en PNG) refusé (400).
    const fauxMime = await alice.client.post(`/api/groupes/${g.groupId}/fils/${filId}/messages`, {
      body: 'Pièce invalide',
      attachments: [
        {
          filename: 'faux.png',
          mime: 'image/png',
          data_base64: Buffer.from('pas un png').toString('base64'),
        },
      ],
    });
    expect(fauxMime.statut).toBe(400);

    // Suppression du message -> pièce jointe inaccessible (404).
    const msgId = msgRes.corps['id'] as string;
    await alice.client.delete(`/api/groupes/${g.groupId}/fils/${filId}/messages/${msgId}`);
    const apresSuppr = await bob.client.get(url);
    expect(apresSuppr.statut).toBe(404);
  });

  it('message direct 1-à-1 : document PDF en téléchargement et cloisonnement', async () => {
    const convRes = await alice.client.post('/api/moi/conversations/direct', { recipient_user_id: bob.userId });
    expect([200, 201]).toContain(convRes.statut);
    const convId = convRes.corps['conversation_id'] as string;

    const dmRes = await alice.client.post(`/api/moi/conversations/direct/${convId}/messages`, {
      body: 'Voici le programme',
      attachments: [{ filename: 'programme.pdf', mime: 'application/pdf', data_base64: PDF_MINIMAL_B64 }],
    });
    expect(dmRes.statut).toBe(201);
    const pjs = dmRes.corps['attachments'] as Array<{ id: string; is_image: boolean; url: string }>;
    expect(pjs).toHaveLength(1);
    expect(pjs[0]?.is_image).toBe(false);

    const url = pjs[0]?.url ?? '';
    const getBob = await bob.client.get(url);
    expect(getBob.statut).toBe(200);
    expect(getBob.entetes['content-type']).toContain('application/pdf');
    expect(getBob.entetes['content-disposition']).toContain('attachment');

    const getCharlie = await charlie.client.get(url);
    expect(getCharlie.statut).toBe(404);
  });
});
