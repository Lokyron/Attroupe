import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Decor } from '../fixtures/comptes.js';
import { decor, groupe, type Personne, personne } from '../fixtures/groupes.js';

describe('carte des connaissances et connexions croisées (API)', () => {
  let d: Decor;
  let theo: Personne;
  let lucas: Personne;
  let antoine: Personne;
  let zoe: Personne;
  let g1Id: string;
  let g2Id: string;
  let g3Id: string;

  beforeEach(async () => {
    d = decor();
    theo = await personne(d, 'theo_cc');
    lucas = await personne(d, 'lucas_cc');
    antoine = await personne(d, 'antoine_cc');
    zoe = await personne(d, 'zoe_cc');

    const g1 = await groupe(d, 'Coloc', [
      { personne: theo, role: 'admin' },
      { personne: lucas, role: 'member' },
    ]);
    const g2 = await groupe(d, 'Rando', [
      { personne: theo, role: 'admin' },
      { personne: antoine, role: 'member' },
    ]);
    // Groupe tiers où Théo n'est PAS membre, mais Lucas, Antoine et Zoé y sont.
    const g3 = await groupe(d, 'Cercle Secret', [
      { personne: lucas, role: 'admin' },
      { personne: antoine, role: 'member' },
      { personne: zoe, role: 'member' },
    ]);
    g1Id = g1.groupId;
    g2Id = g2.groupId;
    g3Id = g3.groupId;
  });

  afterEach(() => d.nettoyer());

  it('liste uniquement les connaissances directes et détecte les connexions croisées sans fuite du groupe tiers', async () => {
    const r = await theo.client.get('/api/moi/connaissances');
    expect(r.statut).toBe(200);

    const connaissances = r.corps['connaissances'] as Array<{
      user_id: string;
      groupes: Array<{ group_id: string; name: string }>;
    }>;
    const ids = connaissances.map((c) => c.user_id).sort();
    expect(ids).toEqual([lucas.userId, antoine.userId].sort());
    // Zoé (membre uniquement du groupe tiers g3) ne doit jamais apparaître.
    expect(ids).not.toContain(zoe.userId);
    // Aucune mention du groupe tiers dans la réponse brute.
    const brut = JSON.stringify(r.corps);
    expect(brut).not.toContain(g3Id);
    expect(brut).not.toContain('Cercle Secret');
    expect(brut).toContain(g1Id);
    expect(brut).toContain(g2Id);

    const croisees = r.corps['connexions_croisees'] as Array<{ user_a: string; user_b: string }>;
    const attendu = [lucas.userId, antoine.userId].sort();
    expect(croisees).toEqual([{ user_a: attendu[0], user_b: attendu[1] }]);
  });

  it('respecte la désactivation dans Mon compte de manière réciproque', async () => {
    const maj = await antoine.client.patch('/api/moi', { cross_group_links_visible: false });
    expect(maj.statut).toBe(200);
    expect(maj.corps['cross_group_links_visible']).toBe(false);

    // Théo voit toujours Antoine dans ses connaissances directes (groupe Rando), mais plus la connexion croisée avec Lucas.
    const pourTheo = await theo.client.get('/api/moi/connaissances');
    expect(pourTheo.statut).toBe(200);
    expect((pourTheo.corps['connaissances'] as Array<{ user_id: string }>).map((c) => c.user_id)).toContain(
      antoine.userId,
    );
    expect(pourTheo.corps['connexions_croisees']).toEqual([]);

    // Réciprocité : Antoine ne voit plus non plus de connexions croisées.
    const pourAntoine = await antoine.client.get('/api/moi/connaissances');
    expect(pourAntoine.statut).toBe(200);
    expect(pourAntoine.corps['connexions_croisees']).toEqual([]);

    // Réactivation : le lien revient.
    const re = await antoine.client.patch('/api/moi', { cross_group_links_visible: true });
    expect(re.statut).toBe(200);
    const apresRe = await theo.client.get('/api/moi/connaissances');
    expect((apresRe.corps['connexions_croisees'] as unknown[]).length).toBe(1);
  });

  it('ignore un groupe tiers supprimé', async () => {
    d.sql.prepare("UPDATE groups SET deleted_at = '2026-12-01T00:00:00Z' WHERE id = ?").run(g3Id);
    const r = await theo.client.get('/api/moi/connaissances');
    expect(r.statut).toBe(200);
    expect(r.corps['connexions_croisees']).toEqual([]);
  });
});
