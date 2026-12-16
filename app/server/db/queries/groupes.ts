import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { nouvelIdentifiant } from '../identifiant.js';
import { baseDe, type PorteeUtilisateur } from '../portee-utilisateur.js';
import { baseDeScope, type GroupScope } from '../scope.js';
import { executerEnTransaction, preparer } from '../sql.js';
import { MIMES_AVATAR, validerAvatar, type AvatarUtilisateur, type MimeAvatar } from './avatar.js';

// Le groupe lui-même (lot 3). Toutes les fonctions prennent un `GroupScope` : le groupe visé est celui du scope,
// jamais un identifiant passé en paramètre. Les écritures sur `groups` (hors du moteur du scope, qui ne couvre que
// les tables enfants) passent par la garde du SQL brut : `groups AS g … WHERE g.id = ?`, lié à `scope.groupId`.

const ligneGroupe = z.object({
  name: z.string(),
  slug: z.string(),
  icon: z.string().nullable(),
  default_currency_code: z.string(),
  time_zone: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  archived_at: z.string().nullable(),
  cover_updated_at: z.string().nullable(),
});

export type Groupe = Omit<z.infer<typeof ligneGroupe>, 'cover_updated_at'> & {
  readonly cover_url: string | null;
};

/** URL authentifiée de la photo de couverture d'un groupe, ou `null` s'il n'en a pas. */
export function urlCouvertureGroupe(groupId: string, updatedAt: string | null): string | null {
  if (updatedAt === null) return null;
  return `/api/groupes/${encodeURIComponent(groupId)}/couverture?v=${encodeURIComponent(updatedAt)}`;
}

/** SON groupe (jamais celui d'un autre), sans l'identifiant du créateur. `undefined` si le groupe est supprimé. */
export function lireGroupe(scope: GroupScope): Groupe | undefined {
  const brut = scope.groupe<unknown>();
  if (brut === undefined) return undefined;
  const { cover_updated_at, ...reste } = ligneGroupe.parse(brut);
  return {
    ...reste,
    cover_url: urlCouvertureGroupe(scope.groupId, cover_updated_at),
  };
}

const ligneCouverture = z.object({
  cover_mime: z.enum(MIMES_AVATAR).nullable(),
  cover_data: z.instanceof(Uint8Array).nullable(),
  cover_updated_at: z.string().nullable(),
});

/** Lit la photo de couverture du groupe, ou `null` s'il n'en a pas. */
export function lireCouvertureGroupe(scope: GroupScope): AvatarUtilisateur | null {
  const brut = preparer(
    baseDeScope(scope),
    'SELECT cover_mime, cover_data, cover_updated_at FROM groups AS g WHERE g.id = ? AND g.deleted_at IS NULL',
  ).get(scope.groupId);
  if (brut === undefined) return null;
  const ligne = ligneCouverture.parse(brut);
  if (ligne.cover_mime === null || ligne.cover_data === null || ligne.cover_updated_at === null) {
    return null;
  }
  const data = Buffer.isBuffer(ligne.cover_data) ? ligne.cover_data : Buffer.from(ligne.cover_data);
  return {
    mime: ligne.cover_mime,
    data,
    updated_at: ligne.cover_updated_at,
  };
}

/** Enregistre la photo de couverture du groupe et retourne son URL versionnée. */
export function enregistrerCouvertureGroupe(
  scope: GroupScope,
  mime: MimeAvatar,
  data: Buffer,
  maintenant: string,
): string {
  const validation = validerAvatar(mime, data);
  if (validation !== 'ok') {
    throw new Error(`Couverture invalide : ${validation}`);
  }
  preparer(
    baseDeScope(scope),
    'UPDATE groups AS g SET cover_mime = ?, cover_data = ?, cover_updated_at = ?, updated_at = ? WHERE g.id = ? AND g.deleted_at IS NULL',
  ).run(mime, data, maintenant, maintenant, scope.groupId);
  return urlCouvertureGroupe(scope.groupId, maintenant) as string;
}

/** Supprime la photo de couverture du groupe. */
export function supprimerCouvertureGroupe(scope: GroupScope, maintenant: string): void {
  preparer(
    baseDeScope(scope),
    'UPDATE groups AS g SET cover_mime = NULL, cover_data = NULL, cover_updated_at = NULL, updated_at = ? WHERE g.id = ? AND g.deleted_at IS NULL',
  ).run(maintenant, scope.groupId);
}

export interface ModificationGroupe {
  readonly name?: string | undefined;
  readonly icon?: string | null | undefined;
  readonly default_currency_code?: string | undefined;
  readonly time_zone?: string | undefined;
}

export type ResultatModificationGroupe = 'modifie' | 'devise_inconnue' | 'introuvable';

/** Renomme, change la devise par défaut ou le fuseau de SON groupe. L'appelant a vérifié le rôle d'administrateur. */
export function modifierGroupe(scope: GroupScope, champs: ModificationGroupe, maintenant: string): ResultatModificationGroupe {
  const base = baseDeScope(scope);
  if (champs.default_currency_code !== undefined) {
    // `currencies` est une table de référence, sans groupe : on refuse proprement au lieu de laisser la clé étrangère lever.
    if (preparer(base, 'SELECT 1 FROM currencies WHERE code = ?').get(champs.default_currency_code) === undefined) return 'devise_inconnue';
  }
  const sets: string[] = [];
  const valeurs: (string | null)[] = [];
  if (champs.name !== undefined) {
    sets.push('name = ?');
    valeurs.push(champs.name);
  }
  if (champs.icon !== undefined) {
    sets.push('icon = ?');
    valeurs.push(champs.icon);
  }
  if (champs.default_currency_code !== undefined) {
    sets.push('default_currency_code = ?');
    valeurs.push(champs.default_currency_code);
  }
  if (champs.time_zone !== undefined) {
    sets.push('time_zone = ?');
    valeurs.push(champs.time_zone);
  }
  if (sets.length === 0) return 'modifie';
  // Les noms de colonnes viennent du code ci-dessus, jamais de la requête ; les valeurs sont liées.
  const modifie = preparer(base, `UPDATE groups AS g SET ${sets.join(', ')}, updated_at = ? WHERE g.id = ? AND g.deleted_at IS NULL`).run(
    ...valeurs,
    maintenant,
    scope.groupId,
  );
  return modifie.changes === 1 ? 'modifie' : 'introuvable';
}

/** Supprime logiquement SON groupe (`deleted_at`). L'appelant a vérifié le rôle d'administrateur. */
export function supprimerGroupe(scope: GroupScope, maintenant: string): boolean {
  const base = baseDeScope(scope);
  const res = preparer(
    base,
    'UPDATE groups AS g SET deleted_at = ?, updated_at = ? WHERE g.id = ? AND g.deleted_at IS NULL',
  ).run(maintenant, maintenant, scope.groupId);
  return res.changes === 1;
}

export interface NouveauGroupe {
  readonly name: string;
  readonly icon?: string | null | undefined;
  readonly default_currency_code: string;
  readonly time_zone: string;
}

export type ResultatCreation = { readonly groupId: string; readonly membershipId: string } | 'devise_inconnue';

/** `Les potes de l'été` → `les-potes-de-l-ete` : ASCII minuscule, tirets ; vide devient `groupe`. */
function racineDeSlug(nom: string): string {
  const racine = nom
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return racine === '' ? 'groupe' : racine;
}

/**
 * Crée un groupe et fait de son créateur (le compte de la portée) son administrateur, en une transaction. Le `slug` porte un
 * suffixe aléatoire : il révélerait sinon l'existence d'un nom (modèle §3.3). C'est le seul point d'entrée de création d'un
 * groupe : `INSERT INTO groups` est l'une des trois exceptions nommées de la garde du SQL brut (db/sql.ts).
 */
export function creerGroupe(portee: PorteeUtilisateur, nouveau: NouveauGroupe, maintenant: string): ResultatCreation {
  const base = baseDe(portee);
  return executerEnTransaction(base, () => {
    if (preparer(base, 'SELECT 1 FROM currencies WHERE code = ?').get(nouveau.default_currency_code) === undefined) return 'devise_inconnue' as const;
    const groupId = nouvelIdentifiant();
    const membershipId = nouvelIdentifiant();
    const slug = `${racineDeSlug(nouveau.name)}-${randomBytes(4).toString('hex')}`;
    preparer(
      base,
      `INSERT INTO groups (id, name, slug, icon, default_currency_code, time_zone, created_by_user_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(groupId, nouveau.name, slug, nouveau.icon ?? null, nouveau.default_currency_code, nouveau.time_zone, portee.userId, maintenant, maintenant);
    preparer(
      base,
      `INSERT INTO memberships (id, group_id, user_id, role, status, joined_at, created_at, updated_at)
       VALUES (?, ?, ?, 'admin', 'active', ?, ?, ?)`,
    ).run(membershipId, groupId, portee.userId, maintenant, maintenant, maintenant);
    return { groupId, membershipId };
  });
}
