import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedOrganizationContext } from '@recruitflow/types';
import { CurrentOrg } from '../../common/decorators/current-org.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { OrganizationGuard } from '../../common/guards/organization.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { AuthGuard } from '../auth/auth.guard';
import { AnalyticsService } from './analytics.service';

@ApiTags('Analytics & Reports')
@Controller('analytics')
@UseGuards(AuthGuard, OrganizationGuard, PermissionsGuard)
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('dashboard')
  @RequirePermissions('analytics.read')
  @ApiOperation({ summary: 'Get real-time recruitment dashboard metrics with date, job, department, and recruiter filters' })
  async getDashboard(
    @CurrentOrg() org: AuthenticatedOrganizationContext,
    @Query('range') range?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('jobId') jobId?: string,
    @Query('department') department?: string,
    @Query('recruiterId') recruiterId?: string,
  ) {
    return this.analyticsService.getDashboardMetrics(org.organizationId, range, from, to, {
      jobId,
      department,
      recruiterId,
    });
  }

  @Get('reports')
  @RequirePermissions('analytics.read')
  @ApiOperation({ summary: 'Get all 9 detailed recruitment analytics and conversion reports' })
  async getReports(
    @CurrentOrg() org: AuthenticatedOrganizationContext,
    @Query('range') range?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('jobId') jobId?: string,
    @Query('department') department?: string,
    @Query('recruiterId') recruiterId?: string,
  ) {
    return this.analyticsService.getDetailedReports(org.organizationId, {
      range,
      from,
      to,
      jobId,
      department,
      recruiterId,
    });
  }

  @Get('export/csv')
  @RequirePermissions('analytics.read')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @ApiOperation({ summary: 'Export complete recruitment analytics report as CSV' })
  async exportCsv(
    @CurrentOrg() org: AuthenticatedOrganizationContext,
    @Query('range') range?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('jobId') jobId?: string,
    @Query('department') department?: string,
    @Query('recruiterId') recruiterId?: string,
  ) {
    const csv = await this.analyticsService.exportReportsCsv(org.organizationId, {
      range,
      from,
      to,
      jobId,
      department,
      recruiterId,
    });
    return {
      fileName: `recruitflow-analytics-${org.organizationSlug || org.organizationId}.csv`,
      contentType: 'text/csv',
      csv,
    };
  }
}
