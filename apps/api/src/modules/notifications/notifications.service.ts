import { Injectable, NotFoundException } from '@nestjs/common';
import type { NotificationType, Prisma } from '@prisma/client';
import { Observable, Subject, filter, map } from 'rxjs';
import { sanitizeSensitiveMetadata } from '../../common/utils/secret-crypto.util';
import { PrismaService } from '../../database/prisma.service';

export interface NotificationPreferencesConfig {
  channels: {
    inApp: boolean;
    email: boolean;
    desktopPush: boolean;
  };
  events: {
    newCandidate: boolean;
    newApplication: boolean;
    interviewScheduled: boolean;
    interviewUpdated: boolean;
    interviewReminder: boolean;
    applicationStageChanged: boolean;
    teamInvitation: boolean;
    adminEvents: boolean;
  };
  quietHours: {
    enabled: boolean;
    startHourUtc: number;
    endHourUtc: number;
  };
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferencesConfig = {
  channels: {
    inApp: true,
    email: true,
    desktopPush: false,
  },
  events: {
    newCandidate: true,
    newApplication: true,
    interviewScheduled: true,
    interviewUpdated: true,
    interviewReminder: true,
    applicationStageChanged: true,
    teamInvitation: true,
    adminEvents: true,
  },
  quietHours: {
    enabled: false,
    startHourUtc: 22,
    endHourUtc: 7,
  },
};

export interface RealtimeNotificationEvent {
  userId: string;
  organizationId?: string | null;
  notification: {
    id: string;
    type: NotificationType;
    title: string;
    message: string;
    actionUrl: string | null;
    isRead: boolean;
    createdAt: Date;
    metadata?: unknown;
  };
}

const SECRET_TOKEN_REGEX = /(sk-[a-zA-Z0-9_-]{10,}|encv1:[a-f0-9:]+|whsec_[a-zA-Z0-9_-]{10,})/gi;

function sanitizeText(text: string): string {
  return text.replace(SECRET_TOKEN_REGEX, '[REDACTED_SECRET]');
}

@Injectable()
export class NotificationsService {
  private readonly eventBus$ = new Subject<RealtimeNotificationEvent>();

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Real-time Server-Sent Events (SSE) stream scoped to the authenticated user & active organization.
   */
  subscribeForUser(userId: string, organizationId?: string): Observable<{ data: unknown }> {
    return this.eventBus$.asObservable().pipe(
      filter(
        (evt) =>
          evt.userId === userId &&
          (!organizationId || !evt.organizationId || evt.organizationId === organizationId),
      ),
      map((evt) => ({ data: evt.notification })),
    );
  }

  async listForUser(
    userId: string,
    organizationId?: string,
    options?: { unreadOnly?: boolean; type?: NotificationType; limit?: number },
  ) {
    const where: Prisma.NotificationWhereInput = {
      userId,
      ...(organizationId ? { OR: [{ organizationId }, { organizationId: null }] } : {}),
      ...(options?.unreadOnly ? { isRead: false } : {}),
      ...(options?.type ? { type: options.type } : {}),
    };

    const [notifications, unreadCount, totalCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: Math.min(Math.max(options?.limit ?? 50, 1), 100),
      }),
      this.prisma.notification.count({
        where: {
          userId,
          isRead: false,
          ...(organizationId ? { OR: [{ organizationId }, { organizationId: null }] } : {}),
        },
      }),
      this.prisma.notification.count({ where }),
    ]);

    return {
      notifications: notifications.map((n) => ({
        ...n,
        title: sanitizeText(n.title),
        message: sanitizeText(n.message),
        metadata: n.metadata ? sanitizeSensitiveMetadata(n.metadata) : null,
      })),
      unreadCount,
      totalCount,
    };
  }

  async getUnreadCount(userId: string, organizationId?: string) {
    const unreadCount = await this.prisma.notification.count({
      where: {
        userId,
        isRead: false,
        ...(organizationId ? { OR: [{ organizationId }, { organizationId: null }] } : {}),
      },
    });
    return { unreadCount };
  }

  async markAsRead(userId: string, notificationId: string) {
    const existing = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId },
    });
    if (!existing) {
      throw new NotFoundException('Notification not found.');
    }

    return this.prisma.notification.update({
      where: { id: notificationId },
      data: { isRead: true, readAt: new Date() },
    });
  }

  async markAllAsRead(userId: string, organizationId?: string) {
    const result = await this.prisma.notification.updateMany({
      where: {
        userId,
        isRead: false,
        ...(organizationId ? { OR: [{ organizationId }, { organizationId: null }] } : {}),
      },
      data: { isRead: true, readAt: new Date() },
    });

    return { updated: true, count: result.count };
  }

  async deleteNotification(userId: string, notificationId: string) {
    const existing = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId },
    });
    if (!existing) {
      throw new NotFoundException('Notification not found.');
    }

    await this.prisma.notification.delete({
      where: { id: notificationId },
    });

    return { deleted: true, id: notificationId };
  }

  async getPreferences(userId: string, organizationId: string): Promise<NotificationPreferencesConfig> {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      include: { settings: true },
    });
    if (!org) {
      return DEFAULT_NOTIFICATION_PREFERENCES;
    }

    let parsedMeta: Record<string, unknown> = {};
    if (org.metadata) {
      try {
        parsedMeta = JSON.parse(org.metadata) as Record<string, unknown>;
      } catch {
        parsedMeta = {};
      }
    }

    const userPrefsMap = (parsedMeta.userNotificationPreferences ?? {}) as Record<
      string,
      Partial<NotificationPreferencesConfig>
    >;
    const orgPrefs = (parsedMeta.notificationPreferences ?? {}) as Partial<NotificationPreferencesConfig>;
    const userPrefs = userPrefsMap[userId] ?? {};

    return {
      channels: {
        ...DEFAULT_NOTIFICATION_PREFERENCES.channels,
        email: org.settings?.emailNotificationsEnabled ?? true,
        ...(orgPrefs.channels ?? {}),
        ...(userPrefs.channels ?? {}),
      },
      events: {
        ...DEFAULT_NOTIFICATION_PREFERENCES.events,
        ...(orgPrefs.events ?? {}),
        ...(userPrefs.events ?? {}),
      },
      quietHours: {
        ...DEFAULT_NOTIFICATION_PREFERENCES.quietHours,
        ...(orgPrefs.quietHours ?? {}),
        ...(userPrefs.quietHours ?? {}),
      },
    };
  }

  async updatePreferences(
    userId: string,
    organizationId: string,
    preferences: Partial<NotificationPreferencesConfig>,
  ): Promise<NotificationPreferencesConfig> {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      include: { settings: true },
    });
    if (!org) {
      throw new NotFoundException('Organization not found.');
    }

    let parsedMeta: Record<string, unknown> = {};
    if (org.metadata) {
      try {
        parsedMeta = JSON.parse(org.metadata) as Record<string, unknown>;
      } catch {
        parsedMeta = {};
      }
    }

    const current = await this.getPreferences(userId, organizationId);
    const merged: NotificationPreferencesConfig = {
      channels: {
        ...current.channels,
        ...(preferences.channels ?? {}),
      },
      events: {
        ...current.events,
        ...(preferences.events ?? {}),
      },
      quietHours: {
        ...current.quietHours,
        ...(preferences.quietHours ?? {}),
      },
    };

    const userPrefsMap = (parsedMeta.userNotificationPreferences ?? {}) as Record<
      string,
      NotificationPreferencesConfig
    >;
    userPrefsMap[userId] = merged;
    parsedMeta.userNotificationPreferences = userPrefsMap;

    await this.prisma.$transaction([
      this.prisma.organization.update({
        where: { id: organizationId },
        data: { metadata: JSON.stringify(parsedMeta) },
      }),
      this.prisma.activityLog.create({
        data: {
          organizationId,
          actorId: userId,
          entityType: 'NotificationPreferences',
          entityId: userId,
          action: 'notification.preferences_updated',
          description: 'Updated notification channel and event preferences',
        },
      }),
    ]);

    return merged;
  }

  private isEventEnabled(
    prefs: NotificationPreferencesConfig,
    eventKey?: keyof NotificationPreferencesConfig['events'],
  ): boolean {
    if (!prefs.channels.inApp) {
      return false;
    }
    if (!eventKey) {
      return true;
    }
    return prefs.events[eventKey] !== false;
  }

  /**
   * Creates a sanitized notification from an actual application event,
   * checks user preferences, persists to PostgreSQL, and pushes to real-time SSE subscribers.
   */
  async createEventNotification(params: {
    organizationId: string;
    recipientUserIds: string[];
    type: NotificationType;
    eventKey?: keyof NotificationPreferencesConfig['events'];
    title: string;
    message: string;
    actionUrl?: string;
    metadata?: Record<string, unknown>;
  }) {
    const uniqueUserIds = Array.from(new Set(params.recipientUserIds.filter(Boolean)));
    if (uniqueUserIds.length === 0) {
      return [];
    }

    const safeTitle = sanitizeText(params.title);
    const safeMessage = sanitizeText(params.message);
    const safeMetadata = params.metadata
      ? (sanitizeSensitiveMetadata(params.metadata) as Prisma.InputJsonValue)
      : undefined;

    const createdRecords = [];

    for (const uid of uniqueUserIds) {
      const prefs = await this.getPreferences(uid, params.organizationId);
      if (!this.isEventEnabled(prefs, params.eventKey)) {
        continue;
      }

      const record = await this.prisma.notification.create({
        data: {
          organizationId: params.organizationId,
          userId: uid,
          type: params.type,
          title: safeTitle,
          message: safeMessage,
          actionUrl: params.actionUrl ?? null,
          emailSent: prefs.channels.email,
          ...(safeMetadata !== undefined ? { metadata: safeMetadata } : {}),
        },
      });

      this.eventBus$.next({
        userId: uid,
        organizationId: params.organizationId,
        notification: record,
      });

      createdRecords.push(record);
    }

    return createdRecords;
  }

  /**
   * Scans upcoming interviews scheduled within the next 24 hours and dispatches
   * real INTERVIEW_REMINDER notifications to assigned participants and the scheduler.
   */
  async dispatchUpcomingInterviewReminders(organizationId: string, actorId: string) {
    const now = new Date();
    const in24Hours = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const upcomingInterviews = await this.prisma.interview.findMany({
      where: {
        organizationId,
        status: { in: ['SCHEDULED', 'RESCHEDULED'] },
        scheduledAt: {
          gte: now,
          lte: in24Hours,
        },
      },
      include: {
        application: {
          include: {
            candidate: { select: { fullName: true } },
            job: { select: { title: true } },
          },
        },
        participants: { select: { userId: true } },
      },
    });

    let dispatchedCount = 0;

    for (const interview of upcomingInterviews) {
      const recipientIds = [
        ...interview.participants.map((p) => p.userId),
        ...(interview.scheduledById ? [interview.scheduledById] : []),
      ];

      const created = await this.createEventNotification({
        organizationId,
        recipientUserIds: recipientIds,
        type: 'INTERVIEW_REMINDER',
        eventKey: 'interviewReminder',
        title: `Upcoming Interview Reminder: ${interview.application.candidate.fullName}`,
        message: `Reminder: "${interview.title}" for ${interview.application.job.title} is scheduled at ${interview.scheduledAt.toISOString()}.`,
        actionUrl: `/interviews`,
        metadata: {
          interviewId: interview.id,
          applicationId: interview.applicationId,
          scheduledAt: interview.scheduledAt.toISOString(),
        },
      });
      dispatchedCount += created.length;
    }

    await this.prisma.activityLog.create({
      data: {
        organizationId,
        actorId,
        entityType: 'Interview',
        entityId: organizationId,
        action: 'interview.reminders_dispatched',
        description: `Dispatched ${dispatchedCount} interview reminder notifications for ${upcomingInterviews.length} upcoming interviews`,
      },
    });

    return {
      interviewsChecked: upcomingInterviews.length,
      remindersDispatched: dispatchedCount,
    };
  }
}
