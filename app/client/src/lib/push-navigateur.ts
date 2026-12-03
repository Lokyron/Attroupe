import { enregistrerAbonnementPush, lireClePush } from '../api/notifications';
import { t } from '../i18n';

export type EtatPush = 'chargement' | 'non_supporte' | 'https_requis' | 'bloquee' | 'inactive' | 'active';

export const EVENEMENT_PUSH_CHANGE = 'attroupe:push-change';

function base64UrlVersUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const binaire = window.atob(base64);
  const tampon = new ArrayBuffer(binaire.length);
  const octets = new Uint8Array(tampon);
  for (let i = 0; i < binaire.length; i += 1) {
    octets[i] = binaire.charCodeAt(i);
  }
  return octets;
}

function arrayBufferVersBase64Url(tampon: ArrayBuffer | null): string {
  if (tampon === null) return '';
  const octets = new Uint8Array(tampon);
  let binaire = '';
  for (let i = 0; i < octets.length; i += 1) {
    binaire += String.fromCharCode(octets[i] ?? 0);
  }
  return window.btoa(binaire).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function supportPushNavigateur(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export interface EtatPushDetaille {
  readonly etat: Exclude<EtatPush, 'chargement'>;
  readonly abonnement: PushSubscription | null;
  readonly nbAppareils: number | null;
}

/** Vérifie l'état actuel des notifications Push Web sur cet appareil. */
export async function verifierAbonnementPush(options?: { readonly lireCompteur?: boolean }): Promise<EtatPushDetaille> {
  if (!supportPushNavigateur()) {
    return { etat: 'non_supporte', abonnement: null, nbAppareils: null };
  }
  if (!window.isSecureContext) {
    return { etat: 'https_requis', abonnement: null, nbAppareils: null };
  }
  if (Notification.permission === 'denied') {
    return { etat: 'bloquee', abonnement: null, nbAppareils: null };
  }

  try {
    const [cle, registration] = await Promise.all([
      options?.lireCompteur === true
        ? lireClePush().catch((err: unknown) => {
            console.error('Push : lecture de la clé publique impossible', err);
            return null;
          })
        : Promise.resolve(null),
      navigator.serviceWorker.getRegistration(),
    ]);
    const sub = registration !== undefined ? await registration.pushManager.getSubscription() : null;
    return {
      etat: sub !== null && Notification.permission === 'granted' ? 'active' : 'inactive',
      abonnement: sub,
      nbAppareils: cle?.nb_appareils ?? null,
    };
  } catch (err: unknown) {
    console.error("Push : état de l'abonnement illisible", err);
    return { etat: 'inactive', abonnement: null, nbAppareils: null };
  }
}

export type ResultatActivationPush =
  | { readonly statut: 'active'; readonly abonnement: PushSubscription }
  | { readonly statut: 'refusee' | 'bloquee' };

/** Demande la permission système (doit être appelée sur un clic utilisateur) et enregistre l'abonnement push. */
export async function activerAbonnementPush(): Promise<ResultatActivationPush> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { statut: permission === 'denied' ? 'bloquee' : 'refusee' };
  }

  const registration = await navigator.serviceWorker.ready;
  const { cle_publique } = await lireClePush();
  const applicationServerKey = base64UrlVersUint8Array(cle_publique);

  const existant = await registration.pushManager.getSubscription();
  const sub =
    existant ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    }));

  const json = sub.toJSON();
  const p256dh = json.keys?.['p256dh'] ?? arrayBufferVersBase64Url(sub.getKey('p256dh'));
  const auth = json.keys?.['auth'] ?? arrayBufferVersBase64Url(sub.getKey('auth'));
  if (p256dh === '' || auth === '') {
    throw new Error(t('push.erreur_abonnement'));
  }

  await enregistrerAbonnementPush({
    endpoint: sub.endpoint,
    keys: { p256dh, auth },
  });
  window.dispatchEvent(new Event(EVENEMENT_PUSH_CHANGE));
  return { statut: 'active', abonnement: sub };
}
