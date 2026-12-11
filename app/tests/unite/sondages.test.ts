import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { creerScope } from '../../server/db/scope.js';
import {
  calculerCompteurs,
  classerOptions,
  comparerOptions,
  memeCreneauOption,
  memeOption,
  optionGagnante,
  optionsOntDoublon,
  sondageOuvert,
} from '../../server/domain/sondages.js';
import type { Contexte } from '../../server/http/contexte.js';
import {
  ajouterOption,
  annulerSondage,
  convertirSondage,
  creerSondage,
  detailSondage,
  listerSondages,
  modifierSondage,
  retirerOption,
  voterSondage,
} from '../../server/services/sondages.js';
import { JOURNAL_SILENCIEUX } from '../../server/http/middleware/journal.js';
import { DiffuseurTempsReel } from '../../server/services/temps-reel.js';
import { envValide } from '../fixtures/env.js';
import { baseTemporaire, deuxGroupes, type BaseTemporaire, type DeuxGroupes } from '../fixtures/base.js';

describe('calculerCompteurs (pondération : oui = 2, peut-être = 1, non = 0)', () => {
  it('retourne zéro partout sans vote', () => {
    expect(calculerCompteurs([])).toEqual({ yes: 0, maybe: 0, no: 0, score: 0 });
  });

  it('additionne les oui (×2), les peut-être (×1) et ignore les non dans le score', () => {
    expect(calculerCompteurs(['yes', 'yes', 'maybe', 'no', 'no'])).toEqual({
      yes: 2,
      maybe: 1,
      no: 2,
      score: 5,
    });
    expect(calculerCompteurs([{ value: 'maybe' }, { value: 'yes' }, { value: 'no' }])).toEqual({
      yes: 1,
      maybe: 1,
      no: 1,
      score: 3,
    });
  });
});

describe('départage déterministe des options (classerOptions / optionGagnante)', () => {
  it('retourne null quand il n’y a aucune option', () => {
    expect(optionGagnante([])).toBeNull();
  });

  it('1. classe d’abord par score décroissant', () => {
    const a = { id: 'opt-a', position: 1, compteurs: { yes: 1, score: 2 } };
    const b = { id: 'opt-b', position: 2, compteurs: { yes: 2, score: 4 } };
    const c = { id: 'opt-c', position: 3, compteurs: { yes: 1, score: 3 } };
    expect(classerOptions([a, b, c]).map((o) => o.id)).toEqual(['opt-b', 'opt-c', 'opt-a']);
    expect(optionGagnante([a, b, c])?.id).toBe('opt-b');
  });

  it('2. à score égal, départage par nombre de « oui » décroissant (1 oui bat 2 peut-être)', () => {
    const deuxPeutEtre = { id: 'opt-1', position: 1, compteurs: calculerCompteurs(['maybe', 'maybe']) };
    const unOui = { id: 'opt-2', position: 2, compteurs: calculerCompteurs(['yes', 'no']) };
    expect(deuxPeutEtre.compteurs.score).toBe(2);
    expect(unOui.compteurs.score).toBe(2);
    expect(classerOptions([deuxPeutEtre, unOui]).map((o) => o.id)).toEqual(['opt-2', 'opt-1']);
    expect(optionGagnante([deuxPeutEtre, unOui])?.id).toBe('opt-2');
  });

  it('3. à score et nombre de « oui » égaux, départage par position croissante', () => {
    const tardive = { id: 'opt-a', position: 5, compteurs: { yes: 2, score: 4 } };
    const premiere = { id: 'opt-z', position: 1, compteurs: { yes: 2, score: 4 } };
    expect(classerOptions([tardive, premiere]).map((o) => o.id)).toEqual(['opt-z', 'opt-a']);
  });

  it('4. à score, nombre de « oui » et position égaux, départage par identifiant lexicographique croissant', () => {
    const b = { id: 'opt-b', position: 1, compteurs: { yes: 1, score: 2 } };
    const a = { id: 'opt-a', position: 1, compteurs: { yes: 1, score: 2 } };
    expect(classerOptions([b, a]).map((o) => o.id)).toEqual(['opt-a', 'opt-b']);
    expect(comparerOptions(a, a)).toBe(0);
  });
});

describe('détection des doublons d’options', () => {
  it('distingue des créneaux de début ou de fin différents', () => {
    expect(
      optionsOntDoublon([
        { all_day: false, starts_at: '2027-04-10T18:00:00Z', ends_at: null },
        { all_day: false, starts_at: '2027-04-10T18:00:00Z', ends_at: '2027-04-10T22:00:00Z' },
        { all_day: true, starts_at: '2027-04-10', ends_at: null },
      ]),
    ).toBe(false);
  });

  it('détecte deux options ayant le même triplet (all_day, starts_at, ends_at)', () => {
    expect(
      optionsOntDoublon([
        { all_day: false, starts_at: '2027-04-10T18:00:00Z', ends_at: null },
        { all_day: false, starts_at: '2027-04-11T18:00:00Z', ends_at: null },
        { all_day: false, starts_at: '2027-04-10T18:00:00Z', ends_at: undefined },
      ]),
    ).toBe(true);
    expect(
      memeCreneauOption(
        { all_day: true, starts_at: '2027-04-10', ends_at: '2027-04-12' },
        { all_day: true, starts_at: '2027-04-10', ends_at: '2027-04-12' },
      ),
    ).toBe(true);
  });

  it('détecte les doublons de libellés de choix libres (casse et espaces ignorés)', () => {
    expect(optionsOntDoublon([{ label: 'Chez Marco' }, { label: 'Sushi Bar' }])).toBe(false);
    expect(optionsOntDoublon([{ label: 'Chez Marco' }, { label: '  chez marco  ' }])).toBe(true);
    expect(memeOption({ label: 'Pizza' }, { label: 'PIZZA ' })).toBe(true);
    expect(memeOption({ label: 'Pizza' }, { label: 'Ramen' })).toBe(false);
  });
});

describe('sondageOuvert', () => {
  const maintenant = '2027-04-01T12:00:00Z';

  it('est ouvert si status = open et closes_at est null ou futur', () => {
    expect(sondageOuvert({ status: 'open', closes_at: null }, maintenant)).toBe(true);
    expect(sondageOuvert({ status: 'open', closes_at: '2027-04-01T12:00:01Z' }, maintenant)).toBe(true);
  });

  it('est fermé dès que closes_at <= maintenant ou que status !== open', () => {
    expect(sondageOuvert({ status: 'open', closes_at: maintenant }, maintenant)).toBe(false);
    expect(sondageOuvert({ status: 'open', closes_at: '2027-04-01T11:59:59Z' }, maintenant)).toBe(false);
    expect(sondageOuvert({ status: 'closed', closes_at: null }, maintenant)).toBe(false);
    expect(sondageOuvert({ status: 'converted', closes_at: null }, maintenant)).toBe(false);
    expect(sondageOuvert({ status: 'cancelled', closes_at: null }, maintenant)).toBe(false);
  });
});

describe('service et requêtes des sondages (parcours complet en base)', () => {
  let t: BaseTemporaire;
  let d: DeuxGroupes;
  let instantCourant: Date;
  let contexte: Contexte;

  beforeEach(() => {
    t = baseTemporaire();
    d = deuxGroupes(t.base);
    instantCourant = new Date('2027-04-01T10:00:00Z');
    contexte = {
      base: t.base,
      env: envValide({ ATTROUPE_BASE_URL: 'https://attroupe.exemple.test' }),
      journal: JOURNAL_SILENCIEUX,
      horloge: () => instantCourant,
      diffuseur: new DiffuseurTempsReel({ horloge: () => instantCourant }),
    } as unknown as Contexte;
  });
  afterEach(() => t.nettoyer());

  it('crée un sondage, gère les votes de 3 membres, départage et convertit en événement avec fil et trace bidirectionnelle', () => {
    const T0 = '2027-04-01T10:00:00Z';
    t.sql
      .prepare('INSERT INTO users (id, email, username, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run('u2', 'bob2@exemple.test', 'bob2', 'Bob', T0, T0);
    t.sql
      .prepare('INSERT INTO memberships (id, group_id, user_id, role, status, joined_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('m2', d.a.groupId, 'u2', 'member', 'active', T0, T0, T0);
    t.sql
      .prepare('INSERT INTO users (id, email, username, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run('u3', 'carole@exemple.test', 'carole', 'Carole', T0, T0);
    t.sql
      .prepare('INSERT INTO memberships (id, group_id, user_id, role, status, joined_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('m3', d.a.groupId, 'u3', 'member', 'active', T0, T0, T0);

    const scopeAlice = d.scopeA;
    const scopeAutreMembre = creerScope(t.base, 'u2', d.a.groupId);
    const scopeCarole = creerScope(t.base, 'u3', d.a.groupId);

    const cree = creerSondage(contexte, scopeAlice, {
      title: 'Dîner de printemps',
      description: 'Choisissez vos disponibilités',
      closes_at: '2027-04-05T18:00:00Z',
      options: [
        { all_day: false, starts_at: '2027-04-10T19:00:00Z', ends_at: '2027-04-10T23:00:00Z' },
        { all_day: false, starts_at: '2027-04-11T19:00:00Z', ends_at: '2027-04-11T23:00:00Z' },
      ],
    });
    expect(cree.options).toHaveLength(2);

    // Ajout d'une 3e option puis retrait
    const avecTrois = ajouterOption(contexte, scopeAlice, cree.id, {
      all_day: false,
      starts_at: '2027-04-12T19:00:00Z',
      ends_at: null,
    });
    expect(avecTrois.options).toHaveLength(3);
    const opt1 = avecTrois.options[0]?.id ?? '';
    const opt2 = avecTrois.options[1]?.id ?? '';
    const opt3 = avecTrois.options[2]?.id ?? '';

    voterSondage(contexte, scopeAlice, cree.id, opt3, 'yes');
    const apresRetrait = retirerOption(contexte, scopeAlice, cree.id, opt3);
    expect(apresRetrait.options.map((o) => o.id)).toEqual([opt1, opt2]);

    // Votes des 3 membres : opt1 = maybe + maybe + yes (score 4, 1 yes) ; opt2 = yes + yes + no (score 4, 2 yes -> gagnante)
    voterSondage(contexte, scopeAlice, cree.id, opt1, 'maybe');
    voterSondage(contexte, scopeAutreMembre, cree.id, opt1, 'maybe');
    voterSondage(contexte, scopeCarole, cree.id, opt1, 'yes');

    voterSondage(contexte, scopeAlice, cree.id, opt2, 'yes');
    voterSondage(contexte, scopeAutreMembre, cree.id, opt2, 'yes');
    const detail = voterSondage(contexte, scopeCarole, cree.id, opt2, 'no');

    expect(detail.option_gagnante_id).toBe(opt2);
    expect(detail.options.find((o) => o.id === opt1)?.compteurs).toEqual({ yes: 1, maybe: 2, no: 0, score: 4 });
    expect(detail.options.find((o) => o.id === opt2)?.compteurs).toEqual({ yes: 2, maybe: 0, no: 1, score: 4 });

    // Clôture par dépassement de closes_at : vote refusé (409 sondage.ferme)
    instantCourant = new Date('2027-04-06T00:00:00Z');
    expect(() => voterSondage(contexte, scopeAlice, cree.id, opt1, 'yes')).toThrowError('sondage.ferme');

    // Conversion en événement : trace bidirectionnelle + fil créé
    const { sondage: converti, evenement } = convertirSondage(contexte, scopeAlice, cree.id, {
      location_name: 'Bistrot du coin',
    });
    expect(converti.status).toBe('converted');
    expect(converti.resulting_event_id).toBe(evenement.id);
    expect(evenement.source_date_poll_id).toBe(cree.id);
    expect(evenement.starts_at).toBe('2027-04-11T19:00:00Z');
    expect(evenement.location_name).toBe('Bistrot du coin');
    expect(typeof evenement.thread_id).toBe('string');

    // L'événement né du sondage est annoncé aux autres membres actifs du groupe, pas à l'auteure ni à l'autre groupe.
    const destinataires = t.sql.prepare("SELECT user_id FROM notifications WHERE kind = 'event_created' AND subject_id = ?").all(evenement.id) as Array<{ user_id: string }>;
    expect(destinataires.length).toBeGreaterThan(0);
    expect(destinataires.map((n) => n.user_id)).not.toContain(d.a.userId);
    expect(destinataires.map((n) => n.user_id)).not.toContain(d.b.userId);

    // Liste et refus après conversion
    expect(listerSondages(scopeAlice)).toHaveLength(1);
    expect(detailSondage(scopeAlice, cree.id).resulting_event_id).toBe(evenement.id);
    expect(() => modifierSondage(contexte, scopeAlice, cree.id, { title: 'Autre' })).toThrowError('sondage.deja_converti');
    expect(() => annulerSondage(contexte, scopeAlice, cree.id)).toThrowError('sondage.deja_converti');
    expect(() => convertirSondage(contexte, scopeAlice, cree.id, {})).toThrowError('sondage.deja_converti');
  });

  it('gère un sondage à choix libres (kind = choice) : création, doublons, votes et refus de conversion', () => {
    const T0 = '2027-04-01T10:00:00Z';
    t.sql
      .prepare('INSERT INTO users (id, email, username, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run('u2', 'bob2@exemple.test', 'bob2', 'Bob', T0, T0);
    t.sql
      .prepare('INSERT INTO memberships (id, group_id, user_id, role, status, joined_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('m2', d.a.groupId, 'u2', 'member', 'active', T0, T0, T0);

    const scopeAlice = d.scopeA;
    const scopeBob = creerScope(t.base, 'u2', d.a.groupId);

    // Cohérence type / options
    expect(() =>
      creerSondage(contexte, scopeAlice, {
        title: 'Incohérent',
        description: null,
        closes_at: null,
        kind: 'choice',
        options: [{ all_day: false, starts_at: '2027-04-10T19:00:00Z', ends_at: null }],
      }),
    ).toThrowError('requete.invalide');
    expect(() =>
      creerSondage(contexte, scopeAlice, {
        title: 'Incohérent 2',
        description: null,
        closes_at: null,
        kind: 'date',
        options: [{ label: 'Chez Marco' }],
      }),
    ).toThrowError('requete.invalide');

    const sondage = creerSondage(contexte, scopeAlice, {
      title: 'On mange où ?',
      description: 'Resto vendredi soir',
      closes_at: null,
      kind: 'choice',
      options: [{ label: '  Chez Marco  ' }, { label: 'Sushi Bar' }],
    });

    expect(sondage.kind).toBe('choice');
    expect(sondage.allow_member_options).toBe(true);
    expect(sondage.peut_gerer).toBe(true);
    expect(sondage.options.map((o) => o.label)).toEqual(['Chez Marco', 'Sushi Bar']);
    expect(sondage.options[0]?.starts_at).toBeNull();
    expect(sondage.options[0]?.ends_at).toBeNull();
    expect(sondage.options[0]?.all_day).toBe(false);

    // Ajout par un membre et détection de doublon insensible à la casse
    expect(() => ajouterOption(contexte, scopeBob, sondage.id, { label: 'chez marco' })).toThrowError('sondage.option_dupliquee');
    expect(() =>
      ajouterOption(contexte, scopeBob, sondage.id, { all_day: false, starts_at: '2027-04-10T19:00:00Z', ends_at: null }),
    ).toThrowError('requete.invalide');

    const avecRamen = ajouterOption(contexte, scopeBob, sondage.id, { label: 'Ramen' });
    expect(avecRamen.options).toHaveLength(3);
    const optRamen = avecRamen.options[2]?.id ?? '';
    const detail = voterSondage(contexte, scopeBob, sondage.id, optRamen, 'yes');
    expect(detail.option_gagnante_id).toBe(optRamen);

    // Conversion en événement impossible sur un sondage à choix libres
    expect(() => convertirSondage(contexte, scopeAlice, sondage.id, {})).toThrowError('sondage.conversion_impossible');
    expect(() => convertirSondage(contexte, scopeAlice, sondage.id, { option_id: optRamen })).toThrowError(
      'sondage.conversion_impossible',
    );

    // Retrait d'option et annulation fonctionnent sur un sondage à choix libres
    expect(retirerOption(contexte, scopeAlice, sondage.id, optRamen).options).toHaveLength(2);
    expect(annulerSondage(contexte, scopeAlice, sondage.id).status).toBe('cancelled');
  });

  it('applique allow_member_options et expose peut_gerer selon le rôle', () => {
    const T0 = '2027-04-01T10:00:00Z';
    t.sql
      .prepare('INSERT INTO users (id, email, username, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run('u2', 'bob2@exemple.test', 'bob2', 'Bob', T0, T0);
    t.sql
      .prepare('INSERT INTO memberships (id, group_id, user_id, role, status, joined_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('m2', d.a.groupId, 'u2', 'member', 'active', T0, T0, T0);
    t.sql
      .prepare('INSERT INTO users (id, email, username, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run('u3', 'carole@exemple.test', 'carole', 'Carole', T0, T0);
    t.sql
      .prepare('INSERT INTO memberships (id, group_id, user_id, role, status, joined_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('m3', d.a.groupId, 'u3', 'member', 'active', T0, T0, T0);

    const scopeAlice = d.scopeA; // admin
    const scopeBob = creerScope(t.base, 'u2', d.a.groupId); // auteur, simple membre
    const scopeCarole = creerScope(t.base, 'u3', d.a.groupId); // simple membre

    const sondage = creerSondage(contexte, scopeBob, {
      title: 'Film du soir',
      description: null,
      closes_at: null,
      kind: 'choice',
      allow_member_options: false,
      options: [{ label: 'Film A' }],
    });

    expect(sondage.allow_member_options).toBe(false);
    expect(sondage.peut_gerer).toBe(true);
    expect(detailSondage(scopeCarole, sondage.id).peut_gerer).toBe(false);
    expect(detailSondage(scopeAlice, sondage.id).peut_gerer).toBe(true);
    expect(listerSondages(scopeCarole)[0]).toMatchObject({
      id: sondage.id,
      kind: 'choice',
      allow_member_options: false,
      peut_gerer: false,
    });

    // Carole (non-auteure, non-admin) est bloquée ; Bob (auteur) et Alice (admin) peuvent ajouter.
    expect(() => ajouterOption(contexte, scopeCarole, sondage.id, { label: 'Film B' })).toThrowError('droit.auteur_requis');
    expect(ajouterOption(contexte, scopeBob, sondage.id, { label: 'Film B' }).options).toHaveLength(2);
    expect(ajouterOption(contexte, scopeAlice, sondage.id, { label: 'Film C' }).options).toHaveLength(3);

    // Ouverture aux membres par l'auteur
    const ouvert = modifierSondage(contexte, scopeBob, sondage.id, { allow_member_options: true });
    expect(ouvert.allow_member_options).toBe(true);
    expect(ajouterOption(contexte, scopeCarole, sondage.id, { label: 'Film D' }).options).toHaveLength(4);
  });
});
