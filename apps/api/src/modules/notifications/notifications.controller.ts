import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { NotificationType } from '@prisma/client';
import type { AuthenticatedOrganizationContext, AuthenticatedUser } from '@recruitflow/types';
import type { Observable } from 'rxjs';
import { CurrentOrg } from '../../common/decorators/current-org.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { OrganizationGuard } from '../../common/guards/organization.guard';
import { AuthGuard } from '../auth/auth.guard';
import {
  type NotificationPreferencesConfig,
  NotificationsService,
} from './notifications.service';

@ApiTags('Notifications')
@Controller('notifications')
@UseGuards(AuthGuard, OrganizationGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'List user notifications for active organization' })
  async findAll(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentOrg() org: AuthenticatedOrganizationContext,
    @Query('unreadOnly') unreadOnly?: string,
    @Query('type') type?: NotificationType,
    @Query('limit') limit?: string,
  ) {
    return this.notificationsService.listForUser(user.id, org.organizationId, {
      unreadOnly: unreadOnly === 'true',
      type,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Get unread notification count for active user and organization' })
  async getUnreadCount(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentOrg() org: AuthenticatedOrganizationContext,
  ) {
    return this.notificationsService.getUnreadCount(user.id, org.organizationId);
  }

  @Get('preferences')
  @ApiOperation({ summary: 'Get user notification channel and event preferences' })
  async getPreferences(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentOrg() org: AuthenticatedOrganizationContext,
  ) {
    return this.notificationsService.getPreferences(user.id, org.organizationId);
  }

  @Put('preferences')
  @ApiOperation({ summary: 'Update user notification channel and event preferences' })
  async updatePreferences(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentOrg() org: AuthenticatedOrganizationContext,
    @Body() body: Partial<NotificationPreferencesConfig>,
  ) {
    return this.notificationsService.updatePreferences(user.id, org.organizationId, body);
  }

  @Post('interview-reminders')
  @ApiOperation({ summary: 'Scan upcoming 24h interviews and dispatch reminder notifications' })
  async triggerInterviewReminders(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentOrg() org: AuthenticatedOrganizationContext,
  ) {
    return this.notificationsService.dispatchUpcomingInterviewReminders(
      org.organizationId,
      user.id,
    );
  }

  @Sse('stream')
  @ApiOperation({ summary: 'Real-time Server-Sent Events (SSE) stream for live notifications' })
  streamNotifications(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentOrg() org: AuthenticatedOrganizationContext,
  ): Observable<{ data: unknown }> {
    return this.notificationsService.subscribeForUser(user.id, org.organizationId);
  }

  @Patch('read-all')
  @ApiOperation({ summary: 'Mark all notifications as read' })
  async markAllRead(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentOrg() org: AuthenticatedOrganizationContext,
  ) {
    return this.notificationsService.markAllAsRead(user.id, org.organizationId);
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark single notification as read' })
  async markRead(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.notificationsService.markAsRead(user.id, id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a single notification record' })
  async remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.notificationsService.deleteNotification(user.id, id);
  }
}
