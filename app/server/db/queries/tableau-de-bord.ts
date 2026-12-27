import { type Base } from '../base.js';
import { type PorteeUtilisateur } from '../portee-utilisateur.js';
import { creerScope, ErreurAppartenance } from '../scope.js';
import { calculerSoldesParDevise } from '../../domain/soldes.js';
import { construireUrlMediaSignee } from '../../domain/immich.js';
import { JOUR_MS, plus, versInstant } from '../../domain/instant.js';
import { listerCreneauxPersonnels, type CreneauPersonnel } from './agenda-personnel.js';
import { listerDepenses, listerRemboursements, type DepenseAvecParts } from './depenses.js';
import { listerEvenements, lirePresences, maPresence, statistiquesGroupeMembre, type Evenement, type Presence } from './evenements.js';
import { lireConfigImmich, listerAlbums, listerAssetsAlbum } from './immich.js';
import { listerMembres } from './membres.js';
import { mesGroupes } from './transverse.js';

// Tableau de bord multi-groupes de l'utilisateur connecté.
// Agrège, pour chaque groupe où le compte est membre actif (via `mesGroupes(portee)` + `creerScope`),
// les événements à venir, dépenses récentes, soldes nets non nuls, photos récentes (URL signées)
// ainsi que les créneaux personnels à venir.

const HORIZON_JOURS = 90;
const MAX_EVENEMENTS_GROUPE = 12;
const MAX_EVENEMENTS_PERSO = 8;
const MAX_EVENEMENTS_FENETRE = 200;
const MAX_DEPENSES = 8;
const MAX_PHOTOS = 12;

export interface GroupeTableauDeBord {
  readonly group_id: string;
  readonly name: string;
  readonly role: 'admin' | 'member';
  readonly photos_actives: boolean;
}

export interface EvenementTableauDeBord extends Evenement {
  readonly group_id: string;
  readonly group_name: string;
  readonly created_by_name: string;
  readonly ma_presence: Presence['status'] | null;
  readonly nb_presents: number;
  readonly presents_apercu: readonly string[];
  readonly type: 'groupe';
}

export interface AmiStatTableauDeBord {
  readonly user_id: string;
  readonly display_name: string;
  readonly nb_sorties: number;
}

export interface StatistiquesTableauDeBord {
  readonly nb_sorties: number;
  readonly nb_reponses: number;
  readonly taux_presence: number;
  readonly nb_hote: number;
  readonly amis_les_plus_vus: readonly AmiStatTableauDeBord[];
  readonly qg_groupe_nom: string | null;
  readonly qg_nb_evenements: number;
  readonly qg_nb_amis: number;
  readonly nb_photos_total: number;
}

export interface DepenseTableauDeBord extends DepenseAvecParts {
  readonly group_id: string;
  readonly group_name: string;
  readonly payer_name: string;
}

export interface SoldeTableauDeBord {
  readonly group_id: string;
  readonly group_name: string;
  readonly currency_code: string;
  readonly net_minor: number;
}

export interface PhotoTableauDeBord {
  readonly album_id: string;
  readonly album_title: string;
  readonly group_id: string;
  readonly group_name: string;
  readonly immich_asset_id: string;
  readonly kind: 'image' | 'video';
  readonly taken_at: string | null;
  readonly created_at: string;
  readonly thumbnail_url: string;
}

export interface TableauDeBord {
  readonly groupes: GroupeTableauDeBord[];
  readonly evenements: EvenementTableauDeBord[];
  readonly evenements_perso: CreneauPersonnel[];
  readonly depenses: DepenseTableauDeBord[];
  readonly soldes: SoldeTableauDeBord[];
  readonly photos: PhotoTableauDeBord[];
  readonly statistiques: StatistiquesTableauDeBord;
}

export interface OptionsTableauDeBord {
  readonly maintenant: Date;
  readonly signedUrlSecret: string;
  readonly du?: string;
  readonly au?: string;
}

/**
 * Construit le tableau de bord multi-groupes de l'utilisateur porté par `portee`.
 * Chaque groupe actif est ouvert via `creerScope` ; une appartenance devenue inactive entre-temps
 * (`ErreurAppartenance`) ou un groupe supprimé (`scope.groupe() === undefined`) est ignoré.
 */
export function lireTableauDeBord(
  base: Base,
  portee: PorteeUtilisateur,
  options: OptionsTableauDeBord,
): TableauDeBord {
  const aujourdHuiDate = versInstant(options.maintenant).slice(0, 10);
  const dans90JoursDate = versInstant(plus(options.maintenant, HORIZON_JOURS * JOUR_MS)).slice(0, 10);
  const fenetrePersonnalisee = options.du !== undefined && options.au !== undefined;
  const du = options.du !== undefined && options.au !== undefined ? options.du : aujourdHuiDate;
  const au = options.du !== undefined && options.au !== undefined ? options.au : dans90JoursDate;
  const maxEvenementsGroupe = fenetrePersonnalisee ? MAX_EVENEMENTS_FENETRE : MAX_EVENEMENTS_GROUPE;
  const maxEvenementsPerso = fenetrePersonnalisee ? MAX_EVENEMENTS_FENETRE : MAX_EVENEMENTS_PERSO;

  const groupes: GroupeTableauDeBord[] = [];
  const evenements: EvenementTableauDeBord[] = [];
  const depenses: DepenseTableauDeBord[] = [];
  const soldes: SoldeTableauDeBord[] = [];
  const photos: PhotoTableauDeBord[] = [];

  const ilYa6MoisIso = versInstant(plus(options.maintenant, -180 * JOUR_MS));
  let totalSorties = 0;
  let totalReponses = 0;
  let totalHote = 0;
  let nbPhotosTotal = 0;
  const amisParId = new Map<string, { display_name: string; nb_sorties: number }>();
  let qgMeilleur: { nom: string; nb_evenements: number; nb_amis: number } | null = null;

  for (const g of mesGroupes(portee)) {
    let scope;
    try {
      scope = creerScope(base, portee.userId, g.group_id);
    } catch (err) {
      if (err instanceof ErreurAppartenance) continue;
      throw err;
    }
    if (scope.groupe() === undefined) continue;

    const photosActives = lireConfigImmich(scope) !== undefined;
    groupes.push({
      group_id: g.group_id,
      name: g.name,
      role: scope.role,
      photos_actives: photosActives,
    });

    const statsGroupe = statistiquesGroupeMembre(scope, ilYa6MoisIso);
    totalSorties += statsGroupe.nb_yes;
    totalReponses += statsGroupe.nb_reponses;
    totalHote += statsGroupe.nb_hote;
    for (const ami of statsGroupe.amis_vus) {
      const precedent = amisParId.get(ami.user_id);
      amisParId.set(ami.user_id, {
        display_name: ami.display_name,
        nb_sorties: (precedent?.nb_sorties ?? 0) + ami.nb_sorties,
      });
    }
    if (qgMeilleur === null || statsGroupe.nb_evenements_groupe > qgMeilleur.nb_evenements) {
      qgMeilleur = {
        nom: g.name,
        nb_evenements: statsGroupe.nb_evenements_groupe,
        nb_amis: statsGroupe.amis_vus.length,
      };
    }

    const nomsMembres = new Map(listerMembres(scope).map((m) => [m.id, m.display_name]));

    for (const e of listerEvenements(scope, { du, au })) {
      if (e.status !== 'published') continue;
      const presencesEvt = lirePresences(scope, e.id);
      const presentsNoms = presencesEvt.reponses
        .filter((r) => r.status === 'yes')
        .slice(0, 5)
        .map((r) => r.display_name);
      evenements.push({
        ...e,
        group_id: g.group_id,
        group_name: g.name,
        created_by_name: nomsMembres.get(e.created_by_membership_id) ?? '',
        ma_presence: maPresence(scope, e.id)?.status ?? null,
        nb_presents: presencesEvt.compteurs.yes,
        presents_apercu: presentsNoms,
        type: 'groupe' as const,
      });
    }

    const depensesGroupe = listerDepenses(scope);
    const remboursementsGroupe = listerRemboursements(scope);

    for (const d of depensesGroupe) {
      depenses.push({
        ...d,
        group_id: g.group_id,
        group_name: g.name,
        payer_name: nomsMembres.get(d.payer_membership_id) ?? '',
      });
    }

    const depensesAvecParts = depensesGroupe.filter((d) => d.shares.length > 0);
    for (const s of calculerSoldesParDevise(depensesAvecParts, remboursementsGroupe)) {
      const monSolde = s.soldes.find((x) => x.membership_id === scope.membershipId)?.net_minor ?? 0;
      if (monSolde !== 0) {
        soldes.push({
          group_id: g.group_id,
          group_name: g.name,
          currency_code: s.currency_code,
          net_minor: monSolde,
        });
      }
    }

    if (photosActives) {
      for (const album of listerAlbums(scope)) {
        const assets = listerAssetsAlbum(scope, album.id);
        nbPhotosTotal += assets.length;
        for (const a of assets) {
          photos.push({
            album_id: album.id,
            album_title: album.title,
            group_id: g.group_id,
            group_name: g.name,
            immich_asset_id: a.immich_asset_id,
            kind: a.kind,
            taken_at: a.taken_at,
            created_at: a.created_at,
            thumbnail_url: construireUrlMediaSignee(
              {
                albumId: album.id,
                assetId: a.immich_asset_id,
                taille: 'thumbnail',
                userId: portee.userId,
                maintenant: options.maintenant,
              },
              options.signedUrlSecret,
            ),
          });
        }
      }
    }
  }

  const evenementsPerso = listerCreneauxPersonnels(portee, { du, au })
    .sort((x, y) => (x.starts_at < y.starts_at ? -1 : x.starts_at > y.starts_at ? 1 : x.id < y.id ? -1 : 1))
    .slice(0, maxEvenementsPerso);

  evenements.sort((x, y) => (x.starts_at < y.starts_at ? -1 : x.starts_at > y.starts_at ? 1 : x.id < y.id ? -1 : 1));
  depenses.sort((x, y) =>
    x.spent_on > y.spent_on
      ? -1
      : x.spent_on < y.spent_on
        ? 1
        : x.created_at > y.created_at
          ? -1
          : x.created_at < y.created_at
            ? 1
            : x.id > y.id
              ? -1
              : 1,
  );
  photos.sort((x, y) =>
    x.created_at > y.created_at ? -1 : x.created_at < y.created_at ? 1 : x.immich_asset_id > y.immich_asset_id ? -1 : 1,
  );

  const amisLesPlusVus: AmiStatTableauDeBord[] = [...amisParId.entries()]
    .map(([user_id, info]) => ({ user_id, display_name: info.display_name, nb_sorties: info.nb_sorties }))
    .sort((a, b) => (b.nb_sorties !== a.nb_sorties ? b.nb_sorties - a.nb_sorties : a.display_name.localeCompare(b.display_name)))
    .slice(0, 3);

  const tauxPresence = totalReponses > 0 ? Math.round((totalSorties / totalReponses) * 100) : 0;

  return {
    groupes,
    evenements: evenements.slice(0, maxEvenementsGroupe),
    evenements_perso: evenementsPerso,
    depenses: depenses.slice(0, MAX_DEPENSES),
    soldes,
    photos: photos.slice(0, MAX_PHOTOS),
    statistiques: {
      nb_sorties: totalSorties,
      nb_reponses: totalReponses,
      taux_presence: tauxPresence,
      nb_hote: totalHote,
      amis_les_plus_vus: amisLesPlusVus,
      qg_groupe_nom: qgMeilleur !== null && qgMeilleur.nb_evenements > 0 ? qgMeilleur.nom : null,
      qg_nb_evenements: qgMeilleur?.nb_evenements ?? 0,
      qg_nb_amis: qgMeilleur?.nb_amis ?? 0,
      nb_photos_total: nbPhotosTotal,
    },
  };
}
