import type { NotificationType, Prisma, PrismaClient } from '@prisma/client';
import { sanitizeSensitiveMetadata } from '../utils/secret-crypto.util';

/**
 * Event switches a user can turn off in their notification preferences.
 * Mirrors NotificationPreferencesConfig['events'] in the notifications module.
 */
export type NotificationEventKey =
  | 'newCandidate'
  | 'newApplication'
  | 'interviewScheduled'
  | 'interviewUpdated'
  | 'interviewReminder'
  | 'applicationStageChanged'
  | 'teamInvitation'
  | 'adminEvents';

/** Works with the root Prisma client or an interactive-transaction client. */
type Db = Prisma.TransactionClient | PrismaClient;

export interface ActivityNotification {
  organizationId: string;
  /** The user who performed the action. Always notified, and recorded as metadata.actorId. */
  actorId?: string | null;
  type?: NotificationType;
  /** Preference switch that can silence this event. Omit for events that cannot be muted. */
  eventKey?: NotificationEventKey;
  title: string;
  message: string;
  actionUrl?: string;
  /** People directly involved (hiring manager, assigned recruiter, interview panel, ...). */
  recipientUserIds?: Array<string | null | undefined>;
  /** Also notify the organization's admins. Defaults to true. */
  includeAdmins?: boolean;
  metadata?: Record<string, unknown>;
}

const SECRET_TOKEN_REGEX = /(sk-[a-zA-Z0-9_-]{10,}|encv1:[a-f0-9:]+|whsec_[a-zA-Z0-9_-]{10,})/gi;

function sanitizeText(text: string): string {
  return text.replace(SECRET_TOKEN_REGEX, '[REDACTED_SECRET]');
}

type PrefsShape = {
  channels?: { inApp?: boolean };
  events?: Partial<Record<NotificationEventKey, boolean>>;
};

/**
 * Returns the user ids that have in-app notifications (and this event) enabled,
 * using the same org/user preference layering as NotificationsService.
 */
function filterByPreferences(
  userIds: string[],
  orgMetadata: string | null | undefined,
  eventKey: NotificationEventKey | undefined,
): string[] {
  let meta: Record<string, unknown> = {};
  if (orgMetadata) {
    try {
      meta = JSON.parse(orgMetadata) as Record<string, unknown>;
    } catch {
      meta = {};
    }
  }
  const orgPrefs = (meta.notificationPreferences ?? {}) as PrefsShape;
  const userPrefsMap = (meta.userNotificationPreferences ?? {}) as Record<string, PrefsShape>;

  return userIds.filter((uid) => {
    const userPrefs = userPrefsMap[uid] ?? {};
    const inApp = userPrefs.channels?.inApp ?? orgPrefs.channels?.inApp ?? true;
    if (!inApp) return false;
    if (!eventKey) return true;
    return (userPrefs.events?.[eventKey] ?? orgPrefs.events?.[eventKey] ?? true) !== false;
  });
}

/**
 * Creates in-app notifications for an action: the actor, the organization's
 * admins, and anyone directly involved. Pass the transaction client when called
 * inside a transaction so the notification commits (or rolls back) with the
 * action itself. Live delivery happens through the notifications SSE stream,
 * which picks up new rows from the database.
 */
export async function notifyActivity(db: Db, params: ActivityNotification): Promise<number> {
  // Unit-test doubles often stub only part of the Prisma client.
  if (typeof db.notification?.createMany !== 'function') return 0;

  const admins =
    params.includeAdmins === false || typeof db.organizationMember?.findMany !== 'function'
      ? []
      : await db.organizationMember.findMany({
          where: { organizationId: params.organizationId, roleCode: 'ORG_ADMIN', isActive: true },
          select: { userId: true },
        });

  const candidates = Array.from(
    new Set(
      [params.actorId, ...(params.recipientUserIds ?? []), ...admins.map((a) => a.userId)].filter(
        (id): id is string => Boolean(id),
      ),
    ),
  );
  if (candidates.length === 0) return 0;

  const org =
    typeof db.organization?.findUnique === 'function'
      ? await db.organization.findUnique({
          where: { id: params.organizationId },
          select: { metadata: true },
        })
      : null;
  const recipients = filterByPreferences(candidates, org?.metadata, params.eventKey);
  if (recipients.length === 0) return 0;

  const metadata = sanitizeSensitiveMetadata({
    ...(params.metadata ?? {}),
    ...(params.actorId ? { actorId: params.actorId } : {}),
  }) as Prisma.InputJsonValue;

  const result = await db.notification.createMany({
    data: recipients.map((userId) => ({
      organizationId: params.organizationId,
      userId,
      type: params.type ?? 'SYSTEM',
      title: sanitizeText(params.title),
      message: sanitizeText(params.message),
      actionUrl: params.actionUrl ?? null,
      metadata,
    })),
  });
  return result.count;
}
