import { appeler, champ, liste, nombre, texte, texteOuNul } from './client';

// Corbeille par groupe et corbeille des groupes supprimés (rétention 30 jours), relues champ par champ.

export type TypeElementCorbeille =
  | 'evenement'
  | 'liste'
  | 'article'
  | 'tache'
  | 'depense'
  | 'remboursement'
  | 'sondage'
  | 'album';

export interface BaseElementCorbeille {
  readonly id: string;
  readonly deleted_at: string;
  readonly expires_at: string;
  readonly jours_restants: number;
}

export interface EvenementCorbeille extends BaseElementCorbeille {
  readonly title: string;
  readonly starts_at: string;
  readonly ends_at: string | null;
  readonly time_zone: string;
  readonly status: 'draft' | 'published' | 'cancelled';
}

export interface ListeCorbeille extends BaseElementCorbeille {
  readonly event_id: string | null;
  readonly title: string;
  readonly kind: 'courses' | 'affaires' | 'taches';
}

export interface ArticleCorbeille extends BaseElementCorbeille {
  readonly shopping_list_id: string;
  readonly label: string;
  readonly quantity: string | null;
}

export interface TacheCorbeille extends BaseElementCorbeille {
  readonly event_id: string | null;
  readonly title: string;
  readonly status: 'todo' | 'doing' | 'done' | 'dropped';
}

export interface DepenseCorbeille extends BaseElementCorbeille {
  readonly event_id: string | null;
  readonly label: string;
  readonly spent_on: string;
  readonly amount_minor: number;
  readonly currency_code: string;
}

export interface RemboursementCorbeille extends BaseElementCorbeille {
  readonly event_id: string | null;
  readonly from_membership_id: string;
  readonly to_membership_id: string;
  readonly amount_minor: number;
  readonly currency_code: string;
  readonly settled_on: string;
  readonly confirmed_by_membership_id: string | null;
}

export interface SondageCorbeille extends BaseElementCorbeille {
  readonly title: string;
  readonly status: 'open' | 'closed' | 'converted' | 'cancelled';
}

export interface AlbumCorbeille extends BaseElementCorbeille {
  readonly event_id: string | null;
  readonly title: string;
  readonly asset_count: number;
}

export interface CorbeilleGroupe {
  readonly evenements: EvenementCorbeille[];
  readonly listes: ListeCorbeille[];
  readonly articles: ArticleCorbeille[];
  readonly taches: TacheCorbeille[];
  readonly depenses: DepenseCorbeille[];
  readonly remboursements: RemboursementCorbeille[];
  readonly sondages: SondageCorbeille[];
  readonly albums: AlbumCorbeille[];
}

export interface GroupeSupprime {
  readonly group_id: string;
  readonly name: string;
  readonly slug: string;
  readonly membership_id: string;
  readonly role: 'admin';
  readonly deleted_at: string;
  readonly expires_at: string;
  readonly jours_restants: number;
}

function enumValide<T extends string>(valeur: unknown, valides: readonly T[], message: string): T {
  for (const v of valides) {
    if (valeur === v) return v;
  }
  throw new Error(message);
}

function baseElement(x: unknown): BaseElementCorbeille {
  return {
    id: texte(champ(x, 'id')),
    deleted_at: texte(champ(x, 'deleted_at')),
    expires_at: texte(champ(x, 'expires_at')),
    jours_restants: nombre(champ(x, 'jours_restants')),
  };
}

function evenementCorbeille(x: unknown): EvenementCorbeille {
  return {
    ...baseElement(x),
    title: texte(champ(x, 'title')),
    starts_at: texte(champ(x, 'starts_at')),
    ends_at: texteOuNul(champ(x, 'ends_at')),
    time_zone: texte(champ(x, 'time_zone')),
    status: enumValide(champ(x, 'status'), ['draft', 'published', 'cancelled'], "Statut d'événement inconnu."),
  };
}

function listeCorbeille(x: unknown): ListeCorbeille {
  return {
    ...baseElement(x),
    event_id: texteOuNul(champ(x, 'event_id')),
    title: texte(champ(x, 'title')),
    kind: enumValide(champ(x, 'kind'), ['courses', 'affaires', 'taches'], 'Type de liste inconnu.'),
  };
}

function articleCorbeille(x: unknown): ArticleCorbeille {
  return {
    ...baseElement(x),
    shopping_list_id: texte(champ(x, 'shopping_list_id')),
    label: texte(champ(x, 'label')),
    quantity: texteOuNul(champ(x, 'quantity')),
  };
}

function tacheCorbeille(x: unknown): TacheCorbeille {
  return {
    ...baseElement(x),
    event_id: texteOuNul(champ(x, 'event_id')),
    title: texte(champ(x, 'title')),
    status: enumValide(champ(x, 'status'), ['todo', 'doing', 'done', 'dropped'], 'Statut de tâche inconnu.'),
  };
}

function depenseCorbeille(x: unknown): DepenseCorbeille {
  return {
    ...baseElement(x),
    event_id: texteOuNul(champ(x, 'event_id')),
    label: texte(champ(x, 'label')),
    spent_on: texte(champ(x, 'spent_on')),
    amount_minor: nombre(champ(x, 'amount_minor')),
    currency_code: texte(champ(x, 'currency_code')),
  };
}

function remboursementCorbeille(x: unknown): RemboursementCorbeille {
  return {
    ...baseElement(x),
    event_id: texteOuNul(champ(x, 'event_id')),
    from_membership_id: texte(champ(x, 'from_membership_id')),
    to_membership_id: texte(champ(x, 'to_membership_id')),
    amount_minor: nombre(champ(x, 'amount_minor')),
    currency_code: texte(champ(x, 'currency_code')),
    settled_on: texte(champ(x, 'settled_on')),
    confirmed_by_membership_id: texteOuNul(champ(x, 'confirmed_by_membership_id')),
  };
}

function sondageCorbeille(x: unknown): SondageCorbeille {
  return {
    ...baseElement(x),
    title: texte(champ(x, 'title')),
    status: enumValide(champ(x, 'status'), ['open', 'closed', 'converted', 'cancelled'], 'Statut de sondage inconnu.'),
  };
}

function albumCorbeille(x: unknown): AlbumCorbeille {
  return {
    ...baseElement(x),
    event_id: texteOuNul(champ(x, 'event_id')),
    title: texte(champ(x, 'title')),
    asset_count: nombre(champ(x, 'asset_count')),
  };
}

function groupeSupprime(x: unknown): GroupeSupprime {
  if (champ(x, 'role') !== 'admin') throw new Error('Rôle administrateur attendu pour un groupe supprimé.');
  return {
    group_id: texte(champ(x, 'group_id')),
    name: texte(champ(x, 'name')),
    slug: texte(champ(x, 'slug')),
    membership_id: texte(champ(x, 'membership_id')),
    role: 'admin',
    deleted_at: texte(champ(x, 'deleted_at')),
    expires_at: texte(champ(x, 'expires_at')),
    jours_restants: nombre(champ(x, 'jours_restants')),
  };
}

export async function listerCorbeilleGroupe(groupId: string): Promise<CorbeilleGroupe> {
  const r = await appeler('GET', `/api/groupes/${encodeURIComponent(groupId)}/corbeille`);
  return {
    evenements: liste(champ(r, 'evenements')).map(evenementCorbeille),
    listes: liste(champ(r, 'listes')).map(listeCorbeille),
    articles: liste(champ(r, 'articles')).map(articleCorbeille),
    taches: liste(champ(r, 'taches')).map(tacheCorbeille),
    depenses: liste(champ(r, 'depenses')).map(depenseCorbeille),
    remboursements: liste(champ(r, 'remboursements')).map(remboursementCorbeille),
    sondages: liste(champ(r, 'sondages')).map(sondageCorbeille),
    albums: liste(champ(r, 'albums')).map(albumCorbeille),
  };
}

export async function restaurerElementCorbeille(groupId: string, type: TypeElementCorbeille, id: string): Promise<void> {
  await appeler('POST', `/api/groupes/${encodeURIComponent(groupId)}/corbeille/restaurer`, { type, id });
}

export async function supprimerElementDefinitivement(
  groupId: string,
  type: TypeElementCorbeille,
  id: string,
): Promise<void> {
  await appeler(
    'DELETE',
    `/api/groupes/${encodeURIComponent(groupId)}/corbeille/${encodeURIComponent(id)}?type=${encodeURIComponent(type)}`,
  );
}

export async function viderCorbeilleGroupe(groupId: string): Promise<number> {
  const r = await appeler('DELETE', `/api/groupes/${encodeURIComponent(groupId)}/corbeille`);
  return nombre(champ(r, 'supprimes'));
}

export async function listerGroupesSupprimes(): Promise<GroupeSupprime[]> {
  const r = await appeler('GET', '/api/moi/corbeille/groupes');
  return liste(champ(r, 'groupes')).map(groupeSupprime);
}

export async function restaurerGroupe(groupId: string): Promise<void> {
  await appeler('POST', `/api/moi/corbeille/groupes/${encodeURIComponent(groupId)}/restaurer`, {});
}

export async function purgerGroupeDefinitivement(groupId: string): Promise<void> {
  await appeler('DELETE', `/api/moi/corbeille/groupes/${encodeURIComponent(groupId)}`);
}
