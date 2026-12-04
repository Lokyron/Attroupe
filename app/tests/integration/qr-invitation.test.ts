import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { decor, inscrireEtConnecter, type Client, type Decor } from '../fixtures/comptes.js';

describe('/api/groupes/:groupId/qr-invitation et /api/invitations/qr/*', () => {
  let d: Decor;
  let alice: Client;
  let bob: Client;
  let charlie: Client;
  let anonyme: Client;
  let groupId: string;

  beforeEach(async () => {
    d = decor();
    alice = await inscrireEtConnecter(d, 'alice@exemple.test', 'alice_qr', '10.0.0.1');
    bob = await inscrireEtConnecter(d, 'bob@exemple.test', 'bob_qr', '10.0.0.2');
    charlie = await inscrireEtConnecter(d, 'charlie@exemple.test', 'charlie_qr', '10.0.0.3');
    anonyme = d.client('10.0.0.4');
    const groupe = await alice.post('/api/groupes', { name: 'Soirées QR' });
    expect(groupe.statut).toBe(201);
    groupId = groupe.corps['id'] as string;
  });

  afterEach(() => d.nettoyer());

  it('génère un QR code pour l’admin et renvoie le même tant qu’il est actif', async () => {
    const r1 = await alice.get(`/api/groupes/${groupId}/qr-invitation`);
    expect(r1.statut).toBe(200);
    const code1 = r1.corps['code'] as string;
    expect(code1).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(r1.corps['url']).toBe(`https://attroupe.test/invitation#code=${code1}`);
    expect(r1.corps['expires_at']).toBeTypeOf('string');

    const r2 = await alice.get(`/api/groupes/${groupId}/qr-invitation`);
    expect(r2.statut).toBe(200);
    expect(r2.corps).toEqual(r1.corps);
  });

  it('régénère un nouveau code et invalide l’ancien', async () => {
    const r1 = await alice.get(`/api/groupes/${groupId}/qr-invitation`);
    const ancienCode = r1.corps['code'] as string;

    const r2 = await alice.post(`/api/groupes/${groupId}/qr-invitation/regenerer`);
    expect(r2.statut).toBe(200);
    const nouveauCode = r2.corps['code'] as string;
    expect(nouveauCode).not.toBe(ancienCode);
    expect(r2.corps['url']).toBe(`https://attroupe.test/invitation#code=${nouveauCode}`);

    const apercuAncien = await anonyme.post('/api/invitations/qr/apercu', { code: ancienCode });
    expect(apercuAncien.statut).toBe(410);
    expect(apercuAncien.corps).toEqual({ error: 'invitation.revoquee' });

    const acceptAncien = await bob.post('/api/invitations/qr/acceptation', { code: ancienCode });
    expect(acceptAncien.statut).toBe(410);
    expect(acceptAncien.corps).toEqual({ error: 'invitation.revoquee' });

    const apercuNouveau = await anonyme.post('/api/invitations/qr/apercu', { code: nouveauCode });
    expect(apercuNouveau.statut).toBe(200);
    expect(apercuNouveau.corps).toEqual({ group_name: 'Soirées QR', member_count: 1 });
  });

  it('révoque le QR code actif et empêche son utilisation', async () => {
    const r1 = await alice.get(`/api/groupes/${groupId}/qr-invitation`);
    const code = r1.corps['code'] as string;

    const del = await alice.delete(`/api/groupes/${groupId}/qr-invitation`);
    expect(del.statut).toBe(200);
    expect(del.corps).toEqual({ ok: true });

    const apercu = await anonyme.post('/api/invitations/qr/apercu', { code });
    expect(apercu.statut).toBe(410);
    expect(apercu.corps).toEqual({ error: 'invitation.revoquee' });

    const accept = await bob.post('/api/invitations/qr/acceptation', { code });
    expect(accept.statut).toBe(410);
    expect(accept.corps).toEqual({ error: 'invitation.revoquee' });
  });

  it('permet l’aperçu public et l’acceptation par un utilisateur connecté comme membre', async () => {
    const qr = await alice.get(`/api/groupes/${groupId}/qr-invitation`);
    const code = qr.corps['code'] as string;

    const inconnu = await anonyme.post('/api/invitations/qr/apercu', { code: 'invalide' });
    expect(inconnu.statut).toBe(404);
    expect(inconnu.corps).toEqual({ error: 'invitation.introuvable' });

    const apercu = await anonyme.post('/api/invitations/qr/apercu', { code });
    expect(apercu.statut).toBe(200);
    expect(apercu.corps).toEqual({ group_name: 'Soirées QR', member_count: 1 });

    const sansSession = await anonyme.post('/api/invitations/qr/acceptation', { code });
    expect(sansSession.statut).toBe(401);
    expect(sansSession.corps).toEqual({ error: 'session.requise' });

    const accept = await bob.post('/api/invitations/qr/acceptation', { code });
    expect(accept.statut).toBe(200);
    expect(accept.corps).toEqual({ ok: true, group_id: groupId });

    const detailBob = await bob.get(`/api/groupes/${groupId}`);
    expect(detailBob.statut).toBe(200);
    expect(detailBob.corps['mon_role']).toBe('member');

    const dejaMembre = await bob.post('/api/invitations/qr/acceptation', { code });
    expect(dejaMembre.statut).toBe(409);
    expect(dejaMembre.corps).toEqual({ error: 'membre.deja' });
  });

  it('refuse les routes QR admin à un simple membre (403) et à un étranger au groupe (404)', async () => {
    const qr = await alice.get(`/api/groupes/${groupId}/qr-invitation`);
    const code = qr.corps['code'] as string;
    const accept = await bob.post('/api/invitations/qr/acceptation', { code });
    expect(accept.statut).toBe(200);

    // Simple membre : 403
    expect((await bob.get(`/api/groupes/${groupId}/qr-invitation`)).statut).toBe(403);
    expect((await bob.post(`/api/groupes/${groupId}/qr-invitation/regenerer`)).statut).toBe(403);
    expect((await bob.delete(`/api/groupes/${groupId}/qr-invitation`)).statut).toBe(403);

    // Étranger au groupe : 404
    expect((await charlie.get(`/api/groupes/${groupId}/qr-invitation`)).statut).toBe(404);
    expect((await charlie.post(`/api/groupes/${groupId}/qr-invitation/regenerer`)).statut).toBe(404);
    expect((await charlie.delete(`/api/groupes/${groupId}/qr-invitation`)).statut).toBe(404);
  });

  it('notifie les membres existants (member_joined) à l’acceptation du QR code, sans notifier le nouvel arrivant ni un autre groupe', async () => {
    const autreGroupe = await charlie.post('/api/groupes', { name: 'Autre groupe' });
    expect(autreGroupe.statut).toBe(201);

    const qr = await alice.get(`/api/groupes/${groupId}/qr-invitation`);
    const code = qr.corps['code'] as string;

    const accept = await bob.post('/api/invitations/qr/acceptation', { code });
    expect(accept.statut).toBe(200);

    const notifsAlice = (await alice.get('/api/moi/notifications')).corps['notifications'] as Array<{
      kind: string;
      group_id: string | null;
      subject_type: string | null;
      subject_id: string | null;
      payload: Record<string, unknown>;
    }>;
    expect(notifsAlice).toHaveLength(1);
    expect(notifsAlice[0]).toMatchObject({
      kind: 'member_joined',
      group_id: groupId,
      subject_type: 'group',
      subject_id: groupId,
      payload: { group_id: groupId, actor_name: 'bob_qr' },
    });

    const notifsBob = (await bob.get('/api/moi/notifications')).corps['notifications'] as unknown[];
    expect(notifsBob).toEqual([]);

    const notifsCharlie = (await charlie.get('/api/moi/notifications')).corps['notifications'] as unknown[];
    expect(notifsCharlie).toEqual([]);
  });
});
