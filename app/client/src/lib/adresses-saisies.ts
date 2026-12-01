/** Nombre maximal d'adresses par invitation groupée (le serveur refuse au-delà). */
export const ADRESSES_MAX = 20;

/** Découpe une saisie sur virgule, point-virgule, espace ou retour à la ligne ; adresses passées en minuscules, vides et doublons écartés (ordre conservé). */
export function adressesDeSaisie(saisie: string): string[] {
  const vues = new Set<string>();
  for (const morceau of saisie.split(/[\s,;]+/)) {
    const adresse = morceau.trim().toLowerCase();
    if (adresse !== '') vues.add(adresse);
  }
  return [...vues];
}

/** Même forme que la validation serveur de base (un arobase, un domaine avec un point, sans espace) : le serveur reste juge. */
const FORME_ADRESSE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Première adresse qui n'a pas la forme d'une adresse e-mail, ou `undefined` si toutes l'ont. */
export function premiereAdresseInvalide(adresses: readonly string[]): string | undefined {
  return adresses.find((a) => a.length > 254 || !FORME_ADRESSE.test(a));
}
