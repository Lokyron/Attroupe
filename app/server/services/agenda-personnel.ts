import type { PorteeUtilisateur } from '../db/portee-utilisateur.js';
import {
  creerCreneauPersonnel,
  lireCreneauPersonnel,
  listerCreneauxPersonnels,
  listerDisponibilitesGroupe,
  listerEvenementsGroupesActifs,
  modifierCreneauPersonnel,
  realignerPartagesSurReglage,
  supprimerCreneauPersonnel,
  type ChampsCreneauPersonnel,
  type CreneauPersonnel,
  type DisponibiliteMembre,
  type ModificationCreneauPersonnel,
} from '../db/queries/agenda-personnel.js';
import { lireProfil, modifierProfil, type ModificationProfil, type Profil } from '../db/queries/comptes.js';
import { lireDetailsImportes } from '../db/queries/agenda-externe.js';
import type { GroupScope } from '../db/scope.js';
import { champsHoraireInvalides } from '../domain/evenements.js';
import { ErreurHttp } from '../http/erreurs.js';
import type { Journal } from '../http/middleware/journal.js';

// Cas d'usage de l'agenda personnel et du partage de disponibilités (lot 8, modèle §3.6, architecture §6 et §10).
// Cloisonnement strict :
//  - un créneau personnel appartient à un compte (`PorteeUtilisateur`) : l'identifiant d'un autre compte renvoie 404 `agenda.introuvable` ;
//  - la visibilité se règle une fois par compte (`users.personal_agenda_visibility`, ADR-0017) et plafonne tout partage à la lecture ;
//  - les disponibilités lues dans un groupe (`GroupScope`) ne sélectionnent jamais les textes privés quand la visibilité effective est `'busy'`.

export type CreneauPersonnelPublic = Omit<CreneauPersonnel, 'all_day'> & { readonly all_day: boolean };

export type DisponibilitePublique =
  | (Omit<Extract<DisponibiliteMembre, { visibility: 'busy' }>, 'all_day'> & { readonly all_day: boolean })
  | (Omit<Extract<DisponibiliteMembre, { visibility: 'details' }>, 'all_day'> & { readonly all_day: boolean });

function publierCreneau(creneau: CreneauPersonnel): CreneauPersonnelPublic {
  return { ...creneau, all_day: creneau.all_day === 1 };
}

function publierDisponibilite(dispo: DisponibiliteMembre): DisponibilitePublique {
  return { ...dispo, all_day: dispo.all_day === 1 };
}

function trouverCreneau(portee: PorteeUtilisateur, creneauId: string): CreneauPersonnel {
  const creneau = lireCreneauPersonnel(portee, creneauId);
  if (creneau === undefined) throw new ErreurHttp(404, 'agenda.introuvable');
  return creneau;
}

/**
 * Agenda du PROPRIÉTAIRE : les créneaux importés reviennent avec leurs titre, description et lieu déchiffrés (ADR-0013, révision du
 * 2026-11-18). Un blob illisible (clé maîtresse changée) laisse le créneau sans texte et est compté dans le journal : jamais d'exception.
 */
export function listerMonAgenda(
  portee: PorteeUtilisateur,
  fenetre: { readonly du?: string | undefined; readonly au?: string | undefined } | undefined,
  cleChiffrement: string,
  journal: Journal,
): CreneauPersonnelPublic[] {
  const creneaux = listerCreneauxPersonnels(portee, fenetre);
  const { details, illisibles } = creneaux.some((c) => c.calendar_source_id !== null)
    ? lireDetailsImportes(portee, cleChiffrement)
    : { details: new Map<string, never>(), illisibles: 0 };
  if (illisibles > 0) journal.warn('agenda.details_illisibles', { illisibles });
  return creneaux.map((c) => {
    const lus = c.calendar_source_id === null ? undefined : details.get(c.id);
    return publierCreneau(
      lus === undefined ? c : { ...c, title: lus.titre ?? '', description: lus.description ?? null, location_name: lus.lieu ?? null },
    );
  });
}

export function creerDansMonAgenda(
  portee: PorteeUtilisateur,
  champs: ChampsCreneauPersonnel,
): CreneauPersonnelPublic {
  return publierCreneau(creerCreneauPersonnel(portee, champs));
}

export function modifierDansMonAgenda(
  portee: PorteeUtilisateur,
  creneauId: string,
  champs: ModificationCreneauPersonnel,
): CreneauPersonnelPublic {
  const existant = trouverCreneau(portee, creneauId);
  if (existant.calendar_source_id !== null) throw new ErreurHttp(409, 'agenda.creneau_importe');
  const horaire = {
    all_day: champs.all_day ?? existant.all_day === 1,
    starts_at: champs.starts_at ?? existant.starts_at,
    ends_at: champs.ends_at === undefined ? existant.ends_at : champs.ends_at,
  };
  const invalides = champsHoraireInvalides(horaire);
  if (invalides.length > 0) throw new ErreurHttp(400, 'requete.invalide', undefined, invalides);
  if (!modifierCreneauPersonnel(portee, existant.id, champs)) throw new ErreurHttp(404, 'agenda.introuvable');
  return publierCreneau(trouverCreneau(portee, existant.id));
}

export function supprimerDeMonAgenda(portee: PorteeUtilisateur, creneauId: string): void {
  // Un créneau importé renaîtrait à la synchronisation suivante : on supprime la source, pas le créneau.
  if (trouverCreneau(portee, creneauId).calendar_source_id !== null) throw new ErreurHttp(409, 'agenda.creneau_importe');
  if (!supprimerCreneauPersonnel(portee, creneauId)) throw new ErreurHttp(404, 'agenda.introuvable');
}

/**
 * Enregistre le profil du compte. Quand le réglage de visibilité de l'agenda est fourni, les partages existants sont réalignés dans la
 * MÊME transaction (ADR-0017, décision 5) : élargir le réglage prend effet sur les créneaux déjà en base, abaisser ne supprime rien.
 */
export function modifierMonProfil(portee: PorteeUtilisateur, champs: ModificationProfil, maintenant: string): Profil {
  portee.transaction(() => {
    modifierProfil(portee, champs, maintenant);
    if (champs.personal_agenda_visibility !== undefined) realignerPartagesSurReglage(portee);
  });
  return lireProfil(portee);
}

export function disponibilitesDuGroupe(
  scope: GroupScope,
  fenetre: { readonly du: string; readonly au?: string | undefined },
): DisponibilitePublique[] {
  return listerDisponibilitesGroupe(scope, fenetre).map(publierDisponibilite);
}

export interface ConflitHoraire {
  readonly id: string;
  readonly kind: 'personal' | 'group';
  readonly title: string;
  readonly starts_at: string;
  readonly ends_at: string | null;
  readonly all_day: boolean;
  readonly time_zone: string;
  readonly group_id: string | null;
  readonly group_name: string | null;
}

interface IntervalleNormalise {
  readonly debut: string;
  readonly fin: string;
  readonly point: boolean;
}

function normaliserIntervalle(startsAt: string, endsAt: string | null, allDay: boolean): IntervalleNormalise {
  if (allDay) {
    const d = startsAt.slice(0, 10);
    const f = (endsAt ?? startsAt).slice(0, 10);
    return { debut: `${d}T00:00:00Z`, fin: `${f}T23:59:59Z`, point: false };
  }
  return {
    debut: startsAt,
    fin: endsAt ?? startsAt,
    point: endsAt === null || endsAt === startsAt,
  };
}

function intervallesChevauchent(a: IntervalleNormalise, b: IntervalleNormalise): boolean {
  if (a.point && b.point) return a.debut === b.debut;
  if (a.point) return b.debut <= a.debut && a.debut < b.fin;
  if (b.point) return a.debut <= b.debut && b.debut < a.fin;
  return a.debut < b.fin && b.debut < a.fin;
}

export function detecterConflitsHoraires(
  portee: PorteeUtilisateur,
  params: {
    readonly starts_at: string;
    readonly ends_at?: string | undefined;
    readonly all_day: boolean;
    readonly exclude_id?: string | undefined;
  },
  cleChiffrement: string,
  journal: Journal,
): ConflitHoraire[] {
  const horaire = {
    all_day: params.all_day,
    starts_at: params.starts_at,
    ends_at: params.ends_at ?? null,
  };
  const invalides = champsHoraireInvalides(horaire);
  if (invalides.length > 0) throw new ErreurHttp(400, 'requete.invalide', undefined, invalides);

  const cible = normaliserIntervalle(horaire.starts_at, horaire.ends_at, horaire.all_day);
  const fenetre = {
    du: cible.debut.slice(0, 10),
    au: cible.fin.slice(0, 10),
  };

  const conflits: ConflitHoraire[] = [];

  for (const c of listerMonAgenda(portee, fenetre, cleChiffrement, journal)) {
    if (params.exclude_id !== undefined && c.id === params.exclude_id) continue;
    const iv = normaliserIntervalle(c.starts_at, c.ends_at, c.all_day);
    if (intervallesChevauchent(cible, iv)) {
      conflits.push({
        id: c.id,
        kind: 'personal',
        title: c.title,
        starts_at: c.starts_at,
        ends_at: c.ends_at,
        all_day: c.all_day,
        time_zone: c.time_zone,
        group_id: null,
        group_name: null,
      });
    }
  }

  for (const ev of listerEvenementsGroupesActifs(portee)) {
    if (params.exclude_id !== undefined && ev.id === params.exclude_id) continue;
    const allDay = ev.all_day === 1;
    const iv = normaliserIntervalle(ev.starts_at, ev.ends_at, allDay);
    if (intervallesChevauchent(cible, iv)) {
      conflits.push({
        id: ev.id,
        kind: 'group',
        title: ev.title,
        starts_at: ev.starts_at,
        ends_at: ev.ends_at,
        all_day: allDay,
        time_zone: ev.time_zone,
        group_id: ev.group_id,
        group_name: ev.group_name,
      });
    }
  }

  return conflits.sort((x, y) => (x.starts_at < y.starts_at ? -1 : x.starts_at > y.starts_at ? 1 : 0));
}
