import { appeler, booleen, champ, liste, texte, texteOuNul } from './client';

export interface GroupeCommun {
  group_id: string;
  name: string;
}

export interface Connaissance {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  groupes: GroupeCommun[];
}

export interface ConnexionCroisee {
  user_a: string;
  user_b: string;
}

export interface CarteConnaissances {
  moi: {
    user_id: string;
    display_name: string;
    avatar_url: string | null;
    cross_group_links_visible: boolean;
  };
  connaissances: Connaissance[];
  connexions_croisees: ConnexionCroisee[];
}

export async function lireCarteConnaissances(): Promise<CarteConnaissances> {
  const r = await appeler('GET', '/api/moi/connaissances');
  const moi = champ(r, 'moi');
  return {
    moi: {
      user_id: texte(champ(moi, 'user_id')),
      display_name: texte(champ(moi, 'display_name')),
      avatar_url: texteOuNul(champ(moi, 'avatar_url')),
      cross_group_links_visible: booleen(champ(moi, 'cross_group_links_visible')),
    },
    connaissances: liste(champ(r, 'connaissances')).map((c) => ({
      user_id: texte(champ(c, 'user_id')),
      display_name: texte(champ(c, 'display_name')),
      avatar_url: texteOuNul(champ(c, 'avatar_url')),
      groupes: liste(champ(c, 'groupes')).map((g) => ({
        group_id: texte(champ(g, 'group_id')),
        name: texte(champ(g, 'name')),
      })),
    })),
    connexions_croisees: liste(champ(r, 'connexions_croisees')).map((l) => ({
      user_a: texte(champ(l, 'user_a')),
      user_b: texte(champ(l, 'user_b')),
    })),
  };
}
