import { describe, expect, it, vi, beforeEach } from 'vitest';
import { firstValueFrom, take } from 'rxjs';
import { NotificationsService } from './notifications.service';

describe('NotificationsService', () => {
  let prismaMock: any;
  let service: NotificationsService;

  beforeEach(() => {
    let storedMetadata: string | null = null;

    prismaMock = {
      notification: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'notif_1',
            organizationId: 'org_1',
            userId: 'user_1',
            type: 'APPLICATION_CREATED',
            title: 'New Application from Sophia (sk-1234567890abcdef)',
            message: 'Candidate applied with token encv1:aa:bb:cc',
            actionUrl: '/applications',
            isRead: false,
            createdAt: new Date('2026-02-10T10:00:00Z'),
            metadata: {
              applicationId: 'app_1',
              apiKey: 'sk-secret-key-should-be-redacted',
              nested: { webhookSecret: 'whsec_1234567890abcdef' },
            },
          },
        ]),
        count: vi.fn().mockResolvedValue(1),
        findFirst: vi.fn().mockResolvedValue({
          id: 'notif_1',
          userId: 'user_1',
          isRead: false,
        }),
        create: vi.fn().mockImplementation(({ data }) =>
          Promise.resolve({
            id: `notif_${Date.now()}`,
            isRead: false,
            createdAt: new Date(),
            ...data,
          }),
        ),
        update: vi.fn().mockImplementation(({ where, data }) =>
          Promise.resolve({ id: where.id, ...data }),
        ),
        updateMany: vi.fn().mockResolvedValue({ count: 3 }),
        delete: vi.fn().mockResolvedValue({ id: 'notif_1' }),
      },
      organization: {
        findUnique: vi.fn().mockImplementation(() =>
          Promise.resolve({
            id: 'org_1',
            name: 'TalentScale Global',
            metadata: storedMetadata,
            settings: { emailNotificationsEnabled: true },
          }),
        ),
        update: vi.fn().mockImplementation(({ data }) => {
          storedMetadata = data.metadata;
          return Promise.resolve({ id: 'org_1', metadata: storedMetadata });
        }),
      },
      activityLog: {
        create: vi.fn().mockResolvedValue({ id: 'log_1' }),
      },
      interview: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'iv_1',
            applicationId: 'app_1',
            title: 'System Design Round',
            scheduledAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
            scheduledById: 'user_1',
            application: {
              candidate: { fullName: 'Sophia Lin' },
              job: { title: 'Principal Distributed Systems Engineer' },
            },
            participants: [{ userId: 'user_2' }],
          },
        ]),
      },
      $transaction: vi.fn().mockImplementation((ops) => {
        if (Array.isArray(ops)) return Promise.all(ops);
        return ops(prismaMock);
      }),
    };

    service = new NotificationsService(prismaMock);
  });

  it('scrubs sensitive tokens and metadata keys when listing notifications', async () => {
    const result = await service.listForUser('user_1', 'org_1');

    expect(result.unreadCount).toBe(1);
    expect(result.notifications).toHaveLength(1);
    const item = result.notifications[0];
    expect(item.title).not.toContain('sk-1234567890abcdef');
    expect(item.title).toContain('[REDACTED_SECRET]');
    expect(item.message).not.toContain('encv1:aa:bb:cc');
    expect((item.metadata as any).apiKey).toBe('[REDACTED]');
    expect((item.metadata as any).nested.webhookSecret).toBe('[REDACTED]');
    expect((item.metadata as any).applicationId).toBe('app_1');
  });

  it('persists and respects user notification preferences and emits real-time SSE events', async () => {
    const streamPromise = firstValueFrom(service.subscribeForUser('user_1', 'org_1').pipe(take(1)));

    const created = await service.createEventNotification({
      organizationId: 'org_1',
      recipientUserIds: ['user_1'],
      type: 'APPLICATION_STAGE_CHANGED',
      eventKey: 'applicationStageChanged',
      title: 'Stage Changed: Sophia Lin → OFFER',
      message: 'Application moved to OFFER stage',
      actionUrl: '/applications',
      metadata: { applicationId: 'app_1', secretToken: 'should-not-leak' },
    });

    expect(created).toHaveLength(1);
    expect((created[0].metadata as any).secretToken).toBe('[REDACTED]');

    const sseEvent = await streamPromise;
    expect((sseEvent.data as any).title).toBe('Stage Changed: Sophia Lin → OFFER');

    // Now disable applicationStageChanged in user preferences
    const updatedPrefs = await service.updatePreferences('user_1', 'org_1', {
      events: {
        newCandidate: true,
        newApplication: true,
        interviewScheduled: true,
        interviewUpdated: true,
        interviewReminder: true,
        applicationStageChanged: false,
        teamInvitation: true,
        adminEvents: true,
      },
    });
    expect(updatedPrefs.events.applicationStageChanged).toBe(false);

    // Subsequent applicationStageChanged event should be suppressed for user_1
    const suppressed = await service.createEventNotification({
      organizationId: 'org_1',
      recipientUserIds: ['user_1'],
      type: 'APPLICATION_STAGE_CHANGED',
      eventKey: 'applicationStageChanged',
      title: 'Should be suppressed',
      message: 'User disabled this event type',
    });
    expect(suppressed).toHaveLength(0);
  });

  it('dispatches upcoming interview reminders and records an audit log', async () => {
    const res = await service.dispatchUpcomingInterviewReminders('org_1', 'user_1');
    expect(res.interviewsChecked).toBe(1);
    expect(res.remindersDispatched).toBe(2); // user_1 (scheduler) + user_2 (participant)
    expect(prismaMock.activityLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'interview.reminders_dispatched',
        }),
      }),
    );
  });
});
