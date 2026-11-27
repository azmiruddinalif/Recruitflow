import {
  Body,
  Controller,
  Get,
  Patch,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  AIProviderType,
  AuthenticatedOrganizationContext,
  AuthenticatedUser,
  PermissionCode,
  SystemRoleCode,
} from '@recruitflow/types';
import { upsertAIProviderSchema } from '@recruitflow/validation';
import { CurrentOrg } from '../../common/decorators/current-org.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { OrganizationGuard } from '../../common/guards/organization.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { AuthGuard } from '../auth/auth.guard';
import {
  type DepartmentConfigItem,
  type PipelineStageConfigItem,
  type SecurityPolicyConfig,
  SettingsService,
} from './settings.service';

@ApiTags('Settings & Integrations')
@Controller('settings')
@UseGuards(AuthGuard, OrganizationGuard, PermissionsGuard)
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get('organization')
  @RequirePermissions('organization.read')
  @ApiOperation({ summary: 'Get active organization profile, company info, stages, and masked integrations' })
  async getOrganizationSettings(@CurrentOrg() org: AuthenticatedOrganizationContext) {
    return this.settingsService.getOrganizationSettings(org.organizationId);
  }

  @Patch('organization')
  @RequirePermissions('organization.manage')
  @ApiOperation({ summary: 'Update active organization profile, branding, logo, and company info' })
  async updateOrganizationSettings(
    @CurrentOrg() org: AuthenticatedOrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body()
    body: {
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
    return this.settingsService.updateOrganizationSettings(org.organizationId, user.id, body);
  }

  @Get('departments')
  @RequirePermissions('organization.read')
  @ApiOperation({ summary: 'Get organization departments and headcount targets' })
  async getDepartments(@CurrentOrg() org: AuthenticatedOrganizationContext) {
    return this.settingsService.getDepartments(org.organizationId);
  }

  @Put('departments')
  @RequirePermissions('organization.manage')
  @ApiOperation({ summary: 'Update organization departments' })
  async updateDepartments(
    @CurrentOrg() org: AuthenticatedOrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: { departments: DepartmentConfigItem[] },
  ) {
    return this.settingsService.updateDepartments(org.organizationId, user.id, body.departments);
  }

  @Get('stages')
  @RequirePermissions('organization.read')
  @ApiOperation({ summary: 'Get customizable recruitment pipeline stages' })
  async getStages(@CurrentOrg() org: AuthenticatedOrganizationContext) {
    return this.settingsService.getRecruitmentStages(org.organizationId);
  }

  @Put('stages')
  @RequirePermissions('organization.manage')
  @ApiOperation({ summary: 'Update customizable recruitment pipeline stages and SLAs' })
  async updateStages(
    @CurrentOrg() org: AuthenticatedOrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: { stages: PipelineStageConfigItem[] },
  ) {
    return this.settingsService.updateRecruitmentStages(org.organizationId, user.id, body.stages);
  }

  @Get('roles-permissions')
  @RequirePermissions('organization.read')
  @ApiOperation({ summary: 'Get organization roles and atomic permissions matrix' })
  async getRolesAndPermissions(@CurrentOrg() org: AuthenticatedOrganizationContext) {
    return this.settingsService.getRolesAndPermissions(org.organizationId);
  }

  @Put('roles-permissions')
  @RequirePermissions('organization.manage')
  @ApiOperation({ summary: 'Update role permissions for organization roles' })
  async updateRolePermissions(
    @CurrentOrg() org: AuthenticatedOrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: { roleCode: SystemRoleCode; permissions: PermissionCode[] },
  ) {
    return this.settingsService.updateRolePermissions(org.organizationId, user.id, body);
  }

  @Get('integrations')
  @RequirePermissions('organization.manage')
  @ApiOperation({ summary: 'Get all organization integrations (Email, Storage, Stripe, AI) with masked secrets' })
  async getIntegrations(@CurrentOrg() org: AuthenticatedOrganizationContext) {
    return this.settingsService.getIntegrations(org.organizationId);
  }

  @Put('integrations')
  @RequirePermissions('organization.manage')
  @ApiOperation({ summary: 'Update Email, S3 Storage, and Stripe integrations with AES-256-GCM encrypted credentials' })
  async updateIntegrations(
    @CurrentOrg() org: AuthenticatedOrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body()
    body: {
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
    return this.settingsService.updateIntegrations(org.organizationId, user.id, body);
  }

  @Get('security')
  @RequirePermissions('organization.read')
  @ApiOperation({ summary: 'Get organization security policy and session settings' })
  async getSecurityPolicy(@CurrentOrg() org: AuthenticatedOrganizationContext) {
    return this.settingsService.getSecurityPolicy(org.organizationId);
  }

  @Put('security')
  @RequirePermissions('organization.manage')
  @ApiOperation({ summary: 'Update organization security policy (2FA, session timeout, allowed domains, IP allowlist)' })
  async updateSecurityPolicy(
    @CurrentOrg() org: AuthenticatedOrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: Partial<SecurityPolicyConfig>,
  ) {
    return this.settingsService.updateSecurityPolicy(org.organizationId, user.id, body);
  }

  @Get('audit-logs')
  @RequirePermissions('organization.read')
  @ApiOperation({ summary: 'List paginated, sanitized audit logs for active organization' })
  async listAuditLogs(
    @CurrentOrg() org: AuthenticatedOrganizationContext,
    @Query('action') action?: string,
    @Query('entityType') entityType?: string,
    @Query('actorId') actorId?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.settingsService.listAuditLogs(org.organizationId, {
      action,
      entityType,
      actorId,
      search,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 50,
    });
  }

  @Get('ai-providers')
  @RequirePermissions('organization.manage')
  @ApiOperation({ summary: 'List this organization\'s configured AI provider keys (masked)' })
  async listOrganizationAIProviders(@CurrentOrg() org: AuthenticatedOrganizationContext) {
    return this.settingsService.listOrganizationAIProviders(org.organizationId);
  }

  @Put('ai-providers')
  @RequirePermissions('organization.manage')
  @ApiOperation({ summary: 'Configure this organization\'s own AI provider API key' })
  async upsertOrganizationAIProvider(
    @CurrentOrg() org: AuthenticatedOrganizationContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body()
    body: {
      provider: AIProviderType;
      displayName: string;
      apiKey?: string;
      defaultModel: string;
      isEnabled: boolean;
      isDefault?: boolean;
    },
  ) {
    const validated = upsertAIProviderSchema.parse(body);
    return this.settingsService.upsertOrganizationAIProvider(org.organizationId, user.id, validated);
  }
}
