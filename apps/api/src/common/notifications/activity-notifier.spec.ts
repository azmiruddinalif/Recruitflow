import { describe, expect, it, vi } from 'vitest';
import { notifyActivity } from './activity-notifier';

function makeDb(options: { admins?: string[]; orgMetadata?: unknown } = {}) {
  return {
    organizationMember: {
      findMany: vi.fn().mockResolvedValue((options.admins ?? []).map((userId) => ({ userId }))),
    },
    organization: {
      findUnique: vi.fn().mockResolvedValue({
        metadata: options.orgMetadata ? JSON.stringify(options.orgMetadata) : null,
      }),
    },
    notification: {
      createMany: vi.fn().mockImplementation(({ data }) => Promise.resolve({ count: data.length })),
    },
  };
}

describe('notifyActivity', () => {
  it('notifies the actor, org admins and involved users once each, tagging the actor', async () => {
    const db = makeDb({ admins: ['admin_1', 'actor_1'] });

    const count = await notifyActivity(db as any, {
      organizationId: 'org_1',
      actorId: 'actor_1',
      type: 'APPLICATION_STAGE_CHANGED',
      title: 'Stage Updated',
      message: 'Moved to OFFER',
      recipientUserIds: ['manager_1', null, 'manager_1', undefined],
      metadata: { applicationId: 'app_1' },
    });

    expect(count).toBe(3);
    const rows = db.notification.createMany.mock.calls[0][0].data;
    expect(rows.map((r: any) => r.userId).sort()).toEqual(['actor_1', 'admin_1', 'manager_1']);
    expect(rows[0]).toMatchObject({
      organizationId: 'org_1',
      type: 'APPLICATION_STAGE_CHANGED',
      metadata: { applicationId: 'app_1', actorId: 'actor_1' },
    });
    expect(db.organizationMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ roleCode: 'ORG_ADMIN', isActive: true }) }),
    );
  });

  it('skips admins when includeAdmins is false', async () => {
    const db = makeDb({ admins: ['admin_1'] });
    await notifyActivity(db as any, {
      organizationId: 'org_1',
      actorId: 'actor_1',
      title: 'Private note',
      message: 'Only for the author',
      includeAdmins: false,
    });
    expect(db.organizationMember.findMany).not.toHaveBeenCalled();
    expect(db.notification.createMany.mock.calls[0][0].data.map((r: any) => r.userId)).toEqual(['actor_1']);
  });

  it('honours per-user preferences for in-app delivery and muted events', async () => {
    const db = makeDb({
      admins: ['admin_1', 'admin_2'],
      orgMetadata: {
        userNotificationPreferences: {
          admin_1: { events: { applicationStageChanged: false } },
          admin_2: { channels: { inApp: false } },
        },
      },
    });

    await notifyActivity(db as any, {
      organizationId: 'org_1',
      actorId: 'actor_1',
      eventKey: 'applicationStageChanged',
      title: 'Stage Updated',
      message: 'Moved',
    });

    expect(db.notification.createMany.mock.calls[0][0].data.map((r: any) => r.userId)).toEqual(['actor_1']);
  });

  it('redacts secrets in text and metadata', async () => {
    const db = makeDb();
    await notifyActivity(db as any, {
      organizationId: 'org_1',
      actorId: 'actor_1',
      title: 'Key sk-1234567890abcdef rotated',
      message: 'ok',
      metadata: { apiKey: 'sk-should-not-leak-123456' },
    });
    const row = db.notification.createMany.mock.calls[0][0].data[0];
    expect(row.title).toContain('[REDACTED_SECRET]');
    expect(row.metadata.apiKey).toBe('[REDACTED]');
  });

  it('is a no-op when the client has no notification delegate (partial test doubles)', async () => {
    await expect(
      notifyActivity({} as any, { organizationId: 'org_1', actorId: 'a', title: 't', message: 'm' }),
    ).resolves.toBe(0);
  });
});
