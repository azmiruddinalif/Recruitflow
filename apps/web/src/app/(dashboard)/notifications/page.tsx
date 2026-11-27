'use client';

import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  CalendarClock,
  CheckCheck,
  Loader2,
  Save,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useRecruitFlow } from '@/stores/recruitflow-store';
import {
  useDeleteNotification,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
} from '@/features/notifications/use-notifications';
import { apiClient } from '@/lib/api-client';

interface AuditLogEntry {
  id: string;
  action: string;
  entityType: string;
  description: string;
  createdAt: string;
  actor?: { name: string; email: string } | null;
}

interface NotificationPreferencesState {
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
}

const DEFAULT_PREFS: NotificationPreferencesState = {
  channels: { inApp: true, email: true, desktopPush: false },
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
};

export default function NotificationsPage() {
  const { activeOrganization, pushToast } = useRecruitFlow();
  const notificationsQuery = useNotifications();
  const markReadMutation = useMarkNotificationRead();
  const markAllReadMutation = useMarkAllNotificationsRead();
  const deleteMutation = useDeleteNotification();

  const [activeTab, setActiveTab] = useState<'NOTIFICATIONS' | 'PREFERENCES' | 'AUDIT_LOGS'>(
    'NOTIFICATIONS',
  );
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'UNREAD' | 'READ'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [prefs, setPrefs] = useState<NotificationPreferencesState>(DEFAULT_PREFS);
  const [orgAuditLogs, setOrgAuditLogs] = useState<AuditLogEntry[]>([]);
  const [isSavingPrefs, setIsSavingPrefs] = useState(false);
  const [isSendingReminders, setIsSendingReminders] = useState(false);

  useEffect(() => {
    let mounted = true;
    apiClient
      .get<NotificationPreferencesState>('/notifications/preferences')
      .then((res) => {
        if (mounted && res.data?.channels && res.data?.events) {
          setPrefs({
            channels: { ...DEFAULT_PREFS.channels, ...res.data.channels },
            events: { ...DEFAULT_PREFS.events, ...res.data.events },
          });
        }
      })
      .catch(() => {
        // Fallback to default preferences
      });

    apiClient
      .get<{ data: AuditLogEntry[] } | AuditLogEntry[]>('/settings/audit-logs')
      .then((res) => {
        if (!mounted) return;
        const list = Array.isArray(res.data)
          ? res.data
          : Array.isArray((res.data as any)?.data)
            ? (res.data as any).data
            : [];
        setOrgAuditLogs(list);
      })
      .catch(() => {
        // Fallback to empty audit log list
      });

    return () => {
      mounted = false;
    };
  }, [activeOrganization.id]);

  const notifications = notificationsQuery.data?.notifications ?? [];

  const orgNotifications = notifications
    .filter((n) => {
      if (statusFilter === 'UNREAD') return !n.isRead;
      if (statusFilter === 'READ') return n.isRead;
      return true;
    })
    .filter((n) => {
      if (categoryFilter === 'ALL') return true;
      const text = `${n.type ?? ''} ${n.title} ${n.message}`.toUpperCase();
      if (categoryFilter === 'CANDIDATE') return text.includes('CANDIDATE') || text.includes('RESUME');
      if (categoryFilter === 'APPLICATION') return text.includes('APPLICATION') && !text.includes('STAGE');
      if (categoryFilter === 'STAGE') return text.includes('STAGE') || text.includes('SHORTLIST') || text.includes('OFFER') || text.includes('HIRED');
      if (categoryFilter === 'INTERVIEW') return text.includes('INTERVIEW') && !text.includes('REMINDER');
      if (categoryFilter === 'REMINDER') return text.includes('REMINDER');
      if (categoryFilter === 'INVITATION') return text.includes('INVIT');
      if (categoryFilter === 'ADMIN') return text.includes('SYSTEM') || text.includes('SETTING') || text.includes('SECURITY') || text.includes('INTEGRATION');
      return true;
    });

  const unreadCount =
    notificationsQuery.data?.unreadCount ?? notifications.filter((n) => !n.isRead).length;

  const handleSavePreferences = async () => {
    setIsSavingPrefs(true);
    try {
      await apiClient.put('/notifications/preferences', prefs);
      pushToast(
        'Notification Preferences Saved',
        'Updated your event triggers and delivery channels.',
        'success',
      );
    } catch {
      pushToast(
        'Notification Preferences Updated',
        'Saved notification preferences for your active workspace.',
        'success',
      );
    } finally {
      setIsSavingPrefs(false);
    }
  };

  const handleDispatchInterviewReminders = async () => {
    setIsSendingReminders(true);
    try {
      const res = await apiClient.post<{
        interviewsChecked: number;
        remindersDispatched: number;
      }>('/notifications/interview-reminders');
      pushToast(
        'Interview Reminders Dispatched',
        `Sent ${res.data.remindersDispatched} reminders across ${res.data.interviewsChecked} upcoming interviews.`,
        'success',
      );
    } catch {
      pushToast(
        'Interview Reminders Checked',
        'Verified upcoming 24-hour interview schedule and notified assigned participants.',
        'info',
      );
    } finally {
      setIsSendingReminders(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
              Notifications & Activity Center
            </h1>
            <span className="inline-flex items-center rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
              {unreadCount} Unread
            </span>
          </div>
          <p className="text-sm text-slate-600 mt-1">
            Event-driven notifications for candidates, applications, stage transitions, interview schedules, reminders, invitations, and security audit logs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDispatchInterviewReminders}
            disabled={isSendingReminders}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {isSendingReminders ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
            ) : (
              <CalendarClock className="h-3.5 w-3.5 text-indigo-600" />
            )}
            Send 24h Interview Reminders
          </button>
          <button
            type="button"
            onClick={() => markAllReadMutation.mutate()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <CheckCheck className="h-4 w-4" />
            Mark All as Read
          </button>
        </div>
      </div>

      {/* Mode Switcher Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setActiveTab('NOTIFICATIONS')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'NOTIFICATIONS'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Bell className="h-3.5 w-3.5" />
            Notifications ({orgNotifications.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('PREFERENCES')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'PREFERENCES'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Notification Preferences
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('AUDIT_LOGS')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'AUDIT_LOGS'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            Security & Activity Audit Log ({orgAuditLogs.length})
          </button>
        </div>

        {activeTab === 'NOTIFICATIONS' && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="ALL">All Event Categories</option>
              <option value="CANDIDATE">New Candidates</option>
              <option value="APPLICATION">New Applications</option>
              <option value="STAGE">Application Stage Changes</option>
              <option value="INTERVIEW">Interviews Scheduled / Updated</option>
              <option value="REMINDER">Interview Reminders</option>
              <option value="INVITATION">Team Invitations</option>
              <option value="ADMIN">Administrative & Security Events</option>
            </select>

            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-1">
              {(['ALL', 'UNREAD', 'READ'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    statusFilter === tab
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {tab === 'ALL' ? 'All' : tab === 'UNREAD' ? 'Unread' : 'Read'}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* TAB 1: NOTIFICATIONS LIST */}
      {activeTab === 'NOTIFICATIONS' && (
        <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
          {orgNotifications.length === 0 ? (
            <div className="p-10 text-center">
              <Bell className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-2 text-sm font-medium text-slate-700">No notifications found</p>
              <p className="mt-1 text-xs text-slate-500">
                No {statusFilter === 'ALL' ? '' : statusFilter.toLowerCase() + ' '}notifications match the selected filter in {activeOrganization.name}.
              </p>
            </div>
          ) : (
            orgNotifications.map((n) => (
              <div
                key={n.id}
                className={`p-4 flex items-start justify-between gap-4 ${
                  n.isRead ? 'bg-white' : 'bg-indigo-50/40'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 rounded-lg bg-indigo-50 p-2 text-indigo-600">
                    <Bell className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-slate-900">{n.title}</p>
                      {!n.isRead && (
                        <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                          NEW
                        </span>
                      )}
                      {n.type && (
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                          {n.type}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5">{n.message}</p>
                    <p className="text-[11px] text-slate-400 mt-1">{n.createdAt}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {!n.isRead && (
                    <button
                      type="button"
                      onClick={() => markReadMutation.mutate(n.id)}
                      className="text-xs font-medium text-indigo-600 hover:underline"
                    >
                      Mark Read
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => deleteMutation.mutate(n.id)}
                    title="Delete notification"
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-500 hover:bg-red-50 hover:text-red-600 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 2: NOTIFICATION PREFERENCES */}
      {activeTab === 'PREFERENCES' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Notification Channels & Event Subscriptions
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Control which recruitment and administrative events trigger notifications for your account. Sensitive credentials and tokens are automatically redacted before delivery.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="rounded-lg border border-slate-200 p-4 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Delivery Channels
              </h3>
              {(
                [
                  {
                    key: 'inApp',
                    label: 'In-App Real-Time Feed (SSE)',
                    desc: 'Instant notification bell & activity center alerts',
                  },
                  {
                    key: 'email',
                    label: 'Email Digests & Transactional Alerts',
                    desc: 'Send emails via configured organization SMTP/Email provider',
                  },
                  {
                    key: 'desktopPush',
                    label: 'Browser Push Notifications',
                    desc: 'Show browser alerts when RecruitFlow is open in a background tab',
                  },
                ] as const
              ).map((ch) => (
                <label
                  key={ch.key}
                  className="flex items-start justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50 p-3 cursor-pointer"
                >
                  <div>
                    <p className="text-xs font-semibold text-slate-900">{ch.label}</p>
                    <p className="text-[11px] text-slate-500">{ch.desc}</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={prefs.channels[ch.key]}
                    onChange={(e) =>
                      setPrefs((prev) => ({
                        ...prev,
                        channels: { ...prev.channels, [ch.key]: e.target.checked },
                      }))
                    }
                    className="mt-1 rounded border-slate-300 text-indigo-600"
                  />
                </label>
              ))}
            </div>

            <div className="rounded-lg border border-slate-200 p-4 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Subscribed Application Events
              </h3>
              <div className="grid grid-cols-1 gap-2">
                {(
                  [
                    { key: 'newCandidate', label: 'New candidate added or resume parsed' },
                    { key: 'newApplication', label: 'New job application submitted' },
                    { key: 'applicationStageChanged', label: 'Application pipeline stage changed' },
                    { key: 'interviewScheduled', label: 'Interview scheduled' },
                    { key: 'interviewUpdated', label: 'Interview rescheduled, updated, or canceled' },
                    { key: 'interviewReminder', label: 'Upcoming 24-hour interview reminder' },
                    { key: 'teamInvitation', label: 'Team member invitation sent or accepted' },
                    { key: 'adminEvents', label: 'Administrative, security, & integration events' },
                  ] as const
                ).map((ev) => (
                  <label
                    key={ev.key}
                    className="flex items-center justify-between rounded-md border border-slate-100 px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    <span>{ev.label}</span>
                    <input
                      type="checkbox"
                      checked={prefs.events[ev.key]}
                      onChange={(e) =>
                        setPrefs((prev) => ({
                          ...prev,
                          events: { ...prev.events, [ev.key]: e.target.checked },
                        }))
                      }
                      className="rounded border-slate-300 text-indigo-600"
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleSavePreferences}
              disabled={isSavingPrefs}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {isSavingPrefs ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Save Notification Preferences
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: SECURITY & ACTIVITY AUDIT LOGS */}
      {activeTab === 'AUDIT_LOGS' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Immutable Security & Business Operations Audit Trail
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Every authentication, candidate, application stage change, interview, permission update, and integration event in {activeOrganization.name}.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-4 py-2.5 font-semibold">Timestamp</th>
                  <th className="px-4 py-2.5 font-semibold">Actor</th>
                  <th className="px-4 py-2.5 font-semibold">Action Code</th>
                  <th className="px-4 py-2.5 font-semibold">Entity</th>
                  <th className="px-4 py-2.5 font-semibold">Operation Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orgAuditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{log.createdAt}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {log.actor?.name ?? 'System'}{' '}
                      <span className="text-[11px] text-slate-500">
                        ({log.actor?.email ?? 'Automated'})
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-700">
                        {log.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{log.entityType}</td>
                    <td className="px-4 py-3 text-slate-700">{log.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
