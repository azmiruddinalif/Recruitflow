import { notifyActivity } from '../../common/notifications/activity-notifier';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ALL_PERMISSIONS,
  APPLICATION_PIPELINE_STAGES,
  ROLE_PERMISSION_MATRIX,
  slugify,
} from '@recruitflow/shared';
import type { AIProviderType, PermissionCode, SystemRoleCode } from '@recruitflow/types';
import {
  encryptProviderSecret,
  maskSecretValue,
  sanitizeSensitiveMetadata,
} from '../../common/utils/secret-crypto.util';
import { PrismaService } from '../../database/prisma.service';

export interface DepartmentConfigItem {
  id: string;
  name: string;
  code: string;
  headName?: string;
  targetHeadcount?: number;
  isActive: boolean;
}

export interface PipelineStageConfigItem {
  status: string;
  label: string;
  order: number;
  color: string;
  slaDays: number;
  isTerminal: boolean;
}

export interface EmailIntegrationConfig {
  provider: 'SMTP' | 'RESEND' | 'SENDGRID' | 'SES';
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  passwordEncrypted?: string | null;
  apiKeyEncrypted?: string | null;
  fromEmail: string;
  fromName: string;
}

export interface StorageIntegrationConfig {
  provider: 'LOCAL' | 'S3' | 'R2' | 'MINIO';
  bucket: string;
  region: string;
  endpoint: string;
  publicUrl?: string;
  accessKeyId: string;
  secretAccessKeyEncrypted?: string | null;
  maxUploadSizeMb: number;
}

export interface StripeIntegrationConfig {
  enabled: boolean;
  mode: 'TEST' | 'LIVE';
  publishableKey: string;
  secretKeyEncrypted?: string | null;
  webhookSecretEncrypted?: string | null;
}

export interface SecurityPolicyConfig {
  enforceTwoFactor: boolean;
  sessionTimeoutMinutes: number;
  allowedEmailDomains: string[];
  ipAllowlist: string[];
  passwordMinLength: number;
  requireSpecialChars: boolean;
  auditRetentionDays: number;
}

export interface CompanyInfoMetadata {
  headquarters?: string;
  supportEmail?: string;
  taxId?: string;
  brandSecondaryColor?: string;
  departments?: DepartmentConfigItem[];
  emailConfig?: EmailIntegrationConfig;
  storageConfig?: StorageIntegrationConfig;
  stripeConfig?: StripeIntegrationConfig;
  securityPolicy?: SecurityPolicyConfig;
  rolePermissionOverrides?: Partial<Record<SystemRoleCode, PermissionCode[]>>;
  notificationPreferences?: Record<string, unknown>;
  userNotificationPreferences?: Record<string, unknown>;
}

const DEFAULT_DEPARTMENTS: DepartmentConfigItem[] = [
  { id: 'dept_eng', name: 'Engineering', code: 'ENG', headName: 'Dr. Priya Patel', targetHeadcount: 45, isActive: true },
  { id: 'dept_prod', name: 'Product & Design', code: 'PROD', headName: 'Marcus Vance', targetHeadcount: 15, isActive: true },
  { id: 'dept_ai', name: 'AI & Data Science', code: 'AI', headName: 'Elena Rostova', targetHeadcount: 20, isActive: true },
  { id: 'dept_gtm', name: 'Go-To-Market & Sales', code: 'GTM', headName: 'Jordan Rivera', targetHeadcount: 25, isActive: true },
  { id: 'dept_ops', name: 'People & Operations', code: 'OPS', headName: 'Sarah Jenkins', targetHeadcount: 10, isActive: true },
];

const DEFAULT_PIPELINE_STAGES: PipelineStageConfigItem[] = APPLICATION_PIPELINE_STAGES.map(
  (s, idx) => ({
    status: s.status,
    label: s.label,
    order: s.order,
    color: ['#64748B', '#0284C7', '#4F46E5', '#7C3AED', '#9333EA', '#D97706', '#059669', '#DC2626', '#475569'][idx] ?? '#4F46E5',
    slaDays: s.isTerminal ? 0 : 5,
    isTerminal: s.isTerminal,
  }),
);

const DEFAULT_SECURITY_POLICY: SecurityPolicyConfig = {
  enforceTwoFactor: false,
  sessionTimeoutMinutes: 1440,
  allowedEmailDomains: [],
  ipAllowlist: [],
  passwordMinLength: 8,
  requireSpecialChars: true,
  auditRetentionDays: 365,
};

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  private parseOrgMetadata(raw: string | null | undefined): CompanyInfoMetadata {
    if (!raw) return {};
    try {
      return JSON.parse(raw) as CompanyInfoMetadata;
    } catch {
      return {};
    }
  }

  private maskIntegrationsForResponse(meta: CompanyInfoMetadata) {
    const emailConfig = meta.emailConfig ?? {
      provider: 'SMTP',
      enabled: true,
      host: process.env.SMTP_HOST || 'smtp.recruitflow.local',
      port: Number(process.env.SMTP_PORT || 587),
      secure: false,
      username: process.env.SMTP_USER || 'notifications@recruitflow.local',
      passwordEncrypted: null,
      apiKeyEncrypted: null,
      fromEmail: process.env.EMAIL_FROM || 'noreply@recruitflow.local',
      fromName: 'RecruitFlow Talent Suite',
    };

    const storageConfig = meta.storageConfig ?? {
      provider: (process.env.STORAGE_DRIVER?.toUpperCase() as 'LOCAL' | 'S3') || 'LOCAL',
      bucket: process.env.S3_BUCKET || 'recruitflow-resumes',
      region: process.env.S3_REGION || 'us-east-1',
      endpoint: process.env.S3_ENDPOINT || '',
      publicUrl: '',
      accessKeyId: process.env.S3_ACCESS_KEY_ID || '',
      secretAccessKeyEncrypted: null,
      maxUploadSizeMb: 10,
    };

    const stripeConfig = meta.stripeConfig ?? {
      enabled: Boolean(process.env.STRIPE_SECRET_KEY),
      mode: 'TEST',
      publishableKey: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || '',
      secretKeyEncrypted: process.env.STRIPE_SECRET_KEY
        ? encryptProviderSecret(process.env.STRIPE_SECRET_KEY)
        : null,
      webhookSecretEncrypted: process.env.STRIPE_WEBHOOK_SECRET
        ? encryptProviderSecret(process.env.STRIPE_WEBHOOK_SECRET)
        : null,
    };

    return {
      email: {
        provider: emailConfig.provider,
        enabled: emailConfig.enabled,
        host: emailConfig.host,
        port: emailConfig.port,
        secure: emailConfig.secure,
        username: emailConfig.username,
        fromEmail: emailConfig.fromEmail,
        fromName: emailConfig.fromName,
        passwordMasked: maskSecretValue(emailConfig.passwordEncrypted),
        apiKeyMasked: maskSecretValue(emailConfig.apiKeyEncrypted),
        hasPassword: Boolean(emailConfig.passwordEncrypted),
        hasApiKey: Boolean(emailConfig.apiKeyEncrypted),
      },
      storage: {
        provider: storageConfig.provider,
        bucket: storageConfig.bucket,
        region: storageConfig.region,
        endpoint: storageConfig.endpoint,
        publicUrl: storageConfig.publicUrl ?? '',
        accessKeyId: storageConfig.accessKeyId,
        maxUploadSizeMb: storageConfig.maxUploadSizeMb ?? 10,
        secretAccessKeyMasked: maskSecretValue(storageConfig.secretAccessKeyEncrypted),
        hasSecretAccessKey: Boolean(storageConfig.secretAccessKeyEncrypted),
      },
      stripe: {
        enabled: stripeConfig.enabled,
        mode: stripeConfig.mode,
        publishableKey: stripeConfig.publishableKey,
        secretKeyMasked: maskSecretValue(stripeConfig.secretKeyEncrypted),
        webhookSecretMasked: maskSecretValue(stripeConfig.webhookSecretEncrypted),
        hasSecretKey: Boolean(stripeConfig.secretKeyEncrypted),
        hasWebhookSecret: Boolean(stripeConfig.webhookSecretEncrypted),
      },
    };
  }

  async getOrganizationSettings(organizationId: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      include: { settings: true },
    });
    if (!org) throw new NotFoundException('Organization not found.');

    const meta = this.parseOrgMetadata(org.metadata);
    const stages = Array.isArray(org.settings?.pipelineStagesJson)
      ? (org.settings?.pipelineStagesJson as unknown as PipelineStageConfigItem[])
      : DEFAULT_PIPELINE_STAGES;

    return {
      ...org,
      metadata: undefined, // Never leak raw metadata blob containing encrypted secrets
      companyInfo: {
        headquarters: meta.headquarters ?? '',
        supportEmail: meta.supportEmail ?? '',
        taxId: meta.taxId ?? '',
        brandSecondaryColor: meta.brandSecondaryColor ?? '#6366F1',
      },
      departments: meta.departments ?? DEFAULT_DEPARTMENTS,
      recruitmentStages: stages,
      securityPolicy: {
        ...DEFAULT_SECURITY_POLICY,
        ...(meta.securityPolicy ?? {}),
      },
      integrations: this.maskIntegrationsForResponse(meta),
    };
  }

  async updateOrganizationSettings(
    organizationId: string,
    userId: string,
    data: {
      name?: string;
      slug?: string;
      logo?: string | null;
      industry?: string;
      companySize?: string;
      website?: string;
      description?: string;
      headquarters?: string;
      supportEmail?: string;
      taxId?: string;
      defaultTimezone?: string;
      defaultCurrency?: string;
      brandPrimaryColor?: string;
      brandSecondaryColor?: string;
      careerPageEnabled?: boolean;
      allowAIResumeParsing?: boolean;
      allowAICandidateMatching?: boolean;
      defaultAIProvider?: AIProviderType;
      emailNotificationsEnabled?: boolean;
    },
  ) {
    const existingOrg = await this.prisma.organization.findUnique({
      where: { id: organizationId },
    });
    if (!existingOrg) throw new NotFoundException('Organization not found.');

    if (data.slug && slugify(data.slug) !== existingOrg.slug) {
      const normalizedSlug = slugify(data.slug);
      const conflict = await this.prisma.organization.findFirst({
        where: { slug: normalizedSlug, id: { not: organizationId } },
      });
      if (conflict) {
        throw new ConflictException(`Organization slug "${normalizedSlug}" is already in use.`);
      }
    }

    const meta = this.parseOrgMetadata(existingOrg.metadata);
    if (data.headquarters !== undefined) meta.headquarters = data.headquarters;
    if (data.supportEmail !== undefined) meta.supportEmail = data.supportEmail;
    if (data.taxId !== undefined) meta.taxId = data.taxId;
    if (data.brandSecondaryColor !== undefined) meta.brandSecondaryColor = data.brandSecondaryColor;

    await this.prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id: organizationId },
        data: {
          ...(data.name !== undefined ? { name: data.name.trim() } : {}),
          ...(data.slug !== undefined ? { slug: slugify(data.slug) } : {}),
          ...(data.logo !== undefined ? { logo: data.logo } : {}),
          ...(data.industry !== undefined ? { industry: data.industry } : {}),
          ...(data.companySize !== undefined ? { companySize: data.companySize } : {}),
          ...(data.website !== undefined ? { website: data.website } : {}),
          ...(data.description !== undefined ? { description: data.description } : {}),
          metadata: JSON.stringify(meta),
        },
      });

      await tx.organizationSettings.upsert({
        where: { organizationId },
        update: {
          ...(data.defaultTimezone !== undefined ? { defaultTimezone: data.defaultTimezone } : {}),
          ...(data.defaultCurrency !== undefined ? { defaultCurrency: data.defaultCurrency } : {}),
          ...(data.brandPrimaryColor !== undefined
            ? { brandPrimaryColor: data.brandPrimaryColor }
            : {}),
          ...(data.careerPageEnabled !== undefined
            ? { careerPageEnabled: data.careerPageEnabled }
            : {}),
          ...(data.allowAIResumeParsing !== undefined
            ? { allowAIResumeParsing: data.allowAIResumeParsing }
            : {}),
          ...(data.allowAICandidateMatching !== undefined
            ? { allowAICandidateMatching: data.allowAICandidateMatching }
            : {}),
          ...(data.defaultAIProvider !== undefined
            ? { defaultAIProvider: data.defaultAIProvider }
            : {}),
          ...(data.emailNotificationsEnabled !== undefined
            ? { emailNotificationsEnabled: data.emailNotificationsEnabled }
            : {}),
        },
        create: {
          organizationId,
          defaultTimezone: data.defaultTimezone ?? 'UTC',
          defaultCurrency: data.defaultCurrency ?? 'USD',
          brandPrimaryColor: data.brandPrimaryColor ?? '#4F46E5',
          careerPageEnabled: data.careerPageEnabled ?? true,
          allowAIResumeParsing: data.allowAIResumeParsing ?? true,
          allowAICandidateMatching: data.allowAICandidateMatching ?? true,
          defaultAIProvider: data.defaultAIProvider,
          emailNotificationsEnabled: data.emailNotificationsEnabled ?? true,
        },
      });

      await tx.activityLog.create({
        data: {
          organizationId,
          actorId: userId,
          entityType: 'ORGANIZATION_SETTINGS',
          entityId: organizationId,
          action: 'SETTINGS_UPDATED',
          description: 'Updated organization profile, branding, and company information',
        },
      });
    });

    return this.getOrganizationSettings(organizationId);
  }

  async getDepartments(organizationId: string): Promise<DepartmentConfigItem[]> {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!org) throw new NotFoundException('Organization not found.');
    const meta = this.parseOrgMetadata(org.metadata);
    return meta.departments ?? DEFAULT_DEPARTMENTS;
  }

  async updateDepartments(
    organizationId: string,
    actorId: string,
    departments: DepartmentConfigItem[],
  ): Promise<DepartmentConfigItem[]> {
    if (!Array.isArray(departments) || departments.length === 0) {
      throw new BadRequestException('At least one department is required.');
    }
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!org) throw new NotFoundException('Organization not found.');

    const meta = this.parseOrgMetadata(org.metadata);
    const cleaned = departments.map((d, idx) => ({
      id: d.id || `dept_${idx + 1}`,
      name: d.name.trim(),
      code: (d.code || d.name.slice(0, 4)).trim().toUpperCase(),
      headName: d.headName?.trim() || '',
      targetHeadcount: Number(d.targetHeadcount ?? 0),
      isActive: d.isActive !== false,
    }));
    meta.departments = cleaned;

    await this.prisma.$transaction([
      this.prisma.organization.update({
        where: { id: organizationId },
        data: { metadata: JSON.stringify(meta) },
      }),
      this.prisma.activityLog.create({
        data: {
          organizationId,
          actorId,
          entityType: 'OrganizationDepartments',
          entityId: organizationId,
          action: 'settings.departments_updated',
          description: `Updated ${cleaned.length} organization departments`,
        },
      }),
    ]);

    await notifyActivity(this.prisma, {
      organizationId,
      actorId,
      eventKey: 'adminEvents',
      title: 'Departments updated',
      message: `The organization now has ${cleaned.length} departments.`,
      actionUrl: '/settings',
      metadata: { eventType: 'ADMIN_EVENT', section: 'departments' },
    });

    return cleaned;
  }

  async getRecruitmentStages(organizationId: string): Promise<PipelineStageConfigItem[]> {
    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId },
    });
    if (settings?.pipelineStagesJson && Array.isArray(settings.pipelineStagesJson)) {
      return settings.pipelineStagesJson as unknown as PipelineStageConfigItem[];
    }
    return DEFAULT_PIPELINE_STAGES;
  }

  async updateRecruitmentStages(
    organizationId: string,
    actorId: string,
    stages: PipelineStageConfigItem[],
  ): Promise<PipelineStageConfigItem[]> {
    if (!Array.isArray(stages) || stages.length < 2) {
      throw new BadRequestException('At least two recruitment pipeline stages are required.');
    }

    const sorted = [...stages]
      .sort((a, b) => a.order - b.order)
      .map((s, idx) => ({
        status: s.status.trim().toUpperCase(),
        label: s.label.trim(),
        order: idx,
        color: s.color || '#4F46E5',
        slaDays: Math.max(0, Number(s.slaDays ?? 5)),
        isTerminal: Boolean(s.isTerminal),
      }));

    await this.prisma.$transaction([
      this.prisma.organizationSettings.upsert({
        where: { organizationId },
        create: {
          organizationId,
          pipelineStagesJson: sorted as unknown as object,
        },
        update: {
          pipelineStagesJson: sorted as unknown as object,
        },
      }),
      this.prisma.activityLog.create({
        data: {
          organizationId,
          actorId,
          entityType: 'PipelineStages',
          entityId: organizationId,
          action: 'settings.stages_updated',
          description: `Configured ${sorted.length} recruitment pipeline stages`,
        },
      }),
    ]);

    await notifyActivity(this.prisma, {
      organizationId,
      actorId,
      eventKey: 'adminEvents',
      title: 'Recruitment pipeline updated',
      message: `The recruitment pipeline now has ${sorted.length} stages.`,
      actionUrl: '/settings',
      metadata: { eventType: 'ADMIN_EVENT', section: 'pipelineStages' },
    });

    return sorted;
  }

  async getRolesAndPermissions(organizationId: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!org) throw new NotFoundException('Organization not found.');
    const meta = this.parseOrgMetadata(org.metadata);
    const overrides = meta.rolePermissionOverrides ?? {};

    const roles: SystemRoleCode[] = [
      'SUPER_ADMIN',
      'ORG_ADMIN',
      'HIRING_MANAGER',
      'RECRUITER',
      'INTERVIEWER',
    ];

    return {
      permissions: ALL_PERMISSIONS,
      roles: roles.map((roleCode) => ({
        roleCode,
        isEditable: roleCode !== 'SUPER_ADMIN' && roleCode !== 'ORG_ADMIN',
        permissions:
          roleCode === 'SUPER_ADMIN' || roleCode === 'ORG_ADMIN'
            ? ROLE_PERMISSION_MATRIX[roleCode]
            : (overrides[roleCode] ?? ROLE_PERMISSION_MATRIX[roleCode]),
      })),
    };
  }

  async updateRolePermissions(
    organizationId: string,
    actorId: string,
    payload: { roleCode: SystemRoleCode; permissions: PermissionCode[] },
  ) {
    if (payload.roleCode === 'SUPER_ADMIN' || payload.roleCode === 'ORG_ADMIN') {
      throw new BadRequestException(
        `${payload.roleCode} permissions are locked to prevent administrative lockout.`,
      );
    }

    const validCodes = new Set(ALL_PERMISSIONS.map((p) => p.code));
    const filtered = payload.permissions.filter((p) => validCodes.has(p) && !p.startsWith('admin.'));

    const org = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!org) throw new NotFoundException('Organization not found.');
    const meta = this.parseOrgMetadata(org.metadata);
    meta.rolePermissionOverrides = {
      ...(meta.rolePermissionOverrides ?? {}),
      [payload.roleCode]: filtered,
    };

    await this.prisma.$transaction([
      this.prisma.organization.update({
        where: { id: organizationId },
        data: { metadata: JSON.stringify(meta) },
      }),
      this.prisma.activityLog.create({
        data: {
          organizationId,
          actorId,
          entityType: 'RolePermissions',
          entityId: payload.roleCode,
          action: 'settings.role_permissions_updated',
          description: `Updated permissions for role ${payload.roleCode} (${filtered.length} permissions granted)`,
        },
      }),
    ]);

    await notifyActivity(this.prisma, {
      organizationId,
      actorId,
      eventKey: 'adminEvents',
      title: `Role permissions updated: ${payload.roleCode}`,
      message: `${payload.roleCode} now has ${filtered.length} permissions.`,
      actionUrl: '/settings',
      metadata: { eventType: 'ADMIN_EVENT', section: 'rolePermissions', roleCode: payload.roleCode },
    });

    return this.getRolesAndPermissions(organizationId);
  }

  async getIntegrations(organizationId: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!org) throw new NotFoundException('Organization not found.');
    const meta = this.parseOrgMetadata(org.metadata);
    const aiProviders = await this.listOrganizationAIProviders(organizationId);

    return {
      ...this.maskIntegrationsForResponse(meta),
      aiProviders,
    };
  }

  async updateIntegrations(
    organizationId: string,
    actorId: string,
    payload: {
      email?: {
        provider?: 'SMTP' | 'RESEND' | 'SENDGRID' | 'SES';
        enabled?: boolean;
        host?: string;
        port?: number;
        secure?: boolean;
        username?: string;
        password?: string;
        apiKey?: string;
        fromEmail?: string;
        fromName?: string;
      };
      storage?: {
        provider?: 'LOCAL' | 'S3' | 'R2' | 'MINIO';
        bucket?: string;
        region?: string;
        endpoint?: string;
        publicUrl?: string;
        accessKeyId?: string;
        secretAccessKey?: string;
        maxUploadSizeMb?: number;
      };
      stripe?: {
        enabled?: boolean;
        mode?: 'TEST' | 'LIVE';
        publishableKey?: string;
        secretKey?: string;
        webhookSecret?: string;
      };
    },
  ) {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!org) throw new NotFoundException('Organization not found.');
    const meta = this.parseOrgMetadata(org.metadata);

    const updatedSections: string[] = [];

    if (payload.email) {
      const currentEmail = meta.emailConfig ?? {
        provider: 'SMTP',
        enabled: true,
        host: 'smtp.recruitflow.local',
        port: 587,
        secure: false,
        username: '',
        passwordEncrypted: null,
        apiKeyEncrypted: null,
        fromEmail: 'noreply@recruitflow.local',
        fromName: org.name,
      };

      meta.emailConfig = {
        provider: payload.email.provider ?? currentEmail.provider,
        enabled: payload.email.enabled ?? currentEmail.enabled,
        host: payload.email.host ?? currentEmail.host,
        port: Number(payload.email.port ?? currentEmail.port),
        secure: payload.email.secure ?? currentEmail.secure,
        username: payload.email.username ?? currentEmail.username,
        fromEmail: payload.email.fromEmail ?? currentEmail.fromEmail,
        fromName: payload.email.fromName ?? currentEmail.fromName,
        passwordEncrypted: payload.email.password
          ? encryptProviderSecret(payload.email.password)
          : currentEmail.passwordEncrypted,
        apiKeyEncrypted: payload.email.apiKey
          ? encryptProviderSecret(payload.email.apiKey)
          : currentEmail.apiKeyEncrypted,
      };
      updatedSections.push(`Email (${meta.emailConfig.provider})`);
    }

    if (payload.storage) {
      const currentStorage = meta.storageConfig ?? {
        provider: 'LOCAL',
        bucket: 'recruitflow-resumes',
        region: 'us-east-1',
        endpoint: '',
        publicUrl: '',
        accessKeyId: '',
        secretAccessKeyEncrypted: null,
        maxUploadSizeMb: 10,
      };

      meta.storageConfig = {
        provider: payload.storage.provider ?? currentStorage.provider,
        bucket: payload.storage.bucket ?? currentStorage.bucket,
        region: payload.storage.region ?? currentStorage.region,
        endpoint: payload.storage.endpoint ?? currentStorage.endpoint,
        publicUrl: payload.storage.publicUrl ?? currentStorage.publicUrl,
        accessKeyId: payload.storage.accessKeyId ?? currentStorage.accessKeyId,
        maxUploadSizeMb: Number(payload.storage.maxUploadSizeMb ?? currentStorage.maxUploadSizeMb),
        secretAccessKeyEncrypted: payload.storage.secretAccessKey
          ? encryptProviderSecret(payload.storage.secretAccessKey)
          : currentStorage.secretAccessKeyEncrypted,
      };
      updatedSections.push(`Storage (${meta.storageConfig.provider})`);
    }

    if (payload.stripe) {
      const currentStripe = meta.stripeConfig ?? {
        enabled: false,
        mode: 'TEST',
        publishableKey: '',
        secretKeyEncrypted: null,
        webhookSecretEncrypted: null,
      };

      meta.stripeConfig = {
        enabled: payload.stripe.enabled ?? currentStripe.enabled,
        mode: payload.stripe.mode ?? currentStripe.mode,
        publishableKey: payload.stripe.publishableKey ?? currentStripe.publishableKey,
        secretKeyEncrypted: payload.stripe.secretKey
          ? encryptProviderSecret(payload.stripe.secretKey)
          : currentStripe.secretKeyEncrypted,
        webhookSecretEncrypted: payload.stripe.webhookSecret
          ? encryptProviderSecret(payload.stripe.webhookSecret)
          : currentStripe.webhookSecretEncrypted,
      };
      updatedSections.push(`Stripe (${meta.stripeConfig.mode})`);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id: organizationId },
        data: { metadata: JSON.stringify(meta) },
      });

      await tx.activityLog.create({
        data: {
          organizationId,
          actorId,
          entityType: 'OrganizationIntegrations',
          entityId: organizationId,
          action: 'settings.integrations_updated',
          description: `Updated integration settings: ${updatedSections.join(', ') || 'General'}`,
        },
      });

      await notifyActivity(tx, {
        organizationId,
        actorId,
        eventKey: 'adminEvents',
        title: 'Integration Configuration Updated',
        message: `Administrator updated integration settings: ${updatedSections.join(', ') || 'Configuration'}.`,
        actionUrl: '/settings',
        metadata: { eventType: 'ADMIN_EVENT', updatedSections },
      });
    });

    return this.getIntegrations(organizationId);
  }

  async getSecurityPolicy(organizationId: string): Promise<SecurityPolicyConfig> {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!org) throw new NotFoundException('Organization not found.');
    const meta = this.parseOrgMetadata(org.metadata);
    return {
      ...DEFAULT_SECURITY_POLICY,
      ...(meta.securityPolicy ?? {}),
    };
  }

  async updateSecurityPolicy(
    organizationId: string,
    actorId: string,
    policy: Partial<SecurityPolicyConfig>,
  ): Promise<SecurityPolicyConfig> {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!org) throw new NotFoundException('Organization not found.');
    const meta = this.parseOrgMetadata(org.metadata);

    const updatedPolicy: SecurityPolicyConfig = {
      ...DEFAULT_SECURITY_POLICY,
      ...(meta.securityPolicy ?? {}),
      ...(policy.enforceTwoFactor !== undefined
        ? { enforceTwoFactor: Boolean(policy.enforceTwoFactor) }
        : {}),
      ...(policy.sessionTimeoutMinutes !== undefined
        ? { sessionTimeoutMinutes: Math.max(15, Number(policy.sessionTimeoutMinutes)) }
        : {}),
      ...(policy.allowedEmailDomains !== undefined
        ? { allowedEmailDomains: policy.allowedEmailDomains.map((d) => d.trim().toLowerCase()).filter(Boolean) }
        : {}),
      ...(policy.ipAllowlist !== undefined
        ? { ipAllowlist: policy.ipAllowlist.map((ip) => ip.trim()).filter(Boolean) }
        : {}),
      ...(policy.passwordMinLength !== undefined
        ? { passwordMinLength: Math.min(64, Math.max(8, Number(policy.passwordMinLength))) }
        : {}),
      ...(policy.requireSpecialChars !== undefined
        ? { requireSpecialChars: Boolean(policy.requireSpecialChars) }
        : {}),
      ...(policy.auditRetentionDays !== undefined
        ? { auditRetentionDays: Math.max(30, Number(policy.auditRetentionDays)) }
        : {}),
    };

    meta.securityPolicy = updatedPolicy;

    await this.prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id: organizationId },
        data: { metadata: JSON.stringify(meta) },
      });

      await tx.activityLog.create({
        data: {
          organizationId,
          actorId,
          entityType: 'SecurityPolicy',
          entityId: organizationId,
          action: 'security.policy_updated',
          description: `Updated security policy (2FA=${updatedPolicy.enforceTwoFactor}, timeout=${updatedPolicy.sessionTimeoutMinutes}m)`,
        },
      });

      await notifyActivity(tx, {
        organizationId,
        actorId,
        eventKey: 'adminEvents',
        title: 'Security Policy Updated',
        message: `Organization security settings were updated (2FA Enforcement: ${updatedPolicy.enforceTwoFactor ? 'Enabled' : 'Optional'}).`,
        actionUrl: '/settings',
        metadata: { eventType: 'ADMIN_EVENT' },
      });
    });

    return updatedPolicy;
  }

  async listAuditLogs(
    organizationId: string,
    query?: {
      action?: string;
      entityType?: string;
      actorId?: string;
      search?: string;
      limit?: number;
      page?: number;
    },
  ) {
    const page = Math.max(1, Number(query?.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(query?.limit ?? 50)));
    const skip = (page - 1) * limit;

    const where = {
      organizationId,
      ...(query?.action ? { action: { contains: query.action, mode: 'insensitive' as const } } : {}),
      ...(query?.entityType
        ? { entityType: { equals: query.entityType, mode: 'insensitive' as const } }
        : {}),
      ...(query?.actorId ? { actorId: query.actorId } : {}),
      ...(query?.search
        ? {
            OR: [
              { description: { contains: query.search, mode: 'insensitive' as const } },
              { action: { contains: query.search, mode: 'insensitive' as const } },
              { entityType: { contains: query.search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.activityLog.findMany({
        where,
        include: {
          actor: { select: { id: true, name: true, email: true, image: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.activityLog.count({ where }),
    ]);

    return {
      data: items.map((item) => ({
        ...item,
        metadata: item.metadata ? sanitizeSensitiveMetadata(item.metadata) : null,
      })),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async getSuperAdminOverview() {
    const [
      organizationsCount,
      usersCount,
      candidatesCount,
      jobsCount,
      applicationsCount,
      aiCallsCount,
      organizations,
      users,
      aiProviders,
      auditLogs,
    ] = await Promise.all([
      this.prisma.organization.count({ where: { deletedAt: null } }),
      this.prisma.user.count({ where: { deletedAt: null } }),
      this.prisma.candidate.count({ where: { deletedAt: null } }),
      this.prisma.job.count({ where: { deletedAt: null } }),
      this.prisma.jobApplication.count({ where: { deletedAt: null } }),
      this.prisma.aIUsageLog.count(),
      this.prisma.organization.findMany({
        where: { deletedAt: null },
        include: {
          subscription: { include: { plan: true } },
          _count: {
            select: { members: true, jobs: true, candidates: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.user.findMany({
        where: { deletedAt: null },
        select: {
          id: true,
          name: true,
          email: true,
          isSuperAdmin: true,
          isActive: true,
          createdAt: true,
          memberships: {
            include: { organization: { select: { id: true, name: true } } },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.aIProvider.findMany({
        where: { organizationId: null },
        orderBy: { provider: 'asc' },
      }),
      this.prisma.activityLog.findMany({
        include: {
          actor: { select: { name: true, email: true } },
          organization: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
    ]);

    return {
      metrics: {
        organizationsCount,
        usersCount,
        candidatesCount,
        jobsCount,
        applicationsCount,
        aiCallsCount,
      },
      organizations: organizations.map((o) => ({ ...o, metadata: undefined })),
      users,
      aiProviders: aiProviders.map((p) => ({
        ...p,
        apiKeyEncrypted: maskSecretValue(p.apiKeyEncrypted),
      })),
      auditLogs: auditLogs.map((l) => ({
        ...l,
        metadata: l.metadata ? sanitizeSensitiveMetadata(l.metadata) : null,
      })),
    };
  }

  async upsertGlobalAIProvider(
    actorId: string,
    payload: {
      provider: AIProviderType;
      displayName: string;
      apiKey?: string;
      defaultModel: string;
      isEnabled: boolean;
      isDefault?: boolean;
    },
  ) {
    const existing = await this.prisma.aIProvider.findFirst({
      where: { organizationId: null, provider: payload.provider },
    });

    const record = existing
      ? await this.prisma.aIProvider.update({
          where: { id: existing.id },
          data: {
            displayName: payload.displayName,
            defaultModel: payload.defaultModel,
            isEnabled: payload.isEnabled,
            isDefault: payload.isDefault ?? existing.isDefault,
            ...(payload.apiKey ? { apiKeyEncrypted: encryptProviderSecret(payload.apiKey) } : {}),
          },
        })
      : await this.prisma.aIProvider.create({
          data: {
            organizationId: null,
            provider: payload.provider,
            displayName: payload.displayName,
            apiKeyEncrypted: payload.apiKey ? encryptProviderSecret(payload.apiKey) : null,
            defaultModel: payload.defaultModel,
            isEnabled: payload.isEnabled,
            isDefault: payload.isDefault ?? false,
          },
        });

    await this.prisma.activityLog.create({
      data: {
        actorId,
        entityType: 'AI_PROVIDER',
        entityId: record.id,
        action: 'GLOBAL_AI_CONFIGURED',
        description: `Configured global AI provider ${payload.provider} (${payload.defaultModel})`,
      },
    });

    return {
      ...record,
      apiKeyEncrypted: maskSecretValue(record.apiKeyEncrypted),
    };
  }

  async listOrganizationAIProviders(organizationId: string) {
    const providers = await this.prisma.aIProvider.findMany({
      where: { organizationId },
      orderBy: { provider: 'asc' },
    });
    return providers.map((p) => ({
      ...p,
      apiKeyEncrypted: maskSecretValue(p.apiKeyEncrypted),
    }));
  }

  async upsertOrganizationAIProvider(
    organizationId: string,
    actorId: string,
    payload: {
      provider: AIProviderType;
      displayName: string;
      apiKey?: string;
      defaultModel: string;
      isEnabled: boolean;
      isDefault?: boolean;
    },
  ) {
    const existing = await this.prisma.aIProvider.findFirst({
      where: { organizationId, provider: payload.provider },
    });

    if (payload.isDefault) {
      await this.prisma.aIProvider.updateMany({
        where: { organizationId },
        data: { isDefault: false },
      });
    }

    const record = existing
      ? await this.prisma.aIProvider.update({
          where: { id: existing.id },
          data: {
            displayName: payload.displayName,
            defaultModel: payload.defaultModel,
            isEnabled: payload.isEnabled,
            isDefault: payload.isDefault ?? existing.isDefault,
            ...(payload.apiKey ? { apiKeyEncrypted: encryptProviderSecret(payload.apiKey) } : {}),
          },
        })
      : await this.prisma.aIProvider.create({
          data: {
            organizationId,
            provider: payload.provider,
            displayName: payload.displayName,
            apiKeyEncrypted: payload.apiKey ? encryptProviderSecret(payload.apiKey) : null,
            defaultModel: payload.defaultModel,
            isEnabled: payload.isEnabled,
            isDefault: payload.isDefault ?? false,
          },
        });

    await this.prisma.activityLog.create({
      data: {
        organizationId,
        actorId,
        entityType: 'AI_PROVIDER',
        entityId: record.id,
        action: 'ORG_AI_CONFIGURED',
        description: `Configured organization AI provider ${payload.provider} (${payload.defaultModel})`,
      },
    });

    return {
      ...record,
      apiKeyEncrypted: maskSecretValue(record.apiKeyEncrypted),
    };
  }

  async toggleOrganizationStatus(actorId: string, organizationId: string, isActive: boolean) {
    const updated = await this.prisma.organization.update({
      where: { id: organizationId },
      data: { isActive },
    });

    await this.prisma.activityLog.create({
      data: {
        organizationId,
        actorId,
        entityType: 'ORGANIZATION',
        entityId: organizationId,
        action: isActive ? 'ORG_ACTIVATED' : 'ORG_SUSPENDED',
        description: `Super Admin set organization active=${isActive}`,
      },
    });

    return updated;
  }

  async listAllPlans() {
    return this.prisma.subscriptionPlan.findMany({
      orderBy: { sortOrder: 'asc' },
    });
  }

  async updatePlan(
    actorId: string,
    planId: string,
    data: {
      name?: string;
      description?: string;
      priceMonthlyCents?: number;
      priceYearlyCents?: number;
      maxJobs?: number;
      maxCandidates?: number;
      maxMembers?: number;
      aiCreditsMonthly?: number;
      features?: string[];
      isPublic?: boolean;
      isActive?: boolean;
    },
  ) {
    const existing = await this.prisma.subscriptionPlan.findUnique({ where: { id: planId } });
    if (!existing) throw new NotFoundException('Subscription plan not found.');

    const updated = await this.prisma.subscriptionPlan.update({
      where: { id: planId },
      data,
    });

    await this.prisma.activityLog.create({
      data: {
        actorId,
        entityType: 'SubscriptionPlan',
        entityId: planId,
        action: 'PLAN_UPDATED',
        description: `Updated subscription plan "${updated.name}" (${updated.code})`,
      },
    });

    return updated;
  }
}
