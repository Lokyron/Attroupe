import { z } from 'zod';
import type { Base } from '../base.js';
import { nouvelIdentifiant } from '../identifiant.js';
import { baseDe, type PorteeUtilisateur } from '../portee-utilisateur.js';
import { creerScope } from '../scope.js';
import { executerEnTransaction, preparer, preparerTransverse } from '../sql.js';
import { urlAvatar } from './avatar.js';
import { enregistrerActionGroupe } from './journal.js';

// Lectures qui traversent les groupes par nature. Seul fichier autorisé à appeler
// `preparerTransverse` (ESLint + test) ; chaque texte SQL est figé dans `TEXTES_TRANSVERSES`
// (db/sql.ts) et un test compare cette liste aux appels de ce fichier.
// Toute fonction d'ici prend une `PorteeUtilisateur`, jamais un identifiant nu (une route ne peut pas
// lister les groupes d'un autre compte).

const MES_GROUPES = `SELECT g.id AS group_id, g.name AS name, g.slug AS slug, g.icon AS icon, m.id AS membership_id, m.role AS role
   FROM memberships AS m JOIN groups AS g ON g.id = m.group_id
   WHERE m.user_id = ? AND m.status = 'active' AND g.deleted_at IS NULL
   ORDER BY g.name, g.id`;

const groupeDeLUtilisateur = z.object({
  group_id: z.string(),
  name: z.string(),
  slug: z.string(),
  icon: z.string().nullable(),
  membership_id: z.string(),
  role: z.enum(['admin', 'member']),
});

export type GroupeDeLUtilisateur = z.infer<typeof groupeDeLUtilisateur>;

/** « Mes groupes » : les groupes où ce compte a une appartenance ACTIVE (groupes supprimés exclus). */
export function mesGroupes(portee: PorteeUtilisateur): GroupeDeLUtilisateur[] {
  return preparerTransverse(baseDe(portee), MES_GROUPES)
    .all(portee.userId)
    .map((ligne) => groupeDeLUtilisateur.parse(ligne));
}

// --- Corbeille des groupes et purge définitive -------------------------------------------------

const MES_GROUPES_SUPPRIMES = `SELECT g.id AS group_id, g.name AS name, g.slug AS slug, m.id AS membership_id, m.role AS role, g.deleted_at AS deleted_at
   FROM memberships AS m JOIN groups AS g ON g.id = m.group_id
   WHERE m.user_id = ? AND m.status = 'active' AND m.role = 'admin' AND g.deleted_at IS NOT NULL
   ORDER BY g.deleted_at DESC, g.name, g.id`;

const TOUS_GROUPES_IDS = `SELECT id FROM groups ORDER BY id`;

const GROUPES_EXPIRES = `SELECT id FROM groups WHERE deleted_at < ? ORDER BY deleted_at, id`;

const PURGER_JETONS_FLUX_GROUPE = `DELETE FROM calendar_feed_tokens WHERE group_id = ?`;
const PURGER_NOTIFICATIONS_GROUPE = `DELETE FROM notifications WHERE group_id = ?`;
const PURGER_EMAILS_GROUPE = `DELETE FROM email_outbox WHERE group_id = ?`;
const PURGER_PREFERENCES_GROUPE = `DELETE FROM notification_preferences WHERE group_id = ? AND group_id <> '*'`;

const groupeSupprimeDeLUtilisateur = z.object({
  group_id: z.string(),
  name: z.string(),
  slug: z.string(),
  membership_id: z.string(),
  role: z.literal('admin'),
  deleted_at: z.string(),
});

export type GroupeSupprimeDeLUtilisateur = z.infer<typeof groupeSupprimeDeLUtilisateur>;

const ligneIdGroupe = z.object({ id: z.string() });

/**
 * Ordre de suppression respectant les clés étrangères vers `events`, `date_polls`, `shopping_lists`,
 * `expenses`, `albums`, `threads` et `memberships`.
 */
const TABLES_GROUPE_A_PURGER = [
  'group_audit_logs',
  'group_qr_invites',
  'group_immich_configs',
  'personal_event_shares',
  'album_assets',
  'albums',
  'expense_closures',
  'settlements',
  'expense_shares',
  'expenses',
  'messages',
  'threads',
  'event_tasks',
  'shopping_items',
  'shopping_lists',
  'date_poll_votes',
  'date_poll_options',
  'event_attendances',
  'event_organizers',
  'events',
  'date_polls',
  'invitations',
  'memberships',
] as const;

function estAdminActifDuGroupe(base: Base, userId: string, groupId: string): boolean {
  return (
    preparer(
      base,
      "SELECT 1 FROM memberships WHERE group_id = ? AND user_id = ? AND status = 'active' AND role = 'admin'",
    ).get(groupId, userId) !== undefined
  );
}

function supprimerDependancesEtGroupe(base: Base, groupId: string): boolean {
  // Rompre les références circulaires (events <-> date_polls) et auto-références (events, messages).
  preparer(
    base,
    'UPDATE events SET source_date_poll_id = NULL, recurrence_parent_id = NULL, occurrence_date = NULL WHERE group_id = ?',
  ).run(groupId);
  preparer(base, 'UPDATE date_polls SET resulting_event_id = NULL WHERE group_id = ?').run(groupId);
  preparer(base, 'UPDATE messages SET reply_to_message_id = NULL WHERE group_id = ?').run(groupId);

  for (const table of TABLES_GROUPE_A_PURGER) {
    preparer(base, `DELETE FROM ${table} WHERE group_id = ?`).run(groupId);
  }

  preparerTransverse(base, PURGER_JETONS_FLUX_GROUPE).run(groupId);
  preparerTransverse(base, PURGER_NOTIFICATIONS_GROUPE).run(groupId);
  preparerTransverse(base, PURGER_EMAILS_GROUPE).run(groupId);
  preparerTransverse(base, PURGER_PREFERENCES_GROUPE).run(groupId);

  return preparer(base, 'DELETE FROM groups WHERE groups.id = ? AND deleted_at IS NOT NULL').run(groupId).changes === 1;
}

/** Groupes placés à la corbeille (`deleted_at IS NOT NULL`) dont le compte est administrateur actif. */
export function mesGroupesSupprimes(portee: PorteeUtilisateur): GroupeSupprimeDeLUtilisateur[] {
  return preparerTransverse(baseDe(portee), MES_GROUPES_SUPPRIMES)
    .all(portee.userId)
    .map((ligne) => groupeSupprimeDeLUtilisateur.parse(ligne));
}

/** Restaure un groupe supprimé logiquement si le compte en est administrateur actif. */
export function restaurerGroupe(portee: PorteeUtilisateur, groupId: string, maintenant: string): boolean {
  const base = baseDe(portee);
  return executerEnTransaction(base, () => {
    if (!estAdminActifDuGroupe(base, portee.userId, groupId)) return false;
    return (
      preparer(base, 'UPDATE groups AS g SET deleted_at = NULL, updated_at = ? WHERE g.id = ? AND g.deleted_at IS NOT NULL').run(
        maintenant,
        groupId,
      ).changes === 1
    );
  });
}

/**
 * Restaure un groupe supprimé logiquement et consigne `group.restored` dans son journal d'activité,
 * dans une seule transaction. Le `GroupScope` est ouvert ici (verrou n° 5 : seul `db/` et les
 * intergiciels appellent `creerScope`).
 */
export function restaurerGroupeAvecJournal(portee: PorteeUtilisateur, groupId: string, maintenant: string): boolean {
  const base = baseDe(portee);
  return executerEnTransaction(base, () => {
    if (!restaurerGroupe(portee, groupId, maintenant)) return false;
    const scope = creerScope(base, portee.userId, groupId);
    const nom = scope.groupe<{ name: string }>()?.name;
    enregistrerActionGroupe(scope, {
      action: 'group.restored',
      resourceType: 'group',
      resourceId: groupId,
      summary: nom !== undefined ? `Groupe « ${nom} » restauré` : 'Groupe restauré',
      createdAt: maintenant,
    });
    return true;
  });
}

/**
 * Supprime définitivement un groupe déjà à la corbeille (`deleted_at IS NOT NULL`) et toutes ses dépendances,
 * si et seulement si le compte en est administrateur actif.
 */
export function purgerGroupeDefinitivement(portee: PorteeUtilisateur, groupId: string): boolean {
  const base = baseDe(portee);
  return executerEnTransaction(base, () => {
    if (!estAdminActifDuGroupe(base, portee.userId, groupId)) return false;
    const supprime = preparer(base, 'SELECT 1 FROM groups AS g WHERE g.id = ? AND g.deleted_at IS NOT NULL').get(groupId);
    if (supprime === undefined) return false;
    return supprimerDependancesEtGroupe(base, groupId);
  });
}

/** Entretien : identifiants de tous les groupes, pour les tâches périodiques (ex. purge de corbeille). */
export function listerIdsGroupes(base: Base): string[] {
  return preparerTransverse(base, TOUS_GROUPES_IDS)
    .all()
    .map((ligne) => ligneIdGroupe.parse(ligne).id);
}

/** Entretien : supprime définitivement les groupes dont `deleted_at < avant` et toutes leurs dépendances. */
export function purgerGroupesExpires(base: Base, avant: string): number {
  return executerEnTransaction(base, () => {
    const ids = preparerTransverse(base, GROUPES_EXPIRES)
      .all(avant)
      .map((ligne) => ligneIdGroupe.parse(ligne).id);
    let total = 0;
    for (const groupId of ids) {
      if (supprimerDependancesEtGroupe(base, groupId)) total++;
    }
    return total;
  });
}

// --- Carte des connaissances (ADR-0019) ---------------------------------------------------------

const MES_CONNAISSANCES = `SELECT m2.user_id AS user_id, u.display_name AS display_name, u.avatar_updated_at AS avatar_updated_at,
          g.id AS group_id, g.name AS group_name
   FROM memberships AS m1
   JOIN groups AS g ON g.id = m1.group_id
   JOIN memberships AS m2 ON m2.group_id = m1.group_id
   JOIN users AS u ON u.id = m2.user_id
   WHERE m1.user_id = ? AND m1.status = 'active' AND g.deleted_at IS NULL
     AND m2.status = 'active' AND m2.user_id <> m1.user_id
     AND u.disabled_at IS NULL AND u.anonymized_at IS NULL
   ORDER BY u.display_name, m2.user_id, g.name, g.id`;

const MES_CONNEXIONS_CROISEES = `SELECT DISTINCT
          CASE WHEN ma.user_id < mb.user_id THEN ma.user_id ELSE mb.user_id END AS user_a,
          CASE WHEN ma.user_id < mb.user_id THEN mb.user_id ELSE ma.user_id END AS user_b
   FROM memberships AS ma
   JOIN memberships AS mb ON mb.group_id = ma.group_id AND ma.user_id < mb.user_id
   JOIN groups AS g3 ON g3.id = ma.group_id
   JOIN users AS ua ON ua.id = ma.user_id
   JOIN users AS ub ON ub.id = mb.user_id
   JOIN users AS moi ON moi.id = ?
   WHERE ma.status = 'active' AND mb.status = 'active' AND g3.deleted_at IS NULL
     AND moi.cross_group_links_visible = 1
     AND ua.cross_group_links_visible = 1 AND ua.disabled_at IS NULL AND ua.anonymized_at IS NULL
     AND ub.cross_group_links_visible = 1 AND ub.disabled_at IS NULL AND ub.anonymized_at IS NULL
     AND EXISTS (
       SELECT 1 FROM memberships AS m1
       JOIN memberships AS m2 ON m2.group_id = m1.group_id
       JOIN groups AS g1 ON g1.id = m1.group_id
       WHERE m1.user_id = moi.id AND m1.status = 'active' AND g1.deleted_at IS NULL
         AND m2.user_id = ma.user_id AND m2.status = 'active'
     )
     AND EXISTS (
       SELECT 1 FROM memberships AS m1
       JOIN memberships AS m2 ON m2.group_id = m1.group_id
       JOIN groups AS g2 ON g2.id = m1.group_id
       WHERE m1.user_id = moi.id AND m1.status = 'active' AND g2.deleted_at IS NULL
         AND m2.user_id = mb.user_id AND m2.status = 'active'
     )
     AND NOT EXISTS (
       SELECT 1 FROM memberships AS m_moi
       WHERE m_moi.group_id = ma.group_id AND m_moi.user_id = moi.id AND m_moi.status = 'active'
     )
   ORDER BY user_a, user_b`;

const ligneConnaissance = z.object({
  user_id: z.string(),
  display_name: z.string(),
  avatar_updated_at: z.string().nullable(),
  group_id: z.string(),
  group_name: z.string(),
});

const ligneConnexionCroisee = z.object({
  user_a: z.string(),
  user_b: z.string(),
});

export interface Connaissance {
  readonly user_id: string;
  readonly display_name: string;
  readonly avatar_url: string | null;
  readonly groupes: ReadonlyArray<{ readonly group_id: string; readonly name: string }>;
}

export interface ConnexionCroisee {
  readonly user_a: string;
  readonly user_b: string;
}

/** Personnes partageant au moins un groupe actif avec le compte, avec la liste des groupes communs. */
export function mesConnaissances(portee: PorteeUtilisateur): Connaissance[] {
  const lignes = preparerTransverse(baseDe(portee), MES_CONNAISSANCES)
    .all(portee.userId)
    .map((l) => ligneConnaissance.parse(l));
  const parUtilisateur = new Map<string, { display_name: string; avatar_url: string | null; groupes: Array<{ group_id: string; name: string }> }>();
  for (const l of lignes) {
    let entree = parUtilisateur.get(l.user_id);
    if (entree === undefined) {
      entree = {
        display_name: l.display_name,
        avatar_url: urlAvatar(l.user_id, l.avatar_updated_at),
        groupes: [],
      };
      parUtilisateur.set(l.user_id, entree);
    }
    entree.groupes.push({ group_id: l.group_id, name: l.group_name });
  }
  return Array.from(parUtilisateur, ([user_id, infos]) => ({
    user_id,
    display_name: infos.display_name,
    avatar_url: infos.avatar_url,
    groupes: infos.groupes,
  }));
}

/** Paires de connaissances directes qui partagent un groupe tiers sans le compte (sans révéler le groupe). */
export function mesConnexionsCroisees(portee: PorteeUtilisateur): ConnexionCroisee[] {
  return preparerTransverse(baseDe(portee), MES_CONNEXIONS_CROISEES)
    .all(portee.userId)
    .map((l) => ligneConnexionCroisee.parse(l));
}

// --- File d'e-mails (`email_outbox`) ------------------------------------------------------------
// La file est interne et globale : aucune colonne de compte, donc aucune portée. Elle n'est lue que par
// le service d'envoi (services/brevo.ts) et alimentée par les services qui créent une notification ou
// un jeton. Ces fonctions prennent donc la `Base` et non une portée : ce sont les seules de ce fichier
// à le faire, parce qu'elles n'ont pas de compte à servir. Elles ne reçoivent jamais d'identifiant
// venu d'une requête (l'`id` est généré ici ou relu de la file).

const ENFILER_EMAIL = `INSERT INTO email_outbox (id, to_email, template_key, payload_json, locale, status, attempts, next_attempt_at, created_at)
   VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, ?)`;

const EMAILS_DUS = `SELECT id, to_email, template_key, payload_json, locale, attempts
   FROM email_outbox WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY next_attempt_at, id LIMIT ?`;

const RESERVER_EMAIL = `UPDATE email_outbox SET next_attempt_at = ? WHERE id = ? AND status = 'pending'`;

// Le gabarit est vidé à l'envoi : inutile une fois l'e-mail parti (et il porte le nom et l'adresse de la personne).
const MARQUER_ENVOYE = `UPDATE email_outbox SET status = 'sent', sent_at = ?, provider_message_id = ?, payload_json = '{}', last_error = NULL
   WHERE id = ? AND status = 'pending'`;

const MARQUER_ECHEC = `UPDATE email_outbox SET status = ?, attempts = attempts + ?, next_attempt_at = ?, last_error = ?,
   payload_json = CASE WHEN ? = 'pending' THEN payload_json ELSE '{}' END
   WHERE id = ? AND status = 'pending'`;

export interface EmailAEnfiler {
  readonly to: string;
  readonly templateKey: string;
  /** Variables du gabarit : jamais de secret (un lien à jeton se fabrique à l'envoi, la file n'en garde que l'identifiant de ligne). */
  readonly payload: Readonly<Record<string, string>>;
  readonly locale?: string;
}

/** Met un e-mail en file. À appeler dans la transaction qui crée la cause de l'e-mail. Renvoie l'`id`. */
export function enfilerEmail(base: Base, email: EmailAEnfiler, maintenant: string): string {
  const id = nouvelIdentifiant();
  preparerTransverse(base, ENFILER_EMAIL).run(
    id,
    email.to,
    email.templateKey,
    JSON.stringify(email.payload),
    email.locale ?? 'fr',
    maintenant,
    maintenant,
  );
  return id;
}

const emailDu = z.object({
  id: z.string(),
  to_email: z.string(),
  template_key: z.string(),
  payload_json: z.string(),
  locale: z.string(),
  attempts: z.number().int(),
});

export type EmailDu = z.infer<typeof emailDu>;

/**
 * Prend (au plus `limite`) e-mails dus et les « réserve » : leur prochaine tentative est repoussée de
 * `bailMs`, pour qu'un envoi interrompu (arrêt du conteneur en pleine remise) soit repris plus tard sans
 * que deux remises simultanées partent sur le même e-mail. La réservation ne compte pas comme une tentative.
 */
export function reserverEmailsDus(base: Base, maintenant: string, finDuBail: string, limite: number): EmailDu[] {
  const lus = preparerTransverse(base, EMAILS_DUS).all(maintenant, limite).map((ligne) => emailDu.parse(ligne));
  const reserver = preparerTransverse(base, RESERVER_EMAIL);
  return lus.filter((email) => reserver.run(finDuBail, email.id).changes === 1);
}

/** L'e-mail est parti : le gabarit (et son lien à jeton) est effacé. */
export function marquerEmailEnvoye(base: Base, id: string, messageId: string | null, maintenant: string): void {
  preparerTransverse(base, MARQUER_ENVOYE).run(maintenant, messageId, id);
}

/**
 * Enregistre un échec : `pending` (nouvel essai à `prochaine`), `failed` (définitif) ou `abandoned` (plafond atteint).
 * `compterEssai` faux : panne de configuration (clé refusée), l'essai ne consomme pas le plafond.
 */
export function marquerEmailEchec(
  base: Base,
  id: string,
  statut: 'pending' | 'failed' | 'abandoned',
  prochaine: string,
  erreur: string,
  compterEssai = true,
): void {
  preparerTransverse(base, MARQUER_ECHEC).run(statut, compterEssai ? 1 : 0, prochaine, erreur.slice(0, 500), statut, id);
}

const NOTIFICATIONS_ATTENTE_RESUME = `SELECT n.id AS notification_id, n.user_id AS user_id, n.group_id AS group_id,
          g.name AS group_name, g.time_zone AS time_zone,
          u.email AS email, u.display_name AS display_name
   FROM notifications AS n
   JOIN groups AS g ON g.id = n.group_id
   JOIN memberships AS m ON m.user_id = n.user_id AND m.group_id = n.group_id
   JOIN users AS u ON u.id = n.user_id
   WHERE n.read_at IS NULL AND n.email_queued_at IS NULL AND n.email_sent_at IS NULL
     AND g.deleted_at IS NULL AND m.status = 'active'
     AND u.email_verified_at IS NOT NULL AND u.disabled_at IS NULL AND u.anonymized_at IS NULL
   ORDER BY n.user_id, n.group_id, n.created_at`;

const ligneNotificationAttenteResume = z.object({
  notification_id: z.string(),
  user_id: z.string(),
  group_id: z.string(),
  group_name: z.string(),
  time_zone: z.string(),
  email: z.string(),
  display_name: z.string(),
});

export type NotificationAttenteResume = z.infer<typeof ligneNotificationAttenteResume>;

/** Notifications non lues et pas encore mises en file d'e-mail, pour l'envoi des résumés quotidiens. */
export function listerNotificationsEnAttenteResume(base: Base): NotificationAttenteResume[] {
  return preparerTransverse(base, NOTIFICATIONS_ATTENTE_RESUME)
    .all()
    .map((ligne) => ligneNotificationAttenteResume.parse(ligne));
}

const PURGER_ABONNEMENTS_REVOQUES = `DELETE FROM calendar_feed_tokens WHERE revoked_at < ?`;

/**
 * Entretien : supprime les abonnements iCal révoqués avant `avant`. Renvoie le nombre de lignes. Un abonnement actif
 * (`revoked_at` nul) ne satisfait jamais la comparaison : il n'est jamais supprimé. Transverse car la tâche de fond traverse les comptes.
 */
export function purgerAbonnementsRevoques(base: Base, avant: string): number {
  return Number(preparerTransverse(base, PURGER_ABONNEMENTS_REVOQUES).run(avant).changes);
}

const SOURCES_AGENDA_A_FAIRE = `SELECT id, user_id FROM calendar_sources WHERE disabled_at IS NULL AND next_attempt_at <= ? ORDER BY next_attempt_at LIMIT ?`;

const ligneSourceAFaire = z.object({ id: z.string(), user_id: z.string() });

export type SourceAgendaAFaire = z.infer<typeof ligneSourceAFaire>;

/**
 * Synchronisation d'agenda entrante : sources actives dont l'échéance (`next_attempt_at`) est atteinte, les plus en retard d'abord.
 * Transverse car la tâche de fond traverse les comptes ; elle rouvre ensuite chaque source avec la portée de son propriétaire.
 */
export function sourcesAFaire(base: Base, maintenant: string, limite: number): SourceAgendaAFaire[] {
  return preparerTransverse(base, SOURCES_AGENDA_A_FAIRE)
    .all(maintenant, limite)
    .map((ligne) => ligneSourceAFaire.parse(ligne));
}
