import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { SettingsService } from './settings.service';

describe('SettingsService — Organization Settings, Encrypted Integrations & Security Policy', () => {
  let prismaMock: any;
  let service: SettingsService;
  let storedOrg: any;

  beforeEach(() => {
    storedOrg = {
      id: 'org_1',
      name: 'TalentScale Global',
      slug: 'talentscale-global',
      logo: '/logo/logo.svg',
      website: 'https://talentscale.io',
      industry: 'Enterprise Software',
      companySize: '51-200',
      description: 'Global technical recruiting firm',
      metadata: null,
      isActive: true,
      settings: {
        organizationId: 'org_1',
        defaultTimezone: 'UTC',
        defaultCurrency: 'USD',
        brandPrimaryColor: '#4F46E5',
        careerPageEnabled: true,
        allowAIResumeParsing: true,
        allowAICandidateMatching: true,
        emailNotificationsEnabled: true,
        pipelineStagesJson: null,
      },
    };

    prismaMock = {
      organization: {
        findUnique: vi.fn().mockImplementation(() => Promise.resolve({ ...storedOrg })),
        findFirst: vi.fn().mockResolvedValue(null),
        update: vi.fn().mockImplementation(({ data }) => {
          storedOrg = { ...storedOrg, ...data };
          return Promise.resolve(storedOrg);
        }),
      },
      organizationSettings: {
        findUnique: vi.fn().mockImplementation(() => Promise.resolve(storedOrg.settings)),
        upsert: vi.fn().mockImplementation(({ update, create }) => {
          storedOrg.settings = {
            ...storedOrg.settings,
            ...(update ?? create),
          };
          return Promise.resolve(storedOrg.settings);
        }),
      },
      aIProvider: {
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'aip_1', ...data })),
        update: vi.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'aip_1', ...data })),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      activityLog: {
        create: vi.fn().mockResolvedValue({ id: 'audit_1' }),
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'audit_1',
            organizationId: 'org_1',
            action: 'settings.integrations_updated',
            entityType: 'OrganizationIntegrations',
            description: 'Updated integrations',
            createdAt: new Date(),
            actor: { id: 'user_1', name: 'Admin', email: 'admin@recruitflow.io' },
            metadata: {
              provider: 'STRIPE',
              secretKey: 'sk_live_SUPER_SECRET_DO_NOT_LEAK',
            },
          },
        ]),
        count: vi.fn().mockResolvedValue(1),
      },
      notification: {
        create: vi.fn().mockResolvedValue({ id: 'notif_1' }),
      },
      $transaction: vi.fn().mockImplementation(async (arg) => {
        if (typeof arg === 'function') {
          return arg(prismaMock);
        }
        return Promise.all(arg);
      }),
    };

    service = new SettingsService(prismaMock);
  });

  it('encrypts sensitive integration credentials at rest and masks them in API responses', async () => {
    const result = await service.updateIntegrations('org_1', 'user_1', {
      email: {
        provider: 'SMTP',
        host: 'smtp.sendgrid.net',
        port: 587,
        username: 'apikey',
        password: 'SG.super_secret_smtp_password_9876',
        fromEmail: 'talent@talentscale.io',
      },
      storage: {
        provider: 'S3',
        bucket: 'talentscale-vault',
        region: 'us-east-1',
        accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
        secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      },
      stripe: {
        enabled: true,
        mode: 'LIVE',
        publishableKey: 'pk_live_12345',
        secretKey: 'sk_live_99998888777766665555',
        webhookSecret: 'whsec_11112222333344445555',
      },
    });

    // Verify stored metadata encrypted the secrets with AES-256-GCM (encv1 prefix)
    expect(storedOrg.metadata).toContain('encv1:');
    expect(storedOrg.metadata).not.toContain('SG.super_secret_smtp_password_9876');
    expect(storedOrg.metadata).not.toContain('wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY');
    expect(storedOrg.metadata).not.toContain('sk_live_99998888777766665555');

    // Verify response masks all secrets and never exposes plaintext
    expect(result.email.passwordMasked).toBe('••••••••••••9876');
    expect(result.storage.secretAccessKeyMasked).toBe('••••••••••••EKEY');
    expect(result.stripe.secretKeyMasked).toBe('••••••••••••5555');
    expect(result.stripe.webhookSecretMasked).toBe('••••••••••••5555');
    expect(JSON.stringify(result)).not.toContain('SG.super_secret_smtp_password_9876');
    expect(JSON.stringify(result)).not.toContain('sk_live_99998888777766665555');
  });

  it('persists departments, recruitment stages, security policies, and prevents ORG_ADMIN permission lockout', async () => {
    const depts = await service.updateDepartments('org_1', 'user_1', [
      { id: 'd1', name: 'Core Platform Engineering', code: 'PLAT', headName: 'Sophia Lin', targetHeadcount: 30, isActive: true },
    ]);
    expect(depts).toHaveLength(1);
    expect(depts[0].code).toBe('PLAT');

    const stages = await service.updateRecruitmentStages('org_1', 'user_1', [
      { status: 'NEW', label: 'Applied', order: 0, color: '#64748B', slaDays: 2, isTerminal: false },
      { status: 'HIRED', label: 'Hired', order: 1, color: '#059669', slaDays: 0, isTerminal: true },
    ]);
    expect(stages).toHaveLength(2);
    expect(stages[0].slaDays).toBe(2);

    const security = await service.updateSecurityPolicy('org_1', 'user_1', {
      enforceTwoFactor: true,
      sessionTimeoutMinutes: 120,
      allowedEmailDomains: ['TalentScale.io'],
    });
    expect(security.enforceTwoFactor).toBe(true);
    expect(security.sessionTimeoutMinutes).toBe(120);
    expect(security.allowedEmailDomains).toEqual(['talentscale.io']);

    await expect(
      service.updateRolePermissions('org_1', 'user_1', {
        roleCode: 'ORG_ADMIN',
        permissions: ['candidates.read'],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('redacts sensitive metadata fields when listing audit logs', async () => {
    const logs = await service.listAuditLogs('org_1');
    expect(logs.data).toHaveLength(1);
    expect((logs.data[0].metadata as any).secretKey).toBe('[REDACTED]');
  });
});
