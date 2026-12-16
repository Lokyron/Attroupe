import { visibilitePartage, type VisibilitePartage } from './agenda-personnel';
import { appeler, ErreurLocale, booleen, champ, liste, nombre, role, texte, texteOuNul } from './client';

// Les formes de l'API de groupes (architecture §6), relues champ par champ à l'arrivée.

export type Role = 'admin' | 'member';

export interface Moi {
  username: string;
  display_name: string;
  avatar_url: string | null;
  /** `null` : l'adresse e-mail n'est pas encore confirmée (écran Compte, carte « Profil »). */
  email_verified_at: string | null;
  /** Fuseau IANA (`Europe/Paris`) du compte. */
  time_zone: string;
  /** Ce que les membres de mes groupes voient de mon agenda personnel (ADR-0017) ; ne couvre pas un lien de flux iCal partagé. */
  personal_agenda_visibility: VisibilitePartage;
  /** Autorise l'affichage des connexions croisées sur la carte des connaissances (ADR-0019). */
  cross_group_links_visible: boolean;
  groupes: GroupeResume[];
  invitations_en_attente: number;
  /** Pastille de « Notifs » calculée par le serveur : non lues + invitations en attente sans notification. */
  notifications_a_voir: number;
  service_email: 'actif' | 'non_configure';
}

export interface GroupeResume {
  group_id: string;
  name: string;
  icon: string | null;
  role: Role;
}

export interface Membre {
  id: string;
  display_name: string;
  avatar_url: string | null;
  role: Role;
  status: 'active' | 'removed' | 'left';
}

export interface InvitationEmise {
  id: string;
  kind: 'email' | 'existing_user';
  email: string | null;
  username: string | null;
  role: Role;
  status: string;
  expires_at: string;
}

export interface InvitationRecue {
  id: string;
  group_name: string;
  invited_by_name: string;
  role: Role;
  message: string | null;
  expires_at: string;
}

export interface Apercu {
  group_name: string;
  invited_by_name: string;
  role: Role;
}

export interface DetailGroupe {
  id: string;
  name: string;
  icon: string | null;
  cover_url: string | null;
  default_currency_code: string;
  time_zone: string;
  archived_at: string | null;
  mon_role: Role;
  mon_appartenance_id: string;
  fonctionnalites: {
    photos: boolean;
  };
}

function avatarUrlOptionnel(valeur: unknown): string | null {
  if (typeof valeur !== 'object' || valeur === null || !('avatar_url' in valeur)) return null;
  return texteOuNul((valeur as Record<string, unknown>)['avatar_url']);
}

export async function lireMoi(): Promise<Moi> {
  const r = await appeler('GET', '/api/moi');
  const serviceEmailBrut = champ(r, 'service_email');
  const service_email = serviceEmailBrut === 'actif' ? 'actif' : 'non_configure';
  return {
    username: texte(champ(r, 'username')),
    display_name: texte(champ(r, 'display_name')),
    avatar_url: avatarUrlOptionnel(r),
    email_verified_at: texteOuNul(champ(r, 'email_verified_at')),
    time_zone: texte(champ(r, 'time_zone')),
    personal_agenda_visibility: visibilitePartage(champ(r, 'personal_agenda_visibility')),
    cross_group_links_visible: booleen(champ(r, 'cross_group_links_visible')),
    groupes: liste(champ(r, 'groupes')).map((g) => ({
      group_id: texte(champ(g, 'group_id')),
      name: texte(champ(g, 'name')),
      icon: typeof g === 'object' && g !== null && 'icon' in g ? texteOuNul(champ(g, 'icon')) : null,
      role: role(champ(g, 'role')),
    })),
    invitations_en_attente: nombre(champ(r, 'invitations_en_attente')),
    notifications_a_voir: nombre(champ(r, 'notifications_a_voir')),
    service_email,
  };
}

export type MimeAvatar = 'image/webp' | 'image/jpeg' | 'image/png';

function encoderCanvasImage(canvas: HTMLCanvasElement): { mime: 'image/webp' | 'image/jpeg'; data_base64: string } {
  const webp = canvas.toDataURL('image/webp', 0.85);
  const prefixeWebp = 'data:image/webp;base64,';
  if (webp.startsWith(prefixeWebp)) {
    return { mime: 'image/webp', data_base64: webp.slice(prefixeWebp.length) };
  }
  const jpeg = canvas.toDataURL('image/jpeg', 0.85);
  const prefixeJpeg = 'data:image/jpeg;base64,';
  if (jpeg.startsWith(prefixeJpeg)) {
    return { mime: 'image/jpeg', data_base64: jpeg.slice(prefixeJpeg.length) };
  }
  throw new ErreurLocale('avatar.invalide');
}

async function chargerImage(fichier: File): Promise<{ img: HTMLImageElement; liberer: () => void }> {
  const url = URL.createObjectURL(fichier);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new ErreurLocale('avatar.invalide'));
      element.src = url;
    });
    if (img.naturalWidth === 0 || img.naturalHeight === 0) throw new ErreurLocale('avatar.invalide');
    return { img, liberer: () => URL.revokeObjectURL(url) };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/** Recadre un fichier image au centre en carré 256×256 et l'encode en base64 (WebP ou repli JPEG). */
export async function preparerImageAvatar(fichier: File): Promise<{ mime: 'image/webp' | 'image/jpeg'; data_base64: string }> {
  const { img, liberer } = await chargerImage(fichier);
  try {
    const cote = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = Math.floor((img.naturalWidth - cote) / 2);
    const sy = Math.floor((img.naturalHeight - cote) / 2);
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx === null) throw new ErreurLocale('avatar.invalide');
    ctx.drawImage(img, sx, sy, cote, cote, 0, 0, 256, 256);
    return encoderCanvasImage(canvas);
  } finally {
    liberer();
  }
}

/** Redimensionne une photo de couverture de groupe (max 1200 px de large) en gardant le ratio, encodée en base64. */
export async function preparerImageCouverture(fichier: File): Promise<{ mime: 'image/webp' | 'image/jpeg'; data_base64: string }> {
  const { img, liberer } = await chargerImage(fichier);
  try {
    const maxLargeur = 1200;
    const echelle = img.naturalWidth > maxLargeur ? maxLargeur / img.naturalWidth : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * echelle));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * echelle));
    const ctx = canvas.getContext('2d');
    if (ctx === null) throw new ErreurLocale('avatar.invalide');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return encoderCanvasImage(canvas);
  } finally {
    liberer();
  }
}

export async function enregistrerCouvertureGroupe(groupId: string, mime: MimeAvatar, dataBase64: string): Promise<string> {
  const r = await appeler('PUT', `/api/groupes/${encodeURIComponent(groupId)}/couverture`, { mime, data_base64: dataBase64 });
  return texte(champ(r, 'cover_url'));
}

export async function supprimerCouvertureGroupe(groupId: string): Promise<void> {
  await appeler('DELETE', `/api/groupes/${encodeURIComponent(groupId)}/couverture`);
}

export async function enregistrerAvatar(mime: MimeAvatar, dataBase64: string): Promise<string> {
  const r = await appeler('PUT', '/api/moi/avatar', { mime, data_base64: dataBase64 });
  return texte(champ(r, 'avatar_url'));
}

export async function supprimerAvatar(): Promise<void> {
  await appeler('DELETE', '/api/moi/avatar');
}

export interface MethodesConnexion {
  readonly google: boolean;
  readonly inscription_ouverte: boolean;
}

export async function lireMethodesConnexion(): Promise<MethodesConnexion> {
  const r = await appeler('GET', '/api/auth/methodes');
  return {
    google: booleen(champ(r, 'google')),
    inscription_ouverte: booleen(champ(r, 'inscription_ouverte')),
  };
}

export async function connecter(email: string, password: string): Promise<void> {
  await appeler('POST', '/api/auth/connexion', { email, password });
}

export async function inscrire(email: string, username: string, password: string, displayName?: string): Promise<void> {
  const nomAffiche = displayName?.trim();
  const corps: { email: string; username: string; password: string; display_name?: string } = {
    email,
    username,
    password,
  };
  if (nomAffiche !== undefined && nomAffiche !== '') {
    corps.display_name = nomAffiche;
  }
  await appeler('POST', '/api/auth/inscription', corps);
}

/** Confirme l'adresse e-mail avec le jeton reçu par lien. Le jeton part dans le CORPS, jamais dans l'URL. */
export async function verifierEmail(token: string): Promise<void> {
  await appeler('POST', '/api/auth/email/verification', { token });
}

/** Demande un lien de réinitialisation. La réponse est identique que l'adresse existe ou non. */
export async function demanderReinitialisation(email: string): Promise<void> {
  await appeler('POST', '/api/auth/mot-de-passe/oubli', { email });
}

/** Pose un nouveau mot de passe à partir du jeton reçu par lien (usage unique). */
export async function reinitialiserMotDePasse(token: string, password: string): Promise<void> {
  await appeler('POST', '/api/auth/mot-de-passe/reinitialisation', { token, password });
}

export async function deconnecter(): Promise<void> {
  await appeler('POST', '/api/auth/deconnexion', {});
}

export async function creerGroupe(name: string, icon?: string | null): Promise<string> {
  const corps: { name: string; icon?: string | null } = { name };
  if (icon !== undefined) corps.icon = icon;
  return texte(champ(await appeler('POST', '/api/groupes', corps), 'id'));
}

export async function lireGroupe(groupId: string): Promise<DetailGroupe> {
  const r = await appeler('GET', `/api/groupes/${encodeURIComponent(groupId)}`);
  const fonct = champ(r, 'fonctionnalites');
  return {
    id: texte(champ(r, 'id')),
    name: texte(champ(r, 'name')),
    icon: typeof r === 'object' && r !== null && 'icon' in r ? texteOuNul(champ(r, 'icon')) : null,
    cover_url: typeof r === 'object' && r !== null && 'cover_url' in r ? texteOuNul(champ(r, 'cover_url')) : null,
    default_currency_code: texte(champ(r, 'default_currency_code')),
    time_zone: texte(champ(r, 'time_zone')),
    archived_at: typeof r === 'object' && r !== null && 'archived_at' in r ? texteOuNul(champ(r, 'archived_at')) : null,
    mon_role: role(champ(r, 'mon_role')),
    mon_appartenance_id: texte(champ(r, 'mon_appartenance_id')),
    fonctionnalites: {
      photos: booleen(champ(fonct, 'photos')),
    },
  };
}

export async function listerMembres(groupId: string): Promise<Membre[]> {
  const r = await appeler('GET', `/api/groupes/${encodeURIComponent(groupId)}/membres`);
  return liste(champ(r, 'membres')).map((m) => {
    const status = champ(m, 'status');
    if (status !== 'active' && status !== 'removed' && status !== 'left') throw new Error('Statut de membre inconnu.');
    return {
      id: texte(champ(m, 'id')),
      display_name: texte(champ(m, 'display_name')),
      avatar_url: avatarUrlOptionnel(m),
      role: role(champ(m, 'role')),
      status,
    };
  });
}

export async function changerRole(groupId: string, membreId: string, nouveau: Role): Promise<void> {
  await appeler('PATCH', `/api/groupes/${encodeURIComponent(groupId)}/membres/${encodeURIComponent(membreId)}`, { role: nouveau });
}

export async function retirerMembre(groupId: string, membreId: string): Promise<void> {
  await appeler('DELETE', `/api/groupes/${encodeURIComponent(groupId)}/membres/${encodeURIComponent(membreId)}`);
}

export async function quitterGroupe(groupId: string): Promise<void> {
  await appeler('POST', `/api/groupes/${encodeURIComponent(groupId)}/depart`, {});
}

export async function modifierGroupe(
  groupId: string,
  champs: { name?: string; icon?: string | null; default_currency_code?: string; time_zone?: string },
): Promise<void> {
  await appeler('PATCH', `/api/groupes/${encodeURIComponent(groupId)}`, champs);
}

export async function supprimerGroupe(groupId: string): Promise<void> {
  await appeler('DELETE', `/api/groupes/${encodeURIComponent(groupId)}`);
}

export async function listerInvitationsEmises(groupId: string): Promise<InvitationEmise[]> {
  const r = await appeler('GET', `/api/groupes/${encodeURIComponent(groupId)}/invitations`);
  return liste(champ(r, 'invitations')).map((i) => {
    const kind = champ(i, 'kind');
    if (kind !== 'email' && kind !== 'existing_user') throw new Error("Nature d'invitation inconnue.");
    return {
      id: texte(champ(i, 'id')),
      kind,
      email: texteOuNul(champ(i, 'email')),
      username: texteOuNul(champ(i, 'username')),
      role: role(champ(i, 'role')),
      status: texte(champ(i, 'status')),
      expires_at: texte(champ(i, 'expires_at')),
    };
  });
}

export async function inviter(groupId: string, cible: { emails: readonly string[] } | { username: string }, roleInvite: Role): Promise<void> {
  await appeler('POST', `/api/groupes/${encodeURIComponent(groupId)}/invitations`, { ...cible, role: roleInvite });
}

export async function revoquerInvitation(groupId: string, invitationId: string): Promise<void> {
  await appeler('DELETE', `/api/groupes/${encodeURIComponent(groupId)}/invitations/${encodeURIComponent(invitationId)}`);
}

export async function renvoyerInvitation(groupId: string, invitationId: string): Promise<void> {
  await appeler('POST', `/api/groupes/${encodeURIComponent(groupId)}/invitations/${encodeURIComponent(invitationId)}/renvoyer`);
}

export async function listerInvitationsRecues(): Promise<InvitationRecue[]> {
  const r = await appeler('GET', '/api/moi/invitations');
  return liste(champ(r, 'invitations')).map((i) => ({
    id: texte(champ(i, 'id')),
    group_name: texte(champ(i, 'group_name')),
    invited_by_name: texte(champ(i, 'invited_by_name')),
    role: role(champ(i, 'role')),
    message: texteOuNul(champ(i, 'message')),
    expires_at: texte(champ(i, 'expires_at')),
  }));
}

export async function repondreInvitation(invitationId: string, reponse: 'acceptation' | 'refus'): Promise<void> {
  await appeler('POST', `/api/moi/invitations/${encodeURIComponent(invitationId)}/${reponse}`, {});
}

export async function apercuLien(jeton: string): Promise<Apercu> {
  const r = await appeler('POST', '/api/invitations/apercu', { token: jeton });
  return { group_name: texte(champ(r, 'group_name')), invited_by_name: texte(champ(r, 'invited_by_name')), role: role(champ(r, 'role')) };
}

export async function accepterLien(jeton: string): Promise<void> {
  await appeler('POST', '/api/invitations/acceptation', { token: jeton });
}

export interface QrInvitation {
  readonly code: string;
  readonly url: string;
  readonly expires_at: string;
}

export interface ApercuQr {
  readonly group_name: string;
  readonly member_count: number;
}

export interface AcceptationQr {
  readonly ok: true;
  readonly group_id: string;
}

function lireQrInvitation(r: unknown): QrInvitation {
  return {
    code: texte(champ(r, 'code')),
    url: texte(champ(r, 'url')),
    expires_at: texte(champ(r, 'expires_at')),
  };
}

export async function obtenirQrInvitation(groupId: string): Promise<QrInvitation> {
  const r = await appeler('GET', `/api/groupes/${encodeURIComponent(groupId)}/qr-invitation`);
  return lireQrInvitation(r);
}

export async function regenererQrInvitation(groupId: string): Promise<QrInvitation> {
  const r = await appeler('POST', `/api/groupes/${encodeURIComponent(groupId)}/qr-invitation/regenerer`, {});
  return lireQrInvitation(r);
}

export async function revoquerQrInvitation(groupId: string): Promise<void> {
  await appeler('DELETE', `/api/groupes/${encodeURIComponent(groupId)}/qr-invitation`);
}

export async function apercuCodeQr(code: string): Promise<ApercuQr> {
  const r = await appeler('POST', '/api/invitations/qr/apercu', { code });
  return {
    group_name: texte(champ(r, 'group_name')),
    member_count: nombre(champ(r, 'member_count')),
  };
}

export async function accepterCodeQr(code: string): Promise<AcceptationQr> {
  const r = await appeler('POST', '/api/invitations/qr/acceptation', { code });
  return {
    ok: true,
    group_id: texte(champ(r, 'group_id')),
  };
}
