import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Decor } from '../fixtures/comptes.js';
import { decor, groupe, personne, type GroupeAmorce, type Personne } from '../fixtures/groupes.js';

// Invitations par LOT d'adresses e-mail : même chemin que l'invitation seule, réponse strictement neutre (ADR-0009 §7),
// et cadence par cible inviolée (un lot ne contourne pas le seuil anti-harcèlement).
describe('invitations par lot', () => {
  let d: Decor;
  let alice: Personne; // administratrice
  let g: GroupeAmorce;
  beforeEach(async () => {
    d = decor();
    alice = await personne(d, 'alice_m');
    g = await groupe(d, 'Les potes', [{ personne: alice, role: 'admin' }]);
  });
  afterEach(() => d.nettoyer());

  const inviter = (corps: unknown): ReturnType<Personne['client']['post']> => alice.client.post(`/api/groupes/${g.groupId}/invitations`, corps);
  const adresses = (n: number, prefixe = 'ami'): string[] => Array.from({ length: n }, (_, i) => `${prefixe}${String(i)}@exemple.test`);
  const emails = (): string[] =>
    (d.sql.prepare("SELECT email FROM invitations WHERE group_id = ? AND status = 'pending' ORDER BY created_at, rowid").all(g.groupId) as Array<{ email: string }>).map((l) => l.email);
  const total = (): number => d.sql.prepare('SELECT count(*) FROM invitations WHERE group_id = ?').pluck().get(g.groupId) as number;
  const enFile = (): number => d.sql.prepare("SELECT count(*) FROM email_outbox WHERE template_key = 'invitation_groupe'").pluck().get() as number;

  it('un lot de N adresses crée N invitations en attente et met N e-mails en file', async () => {
    const liste = adresses(5);
    const r = await inviter({ emails: liste, message: 'Venez !', role: 'admin' });
    expect(r.statut).toBe(202);
    expect(r.corps).toEqual({ ok: true });
    expect(emails()).toEqual(liste);
    expect(enFile()).toBe(5);
    expect(d.sql.prepare("SELECT DISTINCT role, message FROM invitations WHERE group_id = ?").all(g.groupId)).toEqual([{ role: 'admin', message: 'Venez !' }]);
  });

  it('les doublons du lot (casse et espaces compris) ne donnent qu’une invitation', async () => {
    const r = await inviter({ emails: ['Ami@Exemple.test', ' ami@exemple.test ', 'AMI@EXEMPLE.TEST', 'autre@exemple.test'] });
    expect(r.statut).toBe(202);
    expect(emails()).toEqual(['ami@exemple.test', 'autre@exemple.test']);
    expect(enFile()).toBe(2);
  });

  it('une adresse déjà en attente est ignorée sans empêcher les autres', async () => {
    await inviter({ email: 'ami0@exemple.test' });
    const r = await inviter({ emails: ['ami0@exemple.test', 'ami1@exemple.test', 'ami2@exemple.test'] });
    expect(r.statut).toBe(202);
    expect(r.corps).toEqual({ ok: true });
    expect(emails().sort()).toEqual(['ami0@exemple.test', 'ami1@exemple.test', 'ami2@exemple.test']);
    expect(enFile()).toBe(3);
  });

  it('refuse en bloc : tableau vide, 21 adresses, adresse invalide, email + emails, champ inconnu', async () => {
    const refus: unknown[] = [
      { emails: [] },
      { emails: adresses(21) },
      { emails: ['ok@exemple.test', 'pas-une-adresse'] },
      { emails: ['ok@exemple.test'], email: 'autre@exemple.test' },
      { emails: ['ok@exemple.test'], username: 'bob_m' },
      { emails: ['ok@exemple.test'], group_id: 'autre' },
      { emails: 'ok@exemple.test' },
    ];
    for (const corps of refus) {
      d.temps.avancer(16 * 60_000); // un corps refusé consomme aussi de la cadence : on laisse la fenêtre se vider
      expect((await inviter(corps)).statut).toBe(400);
    }
    expect(total()).toBe(0);
    expect(enFile()).toBe(0);
  });

  it('accepte exactement 20 adresses', async () => {
    expect((await inviter({ emails: adresses(20) })).statut).toBe(202);
    expect(emails()).toHaveLength(20);
  });

  it('un lot invalide ne coûte pas de cadence par cible : le lot corrigé passe aussitôt', async () => {
    const valides = adresses(20, 'a');
    const fautif = [...valides.slice(0, 19), 'pas-une-adresse'];
    expect((await inviter({ emails: fautif })).statut).toBe(400);
    // Sans avancer l'horloge : ni le compte (20 + 20 > 30), ni les adresses valides du lot ne sont pénalisés.
    expect((await inviter({ emails: valides })).statut).toBe(202);
    expect(emails()).toHaveLength(20);
  });

  it('la réponse est identique que les adresses soient inconnues, membres, déjà invitées ou comptes non membres', async () => {
    const membre = await personne(d, 'membre_m');
    d.sql.prepare("INSERT INTO memberships (id, group_id, user_id, role, joined_at, created_at, updated_at) VALUES (?, ?, ?, 'member', ?, ?, ?)").run('m-test', g.groupId, membre.userId, '2026-11-15T12:00:00Z', '2026-11-15T12:00:00Z', '2026-11-15T12:00:00Z');
    const compte = await personne(d, 'compte_m');
    expect((await inviter({ emails: ['deja@exemple.test'] })).statut).toBe(202);
    const melange = await inviter({ emails: [membre.email, 'deja@exemple.test', compte.email, 'fantome@exemple.test'] });
    d.temps.avancer(16 * 60_000);
    const inconnus = await inviter({ emails: adresses(4, 'inconnu') });
    expect({ statut: melange.statut, corps: melange.corps }).toEqual({ statut: inconnus.statut, corps: inconnus.corps });
    expect(melange.corps).toEqual({ ok: true });
  });

  describe('cadence', () => {
    it('un lot consomme une unité par adresse sur le compte : au-delà de 30, 429 avec Retry-After et rien n’est créé', async () => {
      expect((await inviter({ emails: adresses(20, 'a') })).statut).toBe(202);
      expect((await inviter({ emails: adresses(10, 'b') })).statut).toBe(202); // 30 unités : seuil atteint, pas dépassé
      expect(total()).toBe(30);
      const r = await inviter({ emails: adresses(1, 'c') });
      expect(r.statut).toBe(429);
      expect(Number(r.entetes['retry-after'])).toBeGreaterThan(0);
      expect(total()).toBe(30);
    });

    it('un lot qui dépasserait le seuil est refusé en entier, sans rien créer ni mettre en file', async () => {
      expect((await inviter({ emails: adresses(20, 'a') })).statut).toBe(202);
      const avant = { invitations: total(), file: enFile() };
      const r = await inviter({ emails: adresses(11, 'b') }); // 20 + 11 > 30
      expect(r.statut).toBe(429);
      expect(Number(r.entetes['retry-after'])).toBeGreaterThan(0);
      expect({ invitations: total(), file: enFile() }).toEqual(avant);
    });

    it('les doublons du lot ne consomment qu’une unité', async () => {
      expect((await inviter({ emails: Array.from({ length: 20 }, () => 'meme@exemple.test') })).statut).toBe(202);
      // 1 unité consommée : il en reste 29 pour d'autres adresses.
      expect((await inviter({ emails: adresses(20, 'a') })).statut).toBe(202);
      expect((await inviter({ emails: adresses(9, 'b') })).statut).toBe(202);
      expect((await inviter({ emails: adresses(1, 'c') })).statut).toBe(429);
    });

    it('le seuil par cible tient : trois invitations d’une même adresse, par lots ou à l’unité, la quatrième est refusée', async () => {
      const codes: number[] = [];
      const corps: unknown[] = [
        { emails: ['victime@exemple.test', 'autre1@exemple.test'] },
        { email: 'victime@exemple.test' },
        { emails: ['VICTIME@exemple.test'] },
        { emails: ['victime@exemple.test', 'autre2@exemple.test'] },
      ];
      for (const c of corps) {
        d.temps.avancer(1000);
        codes.push((await inviter(c)).statut);
      }
      expect(codes).toEqual([202, 202, 202, 429]);
      // Le lot refusé n'a rien créé, y compris pour son autre adresse.
      expect(emails()).not.toContain('autre2@exemple.test');
    });

    it('le seuil par cible tient aussi quand la même adresse est visée par trois lots', async () => {
      const codes: number[] = [];
      for (let i = 0; i < 4; i++) {
        d.temps.avancer(1000);
        codes.push((await inviter({ emails: ['victime@exemple.test', `x${String(i)}@exemple.test`] })).statut);
      }
      expect(codes).toEqual([202, 202, 202, 429]);
    });
  });
});
