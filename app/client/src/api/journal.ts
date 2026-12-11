import { appeler, champ, liste, texte, texteOuNul } from './client';

// Journal d'activité par groupe, relu champ par champ.

export interface EntreeJournal {
  readonly id: string;
  readonly actor_membership_id: string | null;
  readonly actor_display_name: string | null;
  readonly action: string;
  readonly resource_type: string;
  readonly resource_id: string | null;
  readonly summary: string;
  readonly created_at: string;
}

function entreeJournal(x: unknown): EntreeJournal {
  return {
    id: texte(champ(x, 'id')),
    actor_membership_id: texteOuNul(champ(x, 'actor_membership_id')),
    actor_display_name: texteOuNul(champ(x, 'actor_display_name')),
    action: texte(champ(x, 'action')),
    resource_type: texte(champ(x, 'resource_type')),
    resource_id: texteOuNul(champ(x, 'resource_id')),
    summary: texte(champ(x, 'summary')),
    created_at: texte(champ(x, 'created_at')),
  };
}

export async function listerJournalGroupe(
  groupId: string,
  options?: { readonly limit?: number; readonly before?: string },
): Promise<EntreeJournal[]> {
  const params = new URLSearchParams();
  if (options?.limit !== undefined) params.set('limit', String(options.limit));
  if (options?.before !== undefined) params.set('before', options.before);
  const qs = params.toString();
  const chemin = `/api/groupes/${encodeURIComponent(groupId)}/journal${qs === '' ? '' : `?${qs}`}`;
  const r = await appeler('GET', chemin);
  return liste(champ(r, 'entrees')).map(entreeJournal);
}
