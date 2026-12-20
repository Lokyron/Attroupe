import { appeler, booleen, champ, liste, texte, texteOuNul } from './client.js';

export type SorteConflitHoraire = 'personal' | 'group';

export interface ConflitHoraire {
  id: string;
  kind: SorteConflitHoraire;
  title: string;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  time_zone: string;
  group_id: string | null;
  group_name: string | null;
}

export interface ParamsConflitsAgenda {
  starts_at: string;
  ends_at?: string | null;
  all_day?: boolean;
  exclude_id?: string;
}

function sorteConflit(valeur: unknown): SorteConflitHoraire {
  if (valeur !== 'personal' && valeur !== 'group') {
    throw new Error('Type de conflit horaire inconnu.');
  }
  return valeur;
}

function conflitHoraire(c: unknown): ConflitHoraire {
  return {
    id: texte(champ(c, 'id')),
    kind: sorteConflit(champ(c, 'kind')),
    title: texte(champ(c, 'title')),
    starts_at: texte(champ(c, 'starts_at')),
    ends_at: texteOuNul(champ(c, 'ends_at')),
    all_day: booleen(champ(c, 'all_day')),
    time_zone: texte(champ(c, 'time_zone')),
    group_id: texteOuNul(champ(c, 'group_id')),
    group_name: texteOuNul(champ(c, 'group_name')),
  };
}

/** Vérifie les conflits d'horaire (créneaux personnels + événements des groupes actifs) sur un créneau donné. */
export async function verifierConflitsAgenda(params: ParamsConflitsAgenda): Promise<ConflitHoraire[]> {
  const qs = new URLSearchParams();
  qs.set('starts_at', params.starts_at);
  if (params.ends_at !== undefined && params.ends_at !== null && params.ends_at !== '') {
    qs.set('ends_at', params.ends_at);
  }
  if (params.all_day !== undefined) {
    qs.set('all_day', params.all_day ? '1' : '0');
  }
  if (params.exclude_id !== undefined && params.exclude_id !== '') {
    qs.set('exclude_id', params.exclude_id);
  }
  const r = await appeler('GET', `/api/moi/agenda/conflits?${qs.toString()}`);
  return liste(champ(r, 'conflits')).map(conflitHoraire);
}
